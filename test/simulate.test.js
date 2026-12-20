import { test } from 'node:test';
import assert from 'node:assert/strict';
import { monteCarlo, historicalCheck } from '../scanner/simulate.js';
import { tradeRepublicCheck } from '../scanner/strategies.js';

// Reproduzierbare Testkerzen: Zufallsweg mit leichtem Aufwärtstrend
function candles(n = 400, drift = 0.001, vol = 0.02) {
  let seed = 42, px = 100;
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const out = [];
  for (let i = 0; i < n; i++) {
    const c = px * (1 + drift + (r() - 0.5) * vol * 2);
    out.push({ date: new Date(Date.UTC(2024, 0, 1) + i * 864e5), open: px, high: Math.max(px, c) * (1 + r() * vol / 2), low: Math.min(px, c) * (1 - r() * vol / 2), close: c, volume: 1e6 * (0.5 + r()) });
    px = c;
  }
  return out;
}

test('Monte Carlo: Wahrscheinlichkeiten ergeben 100 % und sind reproduzierbar', () => {
  const sig = { symbol: 'T', direction: 'long', price: 100, stop: 95, target1: 107.5, target2: 115, strategy: 'breakout' };
  const a = monteCarlo(sig, candles());
  const b = monteCarlo(sig, candles());
  assert.deepEqual(a, b);
  assert.ok(Math.abs(a.pZiel1 + a.pStop + a.pOffen - 100) <= 1);
  assert.equal(a.cone.length, a.horizon);
  for (const p of a.cone) assert.ok(p[0] <= p[2] && p[2] <= p[4]);
});

test('Monte Carlo: Short profitiert von fallenden Kursen', () => {
  const down = candles(400, -0.004);
  const long = monteCarlo({ symbol: 'T', direction: 'long', price: 100, stop: 95, target1: 107.5, strategy: 'breakout' }, down);
  const short = monteCarlo({ symbol: 'T', direction: 'short', price: 100, stop: 105, target1: 92.5, strategy: 'breakdown' }, down);
  assert.ok(short.pZiel1 > long.pZiel1);
  assert.ok(short.pStop < long.pStop);
});

test('Rückblick liefert Zahlen, die zusammenpassen', () => {
  const h = historicalCheck({ strategy: 'breakout', direction: 'long' }, candles(600, 0.002, 0.03), { symbol: 'T' });
  assert.ok(h);
  assert.equal(h.ziel + h.stop + h.abgelaufen, h.n);
});

test('Trade-Republic-Check', () => {
  const base = { symbol: 'NVDA', exchangeCode: 'NMS', exchange: 'NasdaqGS', marketCap: 3e12, isOTC: false, isCrypto: false };
  assert.equal(tradeRepublicCheck(base, 'long', null).status, 'ja');
  assert.equal(tradeRepublicCheck({ ...base, isOTC: true }, 'long', null).status, 'nein');
  assert.equal(tradeRepublicCheck({ ...base, marketCap: 3e8 }, 'short', null).status, 'nein');
  assert.equal(tradeRepublicCheck(base, 'short', { ko: 1 }).status, 'ja');
  assert.equal(tradeRepublicCheck({ ...base, symbol: 'SAP.DE', exchangeCode: 'GER' }, 'long', null).status, 'ja');
  assert.equal(tradeRepublicCheck({ ...base, symbol: 'BTC-USD', isCrypto: true }, 'long', null).status, 'ja');
  assert.equal(tradeRepublicCheck({ ...base, symbol: 'BTC-USD', isCrypto: true }, 'short', null).status, 'nein');
});
