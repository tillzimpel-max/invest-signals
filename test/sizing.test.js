import test from 'node:test';
import assert from 'node:assert/strict';
import { positionSize, parseNum, toInput } from '../docs/sizing.js';

test('Zahlen mit Komma lesen und schreiben', () => {
  assert.equal(parseNum('12,5'), 12.5);
  assert.equal(parseNum('1.234,56'), 1234.56);
  assert.equal(parseNum('12.5'), 12.5);
  assert.equal(parseNum('50 €'), 50);
  assert.ok(Number.isNaN(parseNum('')));
  assert.equal(toInput(92.5926), '92,59');
  assert.equal(toInput(0.01234), '0,0123');
  assert.equal(toInput(null), '');
});

test('Long: Stückzahl aus Risiko und Stop', () => {
  const r = positionSize({ entry: 100, stop: 94, risk: 50 });
  assert.equal(r.direction, 'long');
  assert.equal(r.perShare, 6);
  assert.equal(r.shares, 8); // 50 / 6 = 8,33 → 8 ganze Stück
  assert.equal(r.position, 800);
  assert.equal(r.loss, 48);
  assert.equal(r.profitAt(109), 72);
});

test('Gebühren werden vom Risiko abgezogen', () => {
  const r = positionSize({ entry: 100, stop: 94, risk: 50, fees: 2 });
  assert.equal(r.shares, 8); // 48 / 6 = 8
  assert.equal(r.loss, 50);
  assert.equal(r.profitAt(109), 70);
  assert.equal(positionSize({ entry: 100, stop: 94, risk: 2, fees: 2 }).ok, false);
});

test('Short: Stop über dem Einstieg', () => {
  const r = positionSize({ entry: 50, stop: 55, risk: 100 });
  assert.equal(r.direction, 'short');
  assert.equal(r.shares, 20);
  assert.equal(r.profitAt(40), 200);
});

test('Kontogröße begrenzt die Position', () => {
  const r = positionSize({ entry: 100, stop: 99, risk: 100, account: 2000 });
  assert.equal(r.capped, true);
  assert.equal(r.shares, 20);
  assert.equal(r.accountPct, 100);
  assert.equal(r.loss, 20);
});

test('Zu wenig Risiko für ein Stück, Bruchstücke helfen', () => {
  const r = positionSize({ entry: 90000, stop: 85000, risk: 100, fees: 2 });
  assert.equal(r.shares, 0);
  assert.equal(r.minRisk, 5002);
  const f = positionSize({ entry: 90000, stop: 85000, risk: 100, fees: 2, fractional: true });
  assert.equal(f.shares, 0.0196);
  assert.ok(f.loss <= 100);
});

test('Ungültige Eingaben', () => {
  assert.equal(positionSize({ entry: 100, stop: 100, risk: 50 }).ok, false);
  assert.equal(positionSize({ entry: NaN, stop: 90, risk: 50 }).ok, false);
  assert.equal(positionSize({ entry: 100, stop: 90, risk: 0 }).ok, false);
});
