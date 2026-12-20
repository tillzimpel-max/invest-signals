// Erzeugt docs/data/demo.json (Beispieldaten für ?demo=1). Zahlen sind ausgedacht.
import fs from 'node:fs/promises';
import { signalTitle, signalPushBody } from '../scanner/format.js';
import { rsi } from '../scanner/indicators.js';
import { monteCarlo } from '../scanner/simulate.js';

const now = Date.now();
const iso = (minAgo) => new Date(now - minAgo * 60000).toISOString();
const eur = 1.08;
const base = (o) => {
  const s = { type: 'signal', currency: 'USD', priceEur: o.price / eur, ...o };
  s.title = signalTitle(s); s.summary = signalPushBody(s); return s;
};
const signals = [
  { id: 'overview-demo', type: 'overview', createdAt: iso(20), title: '☀️ Tagesausblick (Demo)', mood: 'normal', rows: [
    { name: 'S&P 500', changePct: 0.4 }, { name: 'Nasdaq', changePct: 0.7 }, { name: 'DAX', changePct: -0.2 },
    { name: 'Nasdaq-Future', changePct: 0.3 }, { name: 'VIX (Angst-Index)', changePct: -3.1 }, { name: 'Bitcoin', changePct: 1.8 } ] },
  base({ id: 'demo-NVDA', createdAt: iso(45), symbol: 'NVDA', name: 'NVIDIA Corp', exchange: 'NasdaqGS', category: 'swing', strategy: 'trend-pullback',
    label: 'Rücksetzer im Aufwärtstrend', direction: 'long', timeframe: 'Swing (mehrere Tage)', score: 72, riskLevel: 'mittel',
    price: 100, changePct: -1.2, bid: 99.98, ask: 100.02, spreadPct: 0.04, relVol: 1.1, rsi: 44, stop: 94, target1: 109, target2: 118, crv: 1.5,
    leverage: { type: 'Knock-out Call (Long)', ko: 92, leverage: 12.5 }, analystTarget: 125, analystUpside: 25, analystCount: 50,
    reasons: ['Langfristiger Aufwärtstrend (Kurs über 200-Tage-Linie, 50er über 200er)', 'Rücksetzer an die 50-Tage-Linie – klassische Unterstützung', 'RSI 44: abgekühlt, nicht überkauft'],
    flags: [], news: [{ title: 'Beispiel-News (Demo)', publisher: 'Demo', link: 'https://finance.yahoo.com/', time: iso(300) }] }),
  base({ id: 'demo-PLTR', createdAt: iso(120), symbol: 'PLTR', name: 'Palantir Technologies', exchange: 'NasdaqGS', category: 'swing', strategy: 'breakout',
    label: 'Ausbruch über 20-Tage-Hoch', direction: 'long', timeframe: 'Swing (Tage bis 2 Wochen)', score: 68, riskLevel: 'mittel',
    price: 50, changePct: 4.3, bid: 49.99, ask: 50.01, spreadPct: 0.04, relVol: 2.4, rsi: 66, stop: 46.5, target1: 55.25, target2: 60.5, crv: 1.5,
    leverage: { type: 'Knock-out Call (Long)', ko: 45.4, leverage: 10.9 }, reasons: ['Schlusskurs über dem 20-Tage-Hoch (48,90)', 'Volumen 2,4× über Durchschnitt – Ausbruch mit Kraft'],
    flags: ['Quartalszahlen in 4 Tag(en) – Kurslücken-Risiko'], news: [] }),
  base({ id: 'demo-ABCD', createdAt: iso(200), symbol: 'ABCD', name: 'Beispiel Biotech Inc', exchange: 'NasdaqCM', category: 'runner', strategy: 'runner',
    label: 'Früher Runner-Kandidat', direction: 'long', timeframe: 'Intraday bis wenige Tage', score: 61, riskLevel: 'sehr hoch',
    price: 2.4, changePct: 38, bid: 2.38, ask: 2.43, spreadPct: 2.1, relVol: 7.5, rsi: 81, stop: 2.11, target1: 2.88, target2: 3.6, crv: 1.7, leverage: null,
    reasons: ['+38 % heute bei 7,5× Volumen', 'Small Cap – kann stark weiterlaufen, aber genauso schnell abstürzen'],
    flags: ['Penny Stock (< 5 $) – extrem schwankungsanfällig', 'Spread 2,1 % – breit', 'Kapitalerhöhung/Verwässerung möglich: S-3 (Demo)'], news: [] }),
  base({ id: 'demo-XYZ', createdAt: iso(400), symbol: 'XYZ', name: 'Beispiel Retail Corp', exchange: 'NYSE', category: 'swing', strategy: 'downtrend-rejection',
    label: 'Abprall im Abwärtstrend (Short)', direction: 'short', timeframe: 'Swing (mehrere Tage)', score: 58, riskLevel: 'hoch',
    price: 30, changePct: -2.1, bid: 29.99, ask: 30.02, spreadPct: 0.1, relVol: 1.3, rsi: 47, stop: 32.4, target1: 26.4, target2: 22.8, crv: 1.5,
    leverage: { type: 'Knock-out Put (Short)', ko: 33.1, leverage: 9.7 }, reasons: ['Abwärtstrend (Kurs unter 200-Tage-Linie, 50er unter 200er)', 'Erholung an der 20-Tage-Linie abgewiesen'],
    flags: [], news: [] }),
];
const approvals = {
  'demo-NVDA': { status: 'approved', note: 'Sauberer Rücksetzer, Stop unbedingt setzen.', at: iso(30) },
  'demo-ABCD': { status: 'rejected', note: 'Verwässerung droht – Finger weg.', at: iso(150) },
};
// Demo-Bilanz: aktuelle Signale + ältere, schon entschiedene (ausgedacht)
const perfRow = ({ open, min, ...o }) => ({ name: o.symbol, category: 'swing', currency: 'USD', score: 60,
  done: o.status !== 'offen' && !(o.status === 'ziel1' && open), checkedAt: iso(12),
  hitAt: o.status === 'offen' ? null : iso(Math.max(5, min - 60 * 24)), t1At: null,
  bestPct: Math.max(0, o.resultPct ?? 0) + 1, worstPct: Math.min(0, o.resultPct ?? 0) - 1, ...o });
const old = [
  ['MSFT', 'trend-pullback', 'Rücksetzer im Aufwärtstrend', 'long', 'ziel2', 9.1, true],
  ['AMD', 'breakout', 'Ausbruch über 20-Tage-Hoch', 'long', 'ziel1', 6.2, true],
  ['TSLA', 'breakout', 'Ausbruch über 20-Tage-Hoch', 'long', 'stop', -4.3, false],
  ['META', 'trend-pullback', 'Rücksetzer im Aufwärtstrend', 'long', 'ziel1', 5.4, true],
  ['NKE', 'downtrend-rejection', 'Abprall im Abwärtstrend (Short)', 'short', 'ziel1', 7.0, false],
  ['INTC', 'breakdown', 'Bruch des 20-Tage-Tiefs (Short)', 'short', 'stop', -3.9, false],
  ['SOFI', 'runner', 'Früher Runner-Kandidat', 'long', 'stop', -11.8, false],
  ['COIN', 'oversold-bounce', 'Überverkauft – Rebound-Chance', 'long', 'abgelaufen', 1.2, true],
  ['RHM.DE', 'trend-pullback', 'Rücksetzer im Aufwärtstrend', 'long', 'ziel1', 4.8, true],
  ['UBER', 'oversold-bounce', 'Überverkauft – Rebound-Chance', 'long', 'stop', -3.1, true],
];
const performance = { updatedAt: iso(12), results: {} };
old.forEach(([symbol, strategy, label, direction, status, resultPct, appr], i) => {
  const id = `demo-old-${symbol}`;
  const min = (i + 3) * 60 * 24 * 2;
  performance.results[id] = perfRow({ id, symbol, strategy, label, direction, status, resultPct, min, createdAt: iso(min), price: 100, stop: 95, target1: 107.5, target2: 115 });
  if (appr) approvals[id] = { status: 'approved', at: iso(min - 30) };
});
const cur = { 'demo-NVDA': ['offen', 1.4], 'demo-PLTR': ['ziel1', 10.5, true], 'demo-ABCD': ['stop', -12.1], 'demo-XYZ': ['offen', -0.8] };
for (const s of signals.filter((x) => cur[x.id])) {
  const [status, resultPct, open] = cur[s.id];
  const min = Math.round((now - new Date(s.createdAt)) / 60000);
  performance.results[s.id] = perfRow({ id: s.id, symbol: s.symbol, name: s.name, strategy: s.strategy, label: s.label, direction: s.direction, createdAt: s.createdAt,
    price: s.price, stop: s.stop, target1: s.target1, target2: s.target2, status, resultPct, open, min: min - 30 });
}

// ---------- Demo-Daten für das Terminal (ausgedachte Kursverläufe) ----------
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
function fakeCandles(endPrice, shape, n = 300, baseVol = 2e6) {
  // Verlauf rückwärts aufbauen, damit er genau beim Endkurs landet
  const closes = [endPrice];
  for (let i = 1; i < n; i++) {
    const t = i / n;
    let drift = 0;
    if (shape === 'up') drift = i < 6 ? -0.006 : 0.004;          // Aufwärtstrend, zuletzt Rücksetzer
    if (shape === 'breakout') drift = i < 3 ? 0.012 : i < 40 ? 0.0003 : 0.003;
    if (shape === 'down') drift = i < 5 ? 0.004 : -0.004;
    if (shape === 'runner') drift = i < 2 ? 0.25 : 0.001;
    if (shape === 'flat') drift = 0.0005 * Math.sin(t * 20);
    const noise = (rnd() - 0.5) * (shape === 'runner' ? 0.05 : 0.025);
    closes.push(closes[i - 1] / (1 + drift + noise));
  }
  closes.reverse();
  const day0 = Math.floor(Date.now() / 1000 / 86400) * 86400;
  return closes.map((c, i) => {
    const o = i ? closes[i - 1] * (1 + (rnd() - 0.5) * 0.01) : c;
    const hi = Math.max(o, c) * (1 + rnd() * 0.015), lo = Math.min(o, c) * (1 - rnd() * 0.015);
    const vol = baseVol * (0.6 + rnd() * 0.8) * (i === n - 1 && shape !== 'flat' ? 2.5 : 1);
    const r = (x) => Math.round(x * 10000) / 10000;
    return [day0 - (n - 1 - i) * 86400, r(o), r(hi), r(lo), r(c), Math.round(vol)];
  });
}
const demoCharts = {
  NVDA: fakeCandles(100, 'up'), PLTR: fakeCandles(50, 'breakout'), ABCD: fakeCandles(2.4, 'runner', 120, 5e5),
  XYZ: fakeCandles(30, 'down'), TSLA: fakeCandles(250, 'flat'), AMD: fakeCandles(120, 'up'), 'SAP.DE': fakeCandles(220, 'flat'), 'BTC-USD': fakeCandles(60000, 'up'),
};
const names = { NVDA: 'NVIDIA Corp', PLTR: 'Palantir Technologies', TSLA: 'Tesla Inc', AMD: 'Advanced Micro Devices', 'SAP.DE': 'SAP SE', 'BTC-USD': 'Bitcoin', XYZ: 'Beispiel Retail Corp', ABCD: 'Beispiel Biotech Inc' };
const sma = (a, n) => a.slice(-n).reduce((x, y) => x + y, 0) / n;
await fs.mkdir(new URL('../docs/data/demo-charts/', import.meta.url), { recursive: true });
const watch = [];
for (const [sym, candles] of Object.entries(demoCharts)) {
  await fs.writeFile(new URL(`../docs/data/demo-charts/${sym.replace(/[^A-Za-z0-9.-]/g, '_')}.json`, import.meta.url), JSON.stringify({ symbol: sym, candles }));
  if (sym === 'ABCD' || sym === 'XYZ') continue;
  const closes = candles.map((c) => c[4]);
  const p = closes.at(-1), s50 = sma(closes, 50), s200 = sma(closes, 200);
  watch.push({ symbol: sym, name: names[sym], currency: sym.endsWith('.DE') ? 'EUR' : 'USD', price: p, priceEur: sym.endsWith('.DE') ? p : p / eur,
    changePct: (p / closes.at(-2) - 1) * 100, relVol: null, rsi: rsi(closes),
    trend: p > s200 && s50 > s200 ? 'aufwärts' : p < s200 && s50 < s200 ? 'abwärts' : 'seitwärts' });
}
const market = { updatedAt: iso(12), eurusd: eur, mood: 'normal', overview: signals[0].rows, watch };
await fs.writeFile(new URL('../docs/data/demo-market.json', import.meta.url), JSON.stringify(market, null, 2));
console.log('Terminal-Demo geschrieben');

// Simulation + Trade-Republic-Check für die Demo-Signale (Rückblick-Zahlen ausgedacht)
const demoTR = {
  'demo-NVDA': { status: 'ja', text: 'US-Aktie an Nasdaq/NYSE – bei Trade Republic in der Regel handelbar (LS Exchange, in €)' },
  'demo-PLTR': { status: 'ja', text: 'US-Aktie an Nasdaq/NYSE – bei Trade Republic in der Regel handelbar (LS Exchange, in €)' },
  'demo-ABCD': { status: 'unklar', text: 'Sehr kleiner Wert (< 50 Mio. $) – nicht sicher bei Trade Republic' },
  'demo-XYZ': { status: 'ja', text: 'Short nur über Knock-out Put / Short-Zertifikat – bei großen Werten meist vorhanden' },
};
const demoHist = {
  'demo-NVDA': { n: 9, ziel: 6, stop: 2, abgelaufen: 1, since: '2024-12-02', hitRate: 75, avgPct: 3.8, medianDays: 5 },
  'demo-PLTR': { n: 6, ziel: 3, stop: 2, abgelaufen: 1, since: '2025-01-13', hitRate: 60, avgPct: 2.1, medianDays: 4 },
  'demo-ABCD': { n: 2, ziel: 0, stop: 2, abgelaufen: 0, since: '2025-06-10', hitRate: 0, avgPct: -11.5, medianDays: 1 },
  'demo-XYZ': { n: 4, ziel: 2, stop: 1, abgelaufen: 1, since: '2025-03-03', hitRate: 67, avgPct: 2.9, medianDays: 6 },
};
for (const s of signals.filter((x) => x.type === 'signal')) {
  // Die Terminal-Demokurse sind sehr ruhig, darum für die Simulation eine Zufallsreihe mit realistischer Schwankung
  const vol = { 'demo-ABCD': 0.12, 'demo-PLTR': 0.035 }[s.id] ?? 0.025;
  let px = 100;
  const candles = Array.from({ length: 260 }, () => {
    const c = px * (1 + (rnd() - 0.48) * vol * 3.4);
    const k = { open: px, high: Math.max(px, c) * (1 + rnd() * vol), low: Math.min(px, c) * (1 - rnd() * vol), close: c };
    px = c;
    return k;
  });
  s.tradeRepublic = demoTR[s.id] || null;
  s.sim = { hist: demoHist[s.id] || null, mc: monteCarlo(s, candles) };
}
await fs.writeFile(new URL('../docs/data/demo.json', import.meta.url), JSON.stringify({ signals, approvals, watchlist: ['RHM.DE', 'IONQ'], performance }, null, 2));
console.log('demo.json geschrieben');
