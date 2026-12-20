// Haupt-Scanner. Läuft per GitHub Actions (siehe .github/workflows/scan.yml) oder lokal:
//   node scanner/run.js            -> normaler Scan
//   node scanner/run.js overview   -> Tagesausblick + Scan
//   DRY_RUN=1 node scanner/run.js  -> nichts speichern, nichts pushen, nur Ausgabe
import './quiet.js';
import { BASE_WATCHLIST, SCREENERS, MARKET_OVERVIEW } from './universe.js';
import { screenerSymbols, quotes, dailyHistory, fundamentals, news, dilutionFilings, mapLimit } from './data.js';
import { buildContext, findSetups, enrich } from './strategies.js';
import { simulate } from './simulate.js';
import { readJson, writeJson, prune, berlinDay, writeChart } from './store.js';
import { sendTo, isAdmin, wantsAll } from './push.js';
import { signalTitle, signalPushBody, overviewText } from './format.js';
import { trackPerformance } from './performance.js';
import { summarize } from '../docs/perf.js';

const MODE = process.argv[2] || 'scan';
const DRY = !!process.env.DRY_RUN;
const MAX_PER_DAY = Number(process.env.MAX_SIGNALS_PER_DAY || 10);
const MAX_PER_RUN = Number(process.env.MAX_SIGNALS_PER_RUN || 4);
const MIN_SCORE = Number(process.env.MIN_SCORE || 55);
const COOLDOWN_DAYS = 3; // gleicher Wert + gleiche Strategie frühestens nach 3 Tagen wieder

function usSessionFraction(marketState) {
  if (marketState !== 'REGULAR') return 1;
  const ny = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }));
  const mins = ny.getHours() * 60 + ny.getMinutes() - (9 * 60 + 30);
  return Math.min(1, Math.max(0, mins / 390));
}

async function marketOverview(eurusd) {
  const q = await quotes(MARKET_OVERVIEW.map((m) => m.symbol));
  const rows = MARKET_OVERVIEW.map((m) => ({
    name: m.name,
    price: q.get(m.symbol)?.regularMarketPrice ?? null,
    changePct: q.get(m.symbol)?.regularMarketChangePercent ?? null,
  }));
  const vix = q.get('^VIX')?.regularMarketPrice;
  const mood = vix == null ? 'unbekannt' : vix < 15 ? 'ruhig' : vix < 22 ? 'normal' : vix < 30 ? 'nervös' : 'Panik-Modus';
  return {
    id: `overview-${berlinDay()}`,
    type: 'overview',
    createdAt: new Date().toISOString(),
    title: `☀️ Tagesausblick ${new Date().toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin', weekday: 'long', day: '2-digit', month: '2-digit' })}`,
    mood,
    eurusd,
    rows,
    summary: `Stimmung: ${mood}. ${overviewText(rows)}`,
  };
}

async function main() {
  console.log(`Modus: ${MODE}${DRY ? ' (DRY RUN)' : ''}`);
  let signals = await readJson('signals.json', []);
  const userWatch = await readJson('watchlist.json', []);
  const today = berlinDay();

  // EUR/USD für die Umrechnung (Trade Republic zeigt Euro)
  const fx = await quotes(['EURUSD=X']);
  const eurusd = fx.get('EURUSD=X')?.regularMarketPrice || null;
  const toEur = (price, cur) => (cur === 'EUR' ? price : cur === 'USD' && eurusd ? price / eurusd : null);

  const newItems = [];

  // Marktüberblick: für die Terminal-Laufleiste bei jedem Lauf, als Push nur morgens
  const ov = await marketOverview(eurusd);
  const hasMarketData = ov.rows.some((r) => r.changePct != null);
  if (MODE === 'overview' && !signals.some((s) => s.id === `overview-${today}`)) {
    if (hasMarketData) newItems.push(ov);
    else console.warn('Keine Marktdaten – Tagesausblick übersprungen.');
    console.log(ov.summary);
  }

  // 1) Universum zusammenstellen
  const screened = (await Promise.all(SCREENERS.map((id) => screenerSymbols(id, 25)))).flat();
  const watch = [...new Set([...BASE_WATCHLIST, ...userWatch.map((w) => (typeof w === 'string' ? w : w.symbol))])];
  const universe = [...new Set([...watch, ...screened])].slice(0, 160);
  console.log(`Universum: ${universe.length} Werte (${screened.length} aus Screenern)`);

  // 2) Kurse + Vorfilter
  const q = await quotes(universe);
  const pre = universe.filter((sym) => {
    const x = q.get(sym);
    if (!x?.regularMarketPrice) return false;
    if (watch.includes(sym)) return true;
    return (x.regularMarketVolume || 0) * x.regularMarketPrice >= 3e5; // mind. 300k $ Tagesumsatz
  });

  // 3) Historie laden, Setups suchen
  const candidates = [];
  const seen = new Map(); // symbol -> { ctx, candles } für Terminal-Ansicht
  await mapLimit(pre, 4, async (sym) => {
    const x = q.get(sym);
    const candles = await dailyHistory(sym);
    const isUS = !sym.includes('.') && x.quoteType !== 'CRYPTOCURRENCY';
    const ctx = buildContext(x, candles, isUS ? usSessionFraction(x.marketState) : 1);
    if (!ctx) return;
    seen.set(sym, { ctx, candles });
    for (const s of findSetups(ctx)) candidates.push({ ctx, setup: s });
  });
  candidates.sort((a, b) => b.setup.score - a.setup.score);
  console.log(`${candidates.length} Roh-Setups gefunden`);

  // 4) Cooldown + Tageslimit
  const recentKeys = new Set(
    signals
      .filter((s) => s.type !== 'overview' && Date.now() - new Date(s.createdAt) < COOLDOWN_DAYS * 864e5)
      .map((s) => `${s.symbol}|${s.strategy}`),
  );
  const todayCount = signals.filter((s) => s.type !== 'overview' && berlinDay(new Date(s.createdAt)) === today).length;
  const slots = Math.max(0, Math.min(MAX_PER_RUN, MAX_PER_DAY - todayCount));
  console.log(`Heute schon ${todayCount} Signale, freie Plätze in diesem Lauf: ${slots}`);

  // 5) Die besten Kandidaten genauer prüfen (News, Fundamentaldaten, SEC)
  const shortlist = candidates.filter((c) => !recentKeys.has(`${c.ctx.symbol}|${c.setup.strategy}`)).slice(0, 15);
  const enriched = await mapLimit(shortlist, 3, async ({ ctx, setup }) => {
    const [f, n, d] = await Promise.all([fundamentals(ctx.symbol), news(ctx.symbol), dilutionFilings(ctx.symbol)]);
    return { ctx, s: enrich(setup, ctx, { fundamentals: f, news: n, dilution: d }), f, n };
  });

  const usedSymbols = new Set();
  for (const { ctx, s, f, n } of enriched.sort((a, b) => b.s.score - a.s.score)) {
    if (newItems.filter((i) => i.type !== 'overview').length >= slots) break;
    if (s.score < MIN_SCORE || usedSymbols.has(ctx.symbol)) continue;
    if (s.tradeRepublic?.status === 'nein') { console.log(`(übersprungen, nicht bei Trade Republic umsetzbar: ${ctx.symbol} – ${s.tradeRepublic.text})`); continue; }
    usedSymbols.add(ctx.symbol);
    const item = {
      id: `${today}-${ctx.symbol}-${s.strategy}`.replace(/[^A-Za-z0-9_.-]/g, '_'),
      type: 'signal',
      createdAt: new Date().toISOString(),
      symbol: ctx.symbol,
      name: ctx.name,
      exchange: ctx.exchange,
      currency: ctx.currency,
      category: s.strategy === 'runner' ? 'runner' : ctx.price < 5 && !ctx.isCrypto ? 'penny' : ctx.isCrypto ? 'krypto' : 'swing',
      strategy: s.strategy,
      label: s.label,
      direction: s.direction,
      timeframe: s.timeframe,
      score: s.score,
      riskLevel: s.riskLevel,
      price: ctx.price,
      priceEur: toEur(ctx.price, ctx.currency),
      changePct: ctx.changePct,
      bid: ctx.bid,
      ask: ctx.ask,
      spreadPct: ctx.spreadPct,
      relVol: ctx.relVol,
      rsi: ctx.rsi,
      stop: s.stop,
      target1: s.target1,
      target2: s.target2,
      crv: s.crv,
      leverage: s.leverage,
      tradeRepublic: s.tradeRepublic,
      analystTarget: s.analystTarget,
      analystUpside: s.analystUpside,
      analystCount: s.analystCount,
      nextEarnings: f.nextEarnings || null,
      reasons: s.reasons,
      flags: s.flags,
      news: n,
    };
    item.sim = simulate(item, seen.get(ctx.symbol)?.candles || [], q.get(ctx.symbol));
    item.title = signalTitle(item);
    item.summary = signalPushBody(item);
    newItems.push(item);
  }

  for (const i of newItems) {
    console.log(`→ ${i.title}\n   ${i.summary}${i.flags?.length ? `\n   ⚠️ ${i.flags.join(' | ')}` : ''}`);
    if (i.tradeRepublic) console.log(`   Trade Republic: ${i.tradeRepublic.status} – ${i.tradeRepublic.text}`);
    if (i.sim?.mc) console.log(`   Simulation: ${i.sim.mc.pZiel1} % Ziel 1 · ${i.sim.mc.pStop} % Stop · ${i.sim.mc.pOffen} % offen (${i.sim.mc.horizon} Handelstage)`);
    if (i.sim?.hist) console.log(`   Rückblick: ${i.sim.hist.n}× seit ${i.sim.hist.since}: ${i.sim.hist.ziel}× Ziel, ${i.sim.hist.stop}× Stop, ${i.sim.hist.abgelaufen}× abgelaufen`);
  }

  // Alte Signale nachprüfen: Ziel oder Stop erreicht? (Fehler hier dürfen den Scan nicht abbrechen)
  try {
    const perf = await trackPerformance(signals, await readJson('performance.json', { results: {} }));
    const sum = summarize(Object.values(perf.results));
    console.log(`Bilanz: ${perf.checked} Signale nachgeprüft · Trefferquote ${sum.hitRate == null ? '–' : sum.hitRate.toFixed(0) + ' %'}`
      + ` (${sum.hits} Ziel, ${sum.stop} Stop, ${sum.abgelaufen} abgelaufen, ${sum.offen} offen)`);
    if (!DRY && perf.checked) await writeJson('performance.json', { updatedAt: perf.updatedAt, results: perf.results });
  } catch (e) {
    console.warn('Performance-Tracking fehlgeschlagen:', e.message);
  }

  if (DRY) return console.log('DRY RUN – nichts gespeichert.');

  // Terminal-Daten: Watchlist-Tabelle, Laufleiste, Charts
  const trend = (c) => !c.sma200 || !c.sma50 ? 'unklar'
    : c.price > c.sma200 && c.sma50 > c.sma200 ? 'aufwärts'
    : c.price < c.sma200 && c.sma50 < c.sma200 ? 'abwärts' : 'seitwärts';
  const chartSymbols = new Set([...watch, ...newItems.filter((i) => i.symbol).map((i) => i.symbol),
    ...signals.filter((s) => s.symbol && Date.now() - new Date(s.createdAt) < 10 * 864e5).map((s) => s.symbol)]);
  const rows = [];
  for (const sym of chartSymbols) {
    const hit = seen.get(sym);
    if (!hit) continue;
    await writeChart(sym, hit.candles);
    if (!watch.includes(sym)) continue;
    const c = hit.ctx;
    rows.push({ symbol: sym, name: c.name, currency: c.currency, price: c.price, priceEur: toEur(c.price, c.currency),
      changePct: c.changePct, relVol: c.relVol, rsi: c.rsi, spreadPct: c.spreadPct, trend: trend(c),
      sma50: c.sma50, sma200: c.sma200, high20: c.high20, low20: c.low20 });
  }
  if (hasMarketData || rows.length) {
    await writeJson('market.json', { updatedAt: new Date().toISOString(), eurusd, mood: ov.mood, overview: ov.rows, watch: rows });
  }

  if (!newItems.length) return console.log('Keine neuen Signale.');
  signals = prune([...newItems, ...signals]);
  await writeJson('signals.json', signals);

  // 6) Push: Admin bekommt alles zur Prüfung, Leser je nach Einstellung
  for (const i of newItems) {
    const payload = { title: i.title, body: i.summary, url: `./#${i.id}`, tag: i.id };
    if (i.type === 'overview') {
      await sendTo((r) => (r.mode || 'all') !== 'off', payload);
    } else {
      await sendTo((r) => isAdmin(r), { ...payload, title: `🔎 Prüfen: ${i.title}` });
      await sendTo((r) => !isAdmin(r) && wantsAll(r), payload);
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
