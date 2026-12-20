// Tests für das Performance-Tracking (Ziel oder Stop erreicht?)
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSignal, summarize } from '../docs/perf.js';
import { trackPerformance } from '../scanner/performance.js';

const T0 = new Date('2026-12-01T15:00:00Z');
const h = (n) => new Date(T0.getTime() + n * 3600e3);
// Kerzen als [high, low] (open = vorheriger Mittelwert), eine pro Stunde ab T0 + 1h
const candles = (rows) => rows.map(([high, low, open], i) => ({ date: h(i + 1), high, low, open: open ?? (high + low) / 2, close: (high + low) / 2 }));
const long = { id: 'L', direction: 'long', strategy: 'breakout', createdAt: T0.toISOString(), price: 100, stop: 95, target1: 107.5, target2: 115 };
const short = { ...long, id: 'S', direction: 'short', stop: 105, target1: 92.5, target2: 85 };
const soon = h(10);

test('Long: Ziel 1 erreicht, dann zurück auf Einstand → bleibt Ziel 1', () => {
  const r = evaluateSignal(long, candles([[102, 99], [108, 101], [104, 99.5]]), soon);
  assert.equal(r.status, 'ziel1');
  assert.equal(r.done, true);
  assert.equal(r.resultPct, 7.5);
});

test('Long: Ziel 2 erreicht', () => {
  const r = evaluateSignal(long, candles([[108, 101], [116, 107]]), soon);
  assert.equal(r.status, 'ziel2');
  assert.equal(r.resultPct, 15);
});

test('Long: Stop ausgelöst', () => {
  const r = evaluateSignal(long, candles([[101, 97], [99, 94]]), soon);
  assert.equal(r.status, 'stop');
  assert.equal(r.resultPct, -5);
});

test('Long: Kurslücke unter den Stop zählt mit dem schlechteren Eröffnungskurs', () => {
  const r = evaluateSignal(long, candles([[91, 88, 90]]), soon);
  assert.equal(r.status, 'stop');
  assert.equal(r.exitPrice, 90);
});

test('Stop und Ziel in derselben Kerze → Stop (vorsichtig)', () => {
  assert.equal(evaluateSignal(long, candles([[109, 94]]), soon).status, 'stop');
});

test('Kerzen vor dem Signal werden ignoriert', () => {
  const before = [{ date: new Date(T0.getTime() - 3600e3), high: 120, low: 80, open: 100, close: 100 }];
  assert.equal(evaluateSignal(long, before, soon).status, 'offen');
});

test('Short: Ziel und Stop gespiegelt', () => {
  assert.equal(evaluateSignal(short, candles([[101, 92]]), soon).status, 'ziel1');
  assert.equal(evaluateSignal(short, candles([[101, 92], [93, 84]]), soon).status, 'ziel2');
  const r = evaluateSignal(short, candles([[106, 100]]), soon);
  assert.equal(r.status, 'stop');
  assert.equal(r.resultPct, -5);
});

test('Nichts passiert: offen, nach Haltedauer abgelaufen', () => {
  const rows = candles([[102, 98], [103, 99]]);
  const open = evaluateSignal(long, rows, soon);
  assert.equal(open.status, 'offen');
  assert.equal(open.lastPrice, 101);
  const later = new Date(T0.getTime() + 20 * 864e5);
  const exp = evaluateSignal(long, rows, later);
  assert.equal(exp.status, 'abgelaufen');
  assert.equal(exp.resultPct, 1);
  // Ziel 1 erreicht und dann abgelaufen → Ziel 1
  assert.equal(evaluateSignal(long, candles([[108, 101]]), later).status, 'ziel1');
});

test('Trefferquote zählt nur Ziel vs. Stop', () => {
  const s = summarize([
    { status: 'ziel1', resultPct: 7.5 }, { status: 'ziel2', resultPct: 15 }, { status: 'stop', resultPct: -5 },
    { status: 'abgelaufen', resultPct: 1 }, { status: 'offen', resultPct: 2 },
  ]);
  assert.equal(s.hits, 2);
  assert.equal(s.decided, 3);
  assert.ok(Math.abs(s.hitRate - 66.667) < 0.01);
  assert.equal(s.avgPct, (7.5 + 15 - 5 + 1) / 4);
  assert.equal(summarize([]).hitRate, null);
});

test('trackPerformance: prüft nur offene Signale, behält fertige', async () => {
  const signals = [
    { type: 'overview', id: 'o', createdAt: T0.toISOString() },
    { ...long, type: 'signal', symbol: 'AAA' },
    { ...short, type: 'signal', symbol: 'BBB' },
  ];
  const prev = { results: { S: { id: 'S', status: 'stop', done: true, createdAt: T0.toISOString() } } };
  const asked = [];
  const perf = await trackPerformance(signals, prev, {
    now: soon,
    fetchCandles: async (sym) => { asked.push(sym); return candles([[108, 101]]); },
  });
  assert.deepEqual(asked, ['AAA']);
  assert.equal(perf.results.L.status, 'ziel1'); // Treffer, aber Ziel 2 noch möglich
  assert.equal(perf.results.L.done, false);
  assert.equal(perf.results.S.status, 'stop');
});
