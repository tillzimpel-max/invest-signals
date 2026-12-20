// Setup-Erkennung. Jede Strategie prüft den Kontext eines Werts und liefert ggf. ein Setup.
// Alles regelbasiert und nachvollziehbar – hier kannst du mit Claude Code feintunen.
import { sma, rsi, atr, max, min } from './indicators.js';

const OTC_EXCHANGES = new Set(['PNK', 'OTC', 'OQB', 'OQX', 'OEM', 'OGM']);

// sessionFraction: Anteil des US-Handelstags, der schon vorbei ist (für faires Relativ-Volumen)
export function buildContext(q, candles, sessionFraction = 1) {
  if (!q || candles.length < 60) return null;
  const closes = candles.map((c) => c.close);
  const highs = candles.map((c) => c.high);
  const lows = candles.map((c) => c.low);
  const vols = candles.map((c) => c.volume || 0);

  const price = q.regularMarketPrice ?? closes.at(-1);
  const prevCloses = closes.slice(0, -1);
  const prevVols = vols.slice(-21, -1);
  const avgVol = prevVols.reduce((a, b) => a + b, 0) / Math.max(prevVols.length, 1);
  const todayVol = q.regularMarketVolume ?? vols.at(-1);
  const isCrypto = q.quoteType === 'CRYPTOCURRENCY';
  const frac = isCrypto ? 1 : Math.max(sessionFraction, 0.15);
  const bid = q.bid > 0 ? q.bid : null;
  const ask = q.ask > 0 ? q.ask : null;
  const mid = bid && ask ? (bid + ask) / 2 : null;

  return {
    symbol: q.symbol,
    name: q.shortName || q.longName || q.symbol,
    currency: q.currency || 'USD',
    exchange: q.fullExchangeName || q.exchange || '',
    exchangeCode: q.exchange || '',
    isOTC: OTC_EXCHANGES.has(q.exchange) || /OTC|Pink/i.test(q.fullExchangeName || ''),
    isCrypto,
    marketCap: q.marketCap ?? null,
    price,
    changePct: q.regularMarketChangePercent ?? null,
    preMarketChangePct: q.preMarketChangePercent ?? null,
    dayHigh: q.regularMarketDayHigh ?? highs.at(-1),
    dayLow: q.regularMarketDayLow ?? lows.at(-1),
    bid, ask,
    spreadPct: mid ? ((ask - bid) / mid) * 100 : null,
    dollarVolume: todayVol * price,
    relVol: avgVol > 0 ? todayVol / (avgVol * frac) : null,
    sma20: sma(closes, 20),
    sma50: sma(closes, 50),
    sma200: sma(closes, 200),
    rsi: rsi(closes, 14),
    atr: atr(highs, lows, closes, 14),
    high20: max(highs.slice(-21, -1)), // ohne heute
    low20: min(lows.slice(-21, -1)),
    low10: min(lows.slice(-10)),
    prevClose: prevCloses.at(-1),
    fiftyTwoWeekHigh: q.fiftyTwoWeekHigh ?? null,
  };
}

const r2 = (x) => (x == null ? null : Math.round(x * (x < 1 ? 10000 : 100)) / (x < 1 ? 10000 : 100));

function longLevels(c, stop) {
  const risk = c.price - stop;
  return { stop: r2(stop), target1: r2(c.price + 1.5 * risk), target2: r2(c.price + 3 * risk) };
}
function shortLevels(c, stop) {
  const risk = stop - c.price;
  return { stop: r2(stop), target1: r2(c.price - 1.5 * risk), target2: r2(c.price - 3 * risk) };
}

export const STRATEGIES = [
  {
    id: 'trend-pullback',
    label: 'Rücksetzer im Aufwärtstrend',
    direction: 'long',
    timeframe: 'Swing (mehrere Tage)',
    test(c) {
      if (!c.sma50 || !c.sma200 || !c.sma20 || !c.atr) return null;
      const uptrend = c.price > c.sma200 && c.sma50 > c.sma200;
      const nearSupport = [c.sma20, c.sma50].some((m) => c.dayLow <= m * 1.01 && c.price >= m * 0.99);
      if (!uptrend || !nearSupport || c.rsi < 35 || c.rsi > 58) return null;
      const stop = Math.min(c.low10, c.sma50 - 0.5 * c.atr);
      if (stop >= c.price) return null;
      return {
        score: 55 + (c.rsi < 45 ? 10 : 0) + (c.price > c.sma20 ? 5 : 0),
        reasons: [
          'Langfristiger Aufwärtstrend (Kurs über 200-Tage-Linie, 50er über 200er)',
          `Rücksetzer an die ${c.dayLow <= c.sma20 * 1.01 ? '20' : '50'}-Tage-Linie – klassische Unterstützung`,
          `RSI ${c.rsi.toFixed(0)}: abgekühlt, nicht überkauft`,
        ],
        ...longLevels(c, stop),
      };
    },
  },
  {
    id: 'breakout',
    label: 'Ausbruch über 20-Tage-Hoch',
    direction: 'long',
    timeframe: 'Swing (Tage bis 2 Wochen)',
    test(c) {
      if (!c.atr || !c.high20 || c.relVol == null) return null;
      if (c.price <= c.high20 || c.relVol < 1.5 || c.rsi > 78) return null;
      if (c.sma50 && c.price < c.sma50) return null;
      const stop = Math.max(c.high20 - 1.0 * c.atr, c.price - 2 * c.atr);
      return {
        score: 55 + Math.min(20, (c.relVol - 1.5) * 8) + (c.sma200 && c.price > c.sma200 ? 5 : 0),
        reasons: [
          `Schlusskurs über dem 20-Tage-Hoch (${r2(c.high20)})`,
          `Volumen ${c.relVol.toFixed(1)}× über Durchschnitt – Ausbruch mit Kraft`,
        ],
        ...longLevels(c, stop),
      };
    },
  },
  {
    id: 'oversold-bounce',
    label: 'Überverkauft – Rebound-Chance',
    direction: 'long',
    timeframe: 'Kurzer Swing (1–5 Tage)',
    risky: true,
    test(c) {
      if (!c.rsi || !c.atr || !c.sma200) return null;
      if (c.rsi > 30 || c.price < c.sma200 * 0.85) return null;
      const stop = Math.min(c.dayLow, c.low20) - 0.5 * c.atr;
      return {
        score: 50 + (30 - c.rsi),
        reasons: [
          `RSI ${c.rsi.toFixed(0)}: stark überverkauft`,
          'Noch nahe der 200-Tage-Linie – Trend nicht komplett gebrochen',
          'Gegen-den-Trend-Trade: kleinere Position, enger managen',
        ],
        ...longLevels(c, stop),
        target1: r2(c.sma20 ?? c.price + 1.5 * (c.price - stop)),
      };
    },
  },
  {
    id: 'downtrend-rejection',
    label: 'Abprall im Abwärtstrend (Short)',
    direction: 'short',
    timeframe: 'Swing (mehrere Tage)',
    test(c) {
      if (!c.sma20 || !c.sma50 || !c.sma200 || !c.atr) return null;
      const downtrend = c.price < c.sma200 && c.sma50 < c.sma200;
      const rejected = c.dayHigh >= c.sma20 && c.price < c.sma20;
      if (!downtrend || !rejected || c.rsi < 40 || c.rsi > 62) return null;
      const stop = Math.max(c.dayHigh, c.sma50) + 0.3 * c.atr;
      if (stop <= c.price) return null;
      return {
        score: 55,
        reasons: [
          'Abwärtstrend (Kurs unter 200-Tage-Linie, 50er unter 200er)',
          'Erholung an der 20-Tage-Linie abgewiesen',
          `RSI ${c.rsi.toFixed(0)}: Luft nach unten`,
        ],
        ...shortLevels(c, stop),
      };
    },
  },
  {
    id: 'breakdown',
    label: 'Bruch des 20-Tage-Tiefs (Short)',
    direction: 'short',
    timeframe: 'Swing (Tage)',
    test(c) {
      if (!c.low20 || !c.atr || c.relVol == null) return null;
      if (c.price >= c.low20 || c.relVol < 1.5 || c.rsi < 22) return null;
      const stop = Math.min(c.low20 + 1.0 * c.atr, c.price + 2 * c.atr);
      return {
        score: 50 + Math.min(20, (c.relVol - 1.5) * 8) + (c.sma200 && c.price < c.sma200 ? 5 : 0),
        reasons: [
          `Kurs unter dem 20-Tage-Tief (${r2(c.low20)})`,
          `Volumen ${c.relVol.toFixed(1)}× über Durchschnitt`,
        ],
        ...shortLevels(c, stop),
      };
    },
  },
  {
    id: 'runner',
    label: 'Früher Runner-Kandidat',
    direction: 'long',
    timeframe: 'Intraday bis wenige Tage',
    risky: true,
    test(c) {
      if (c.isCrypto || c.price > 20 || c.changePct == null || c.relVol == null) return null;
      if (c.changePct < 15 || c.relVol < 3) return null;
      if (c.marketCap && c.marketCap > 2e9) return null;
      const stop = Math.max(c.dayLow, c.price * 0.88);
      return {
        score: 50 + Math.min(25, c.relVol * 2) + Math.min(10, c.changePct / 10),
        reasons: [
          `+${c.changePct.toFixed(0)} % heute bei ${c.relVol.toFixed(1)}× Volumen`,
          'Small Cap – kann stark weiterlaufen, aber genauso schnell abstürzen',
        ],
        ...longLevels(c, stop),
        target1: r2(c.price * 1.2),
        target2: r2(c.price * 1.5),
      };
    },
  },
];

export function findSetups(c) {
  const out = [];
  for (const s of STRATEGIES) {
    let r = null;
    try { r = s.test(c); } catch { r = null; }
    if (r) out.push({ strategy: s.id, label: s.label, direction: s.direction, timeframe: s.timeframe, risky: !!s.risky, ...r });
  }
  return out;
}

// Extra-Infos, Warnungen und Punktabzüge – wird nach dem Laden von News/Fundamentaldaten aufgerufen
export function enrich(setup, c, extra = {}) {
  const flags = [];
  let score = setup.score;
  const f = extra.fundamentals || {};

  if (c.isOTC) { flags.push('OTC/Pink Sheet – vermutlich nicht bei Trade Republic handelbar'); }
  if (c.price < 1 && !c.isCrypto) { flags.push('Kurs unter 1 $ – Delisting-Risiko an der Nasdaq/NYSE'); score -= 5; }
  if (c.price < 5 && !c.isCrypto) flags.push('Penny Stock (< 5 $) – extrem schwankungsanfällig');
  if (c.spreadPct != null) {
    if (c.spreadPct > 3) { flags.push(`Spread ${c.spreadPct.toFixed(1)} % – sehr teuer rein/raus`); score -= 15; }
    else if (c.spreadPct > 1) { flags.push(`Spread ${c.spreadPct.toFixed(1)} % – breit`); score -= 5; }
  }
  if (c.dollarVolume < 1e6 && !c.isCrypto) { flags.push('Wenig Umsatz – Order kann schlecht ausgeführt werden'); score -= 10; }
  if (extra.dilution?.length) {
    flags.push(`Kapitalerhöhung/Verwässerung möglich: ${extra.dilution.map((d) => `${d.form} (${d.date})`).join(', ')}`);
    score -= setup.direction === 'long' ? 15 : -5;
  }
  if (f.nextEarnings) {
    const days = (new Date(f.nextEarnings) - Date.now()) / 864e5;
    if (days >= -0.5 && days <= 7) flags.push(`Quartalszahlen in ${Math.max(0, Math.round(days))} Tag(en) – Kurslücken-Risiko`);
  }
  if (setup.direction === 'long' && f.shortPercentOfFloat > 0.2) flags.push(`Short-Quote ${(f.shortPercentOfFloat * 100).toFixed(0)} % – Squeeze möglich, aber volatil`);
  if (setup.strategy === 'runner' && !(extra.news || []).some((n) => n.time && Date.now() - new Date(n.time) < 2 * 864e5)) {
    flags.push('Keine frische News gefunden – Pump-and-Dump-Gefahr');
    score -= 10;
  }

  let analystUpside = null;
  if (f.targetMeanPrice && f.analystCount >= 3) {
    analystUpside = (f.targetMeanPrice / c.price - 1) * 100;
    if (setup.direction === 'long' && analystUpside > 15) score += 5;
    if (setup.direction === 'short' && analystUpside > 25) score -= 5;
  }
  if (c.relVol >= 2) score += 3;

  const lev = leverageInfo(setup, c);
  const tr = tradeRepublicCheck(c, setup.direction, lev);
  if (tr.status === 'unklar') score -= 5;
  if (tr.status === 'nein') score -= 30;

  const risk = Math.abs(c.price - setup.stop);
  const crv = setup.target1 && risk > 0 ? Math.abs(setup.target1 - c.price) / risk : null;

  return {
    ...setup,
    score: Math.round(score),
    flags,
    crv: crv ? Math.round(crv * 10) / 10 : null,
    riskLevel: setup.risky || c.price < 5 ? 'sehr hoch' : c.marketCap && c.marketCap < 10e9 ? 'hoch' : 'mittel',
    analystTarget: f.targetMeanPrice ?? null,
    analystCount: f.analystCount ?? null,
    analystUpside: analystUpside != null ? Math.round(analystUpside) : null,
    leverage: lev,
    tradeRepublic: tr,
  };
}

// --- Trade Republic: Ist das Signal dort umsetzbar? ---
// Es gibt keine offizielle Liste/API von Trade Republic. Darum eine vorsichtige Einschätzung nach Börse,
// Größe und Richtung. Shorts gehen bei Trade Republic nur über Hebelprodukte (Knock-out Put), nicht direkt.
const US_MAIN = new Set(['NMS', 'NGM', 'NCM', 'NYQ', 'ASE', 'PCX', 'BTS', 'NAS', 'NYS']);
const EU_SUFFIX = /\.(DE|F|PA|AS|MI|MC|BR|VI|LS|HE|CO|ST|OL|SW|IR)$/;
// Kryptowerte, die Trade Republic (Stand 2026) anbietet – bei Bedarf ergänzen
export const TR_CRYPTO = new Set(['BTC', 'ETH', 'SOL', 'XRP', 'ADA', 'DOGE', 'DOT', 'LTC', 'LINK', 'AVAX', 'POL', 'MATIC', 'BCH',
  'XLM', 'UNI', 'ETC', 'TRX', 'SHIB', 'PEPE', 'ATOM', 'NEAR', 'APT', 'ARB', 'OP', 'SUI', 'TON', 'AAVE', 'ALGO', 'FIL', 'ICP', 'HBAR', 'BNB']);

export function tradeRepublicCheck(c, direction, leverage) {
  if (c.isCrypto) {
    const coin = String(c.symbol).split('-')[0];
    if (direction === 'short') return { status: 'nein', text: 'Krypto-Shorts gibt es bei Trade Republic nicht' };
    return TR_CRYPTO.has(coin)
      ? { status: 'ja', text: `${coin} ist bei Trade Republic als Krypto handelbar` }
      : { status: 'unklar', text: `${coin}: nicht sicher, ob Trade Republic diesen Coin anbietet – in der App suchen` };
  }
  if (c.isOTC) return { status: 'nein', text: 'OTC/Pink Sheet – bei Trade Republic praktisch nie handelbar' };
  const sym = String(c.symbol);
  const usMain = !sym.includes('.') && US_MAIN.has(c.exchangeCode);
  const eu = EU_SUFFIX.test(sym);
  if (!usMain && !eu) return { status: 'unklar', text: `Börse ${c.exchange || '?'} – in Trade Republic nach dem Namen suchen` };
  if (direction === 'short') {
    return leverage
      ? { status: 'ja', text: 'Short nur über Knock-out Put / Short-Zertifikat – bei großen Werten meist vorhanden' }
      : { status: 'nein', text: 'Short bei kleinen Werten: Trade Republic hat dafür meist kein Hebelprodukt' };
  }
  if (c.marketCap && c.marketCap < 50e6) return { status: 'unklar', text: 'Sehr kleiner Wert (< 50 Mio. $) – nicht sicher bei Trade Republic' };
  return { status: 'ja', text: usMain ? 'US-Aktie an Nasdaq/NYSE – bei Trade Republic in der Regel handelbar (LS Exchange, in €)' : 'Europäische Aktie – bei Trade Republic in der Regel handelbar' };
}

// Knock-out-Orientierung: KO-Schwelle hinter den Stop legen, damit der Stop vor dem KO greift
export function leverageInfo(setup, c) {
  const eligible = !c.isOTC && (c.isCrypto || (c.marketCap && c.marketCap >= 2e9));
  if (!eligible || !c.atr) return null;
  if (setup.direction === 'long') {
    const ko = setup.stop - 0.5 * c.atr;
    if (ko <= 0) return null;
    return { type: 'Knock-out Call (Long)', ko: r2(ko), leverage: Math.round((c.price / (c.price - ko)) * 10) / 10 };
  }
  const ko = setup.stop + 0.5 * c.atr;
  return { type: 'Knock-out Put (Short)', ko: r2(ko), leverage: Math.round((c.price / (ko - c.price)) * 10) / 10 };
}
