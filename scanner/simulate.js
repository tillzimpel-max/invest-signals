// „Mögliche Verläufe“: Wie KÖNNTE sich ein Signal entwickeln? Zwei einfache, nachvollziehbare Methoden.
//
// 1) Rückblick (Backtest): Wie oft gab es dasselbe Setup bei diesem Wert in den letzten ~3 Jahren,
//    und was ist danach passiert? Gleiche Regeln wie das Performance-Tracking (docs/perf.js).
// 2) Zufalls-Simulation (Monte Carlo): 2000 mögliche Kursverläufe, gewürfelt aus echten Tageskerzen
//    des letzten Jahres (Bootstrap). Ergibt Wahrscheinlichkeiten für Ziel/Stop und einen Kurs-Korridor.
//
// Beides ist Statistik aus der Vergangenheit und keine Vorhersage.
import { buildContext, STRATEGIES } from './strategies.js';
import { evaluateSignal, maxDaysFor } from '../docs/perf.js';

const round = (x, d = 4) => (x == null || !isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
const tradingDays = (strategy) => Math.max(2, Math.round((maxDaysFor(strategy) * 5) / 7));

// Kleiner, reproduzierbarer Zufallsgenerator (gleiches Signal → gleiches Ergebnis)
function rng(seedText) {
  let h = 1779033703 ^ seedText.length;
  for (let i = 0; i < seedText.length; i++) h = Math.imul(h ^ seedText.charCodeAt(i), 3432918353), h = (h << 13) | (h >>> 19);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Rückblick: dasselbe Setup in der Vergangenheit dieses Werts.
 * @param setup   { strategy, direction }
 * @param candles Tageskerzen aufsteigend [{ date, open, high, low, close, volume }]
 * @param q       aktuelles Quote (für Börse, Marktkapitalisierung, Typ)
 */
export function historicalCheck(setup, candles, q = {}) {
  const strat = STRATEGIES.find((s) => s.id === setup.strategy);
  if (!strat || candles.length < 260) return null;
  const now = new Date(candles.at(-1).date);
  const out = { n: 0, ziel: 0, stop: 0, abgelaufen: 0, sumPct: 0, days: [], since: null };
  let skipUntil = -1;
  // Ab Kerze 200 (für die 200-Tage-Linie); die letzten Tage nicht, weil sie noch nicht ausgewertet sein können
  const last = candles.length - 1 - tradingDays(setup.strategy);
  for (let i = 200; i <= last; i++) {
    if (i <= skipUntil) continue;
    const c = candles[i];
    const hist = candles.slice(0, i + 1);
    const ctx = buildContext({
      symbol: q.symbol, quoteType: q.quoteType, exchange: q.exchange, fullExchangeName: q.fullExchangeName,
      marketCap: q.marketCap, currency: q.currency,
      regularMarketPrice: c.close, regularMarketVolume: c.volume, regularMarketDayHigh: c.high, regularMarketDayLow: c.low,
      regularMarketChangePercent: hist.length > 1 ? (c.close / hist.at(-2).close - 1) * 100 : null,
    }, hist, 1);
    let r = null;
    try { r = ctx && strat.test(ctx); } catch { r = null; }
    if (!r) continue;
    // Signal zum Tagesschluss: nur Kerzen ab dem nächsten Tag zählen
    const createdAt = new Date(new Date(c.date).getTime() + 1).toISOString();
    const ev = evaluateSignal({ direction: setup.direction, price: c.close, stop: r.stop, target1: r.target1, target2: r.target2,
      strategy: setup.strategy, createdAt }, candles.slice(i + 1), now);
    out.since ??= new Date(c.date).toISOString().slice(0, 10);
    out.n++;
    if (ev.status === 'ziel1' || ev.status === 'ziel2') out.ziel++;
    else if (ev.status === 'stop') out.stop++;
    else out.abgelaufen++;
    if (ev.resultPct != null) out.sumPct += ev.resultPct;
    if (ev.hitAt) out.days.push((new Date(ev.hitAt) - new Date(c.date)) / 864e5);
    skipUntil = i + 5; // dasselbe Setup an Folgetagen nicht mehrfach zählen
  }
  const decided = out.ziel + out.stop;
  const days = out.days.sort((a, b) => a - b);
  return {
    n: out.n, ziel: out.ziel, stop: out.stop, abgelaufen: out.abgelaufen, since: out.since,
    hitRate: decided ? Math.round((out.ziel / decided) * 100) : null,
    avgPct: out.n ? round(out.sumPct / out.n, 1) : null,
    medianDays: days.length ? Math.round(days[Math.floor(days.length / 2)]) : null,
  };
}

/**
 * Zufalls-Simulation: Pfade aus echten Tageskerzen (relativ zum Vortag) zusammenwürfeln.
 * @param signal  { symbol, direction, price, stop, target1, target2, strategy }
 * @param candles Tageskerzen aufsteigend
 */
export function monteCarlo(signal, candles, { paths = 2000, lookback = 250 } = {}) {
  const { direction, price: entry, stop, target1, target2, strategy } = signal;
  if (!entry || !stop || !target1 || candles.length < 60) return null;
  const hist = candles.slice(-lookback - 1);
  const moves = [];
  for (let i = 1; i < hist.length; i++) {
    const p = hist[i - 1].close, c = hist[i];
    if (!p || c.high == null || c.low == null || c.close == null) continue;
    moves.push([(c.open ?? c.close) / p, c.high / p, c.low / p, c.close / p]);
  }
  if (moves.length < 40) return null;

  const long = direction !== 'short';
  const horizon = tradingDays(strategy);
  const rand = rng(`${signal.symbol}|${strategy}|${entry}`);
  const closes = Array.from({ length: horizon }, () => new Float64Array(paths));
  let nZiel = 0, nZiel2 = 0, nStop = 0;
  const hitDays = [];

  for (let p = 0; p < paths; p++) {
    let px = entry, done = false, t1 = false;
    for (let d = 0; d < horizon; d++) {
      const [, h, l, c] = moves[Math.floor(rand() * moves.length)];
      const high = px * h, low = px * l;
      px *= c;
      closes[d][p] = px;
      if (done) continue;
      const adverse = long ? low : high, favorable = long ? high : low;
      const hitStop = long ? adverse <= (t1 ? entry : stop) : adverse >= (t1 ? entry : stop);
      const hitT1 = long ? favorable >= target1 : favorable <= target1;
      const hitT2 = target2 && (long ? favorable >= target2 : favorable <= target2);
      if (!t1) {
        if (hitStop) { nStop++; done = true; continue; } // Stop zuerst, wenn beides am selben Tag (vorsichtig)
        if (hitT1) { t1 = true; nZiel++; hitDays.push(d + 1); if (hitT2) { nZiel2++; done = true; } }
      } else {
        if (hitStop) { done = true; continue; } // nach Ziel 1 Stop auf Einstand
        if (hitT2) { nZiel2++; done = true; }
      }
    }
  }

  const pct = (arr, q) => arr[Math.min(arr.length - 1, Math.floor(q * arr.length))];
  const cone = closes.map((col) => {
    const s = Array.from(col).sort((a, b) => a - b);
    return [round(pct(s, 0.1)), round(pct(s, 0.25)), round(pct(s, 0.5)), round(pct(s, 0.75)), round(pct(s, 0.9))];
  });
  hitDays.sort((a, b) => a - b);
  return {
    paths, horizon, basisDays: moves.length,
    pZiel1: Math.round((nZiel / paths) * 100),
    pZiel2: Math.round((nZiel2 / paths) * 100),
    pStop: Math.round((nStop / paths) * 100),
    pOffen: Math.round(((paths - nZiel - nStop) / paths) * 100),
    medianDaysZiel1: hitDays.length ? hitDays[Math.floor(hitDays.length / 2)] : null,
    cone, // je Handelstag [10 %, 25 %, 50 %, 75 %, 90 %] der simulierten Schlusskurse
  };
}

export function simulate(signal, candles, q) {
  let hist = null, mc = null;
  try { hist = historicalCheck(signal, candles, q); } catch (e) { console.warn(`Rückblick ${signal.symbol}:`, e.message); }
  try { mc = monteCarlo(signal, candles); } catch (e) { console.warn(`Simulation ${signal.symbol}:`, e.message); }
  return hist || mc ? { hist, mc } : null;
}
