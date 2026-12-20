// Offline-Tests mit künstlichen Kursen: node --test test/*.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { sma, rsi, atr } from '../scanner/indicators.js';
import { buildContext, findSetups, enrich } from '../scanner/strategies.js';

function candlesFrom(closes, vol = 1e6, lastVol = vol) {
  return closes.map((c, i) => ({
    close: c, high: c * 1.01, low: c * 0.99, open: c, volume: i === closes.length - 1 ? lastVol : vol,
  }));
}
const quote = (sym, price, extra = {}) => ({
  symbol: sym, shortName: sym, currency: 'USD', exchange: 'NMS', fullExchangeName: 'NasdaqGS',
  quoteType: 'EQUITY', regularMarketPrice: price, marketCap: 50e9, bid: price * 0.999, ask: price * 1.001, ...extra,
});

test('Indikatoren', () => {
  assert.equal(sma([1, 2, 3, 4], 2), 3.5);
  const up = Array.from({ length: 40 }, (_, i) => 100 + i);
  assert.ok(rsi(up) > 90);
  const flat = Array(30).fill(10);
  assert.ok(Math.abs(atr(flat.map((x) => x * 1.01), flat.map((x) => x * 0.99), flat) - 0.2) < 1e-9);
});

test('Rücksetzer im Aufwärtstrend wird erkannt', () => {
  // 240 Tage Aufwärtstrend, dann 8 Tage Rücksetzer
  const closes = Array.from({ length: 240 }, (_, i) => 50 + i * 0.4);
  for (const m of [0.99, 1.004, 0.988, 0.995, 1.003, 0.99]) closes.push(closes.at(-1) * m);
  const candles = candlesFrom(closes);
  const price = closes.at(-1);
  const c = buildContext(quote('TEST', price, { regularMarketDayLow: price * 0.99, regularMarketVolume: 1e6 }), candles);
  // Tagestief an die 50-Tage-Linie legen
  c.dayLow = c.sma50 * 1.005;
  const setups = findSetups(c);
  const s = setups.find((x) => x.strategy === 'trend-pullback');
  assert.ok(s, 'trend-pullback erwartet, gefunden: ' + setups.map((x) => x.strategy));
  assert.ok(s.stop < price && s.target1 > price);
  const e = enrich(s, c, {});
  assert.ok(e.leverage && e.leverage.ko < s.stop, 'KO muss hinter dem Stop liegen');
  assert.ok(e.crv >= 1.4);
});

test('Ausbruch mit Volumen wird erkannt', () => {
  // Seitwärtsphase, danach Ausbruch
  const closes = Array.from({ length: 230 }, (_, i) => 100 + i * 0.03 + Math.sin(i / 2) * 2);
  closes.push(Math.max(...closes.slice(-20)) * 1.02);
  const c = buildContext(quote('BRK', closes.at(-1), { regularMarketVolume: 3e6 }), candlesFrom(closes, 1e6, 3e6));
  assert.ok(findSetups(c).some((x) => x.strategy === 'breakout'));
});

test('Runner: Warnungen bei Penny, Spread, OTC', () => {
  const closes = Array.from({ length: 100 }, () => 2);
  closes.push(2.8);
  const q = quote('PNY', 2.8, { marketCap: 80e6, regularMarketChangePercent: 40, regularMarketVolume: 9e6, bid: 2.7, ask: 2.9, exchange: 'PNK', fullExchangeName: 'Other OTC' });
  const c = buildContext(q, candlesFrom(closes, 1e6, 9e6));
  const s = findSetups(c).find((x) => x.strategy === 'runner');
  assert.ok(s);
  const e = enrich(s, c, { news: [] });
  assert.ok(e.flags.some((f) => f.includes('Trade Republic')));
  assert.ok(e.flags.some((f) => f.includes('Spread')));
  assert.ok(e.flags.some((f) => f.includes('Pump')));
  assert.equal(e.leverage, null, 'keine Hebel-Idee für Penny/OTC');
  assert.equal(e.riskLevel, 'sehr hoch');
});
