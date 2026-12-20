import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, parseTrExport, mergeRows, analyze, weekStart, matchSignal, nameKey } from '../docs/depot.js';

const HEAD = 'datetime,date,account_type,category,type,asset_class,name,symbol,shares,price,amount,fee,tax,currency,original_amount,original_currency,fx_rate,description,transaction_id,counterparty_name,counterparty_iban,payment_reference,mcc_code';
const row = (o) => [o.dt || `${o.date}T10:00:00.000Z`, o.date, 'DEFAULT', o.cat, o.type, o.ac || 'STOCK', o.name || '', o.isin || '', o.shares ?? '', o.price ?? '', o.amount ?? '', o.fee ?? '', o.tax ?? '', 'EUR', '', '', '', '', o.id, '', '', '', '']
  .map((x) => `"${String(x).replace(/"/g, '""')}"`).join(',');

const CSV = [
  HEAD,
  row({ id: 't1', date: '2026-12-01', cat: 'CASH', type: 'DEPOSIT', amount: '1000.00' }),
  row({ id: 't2', date: '2026-12-02', cat: 'TRADING', type: 'BUY', name: 'NVIDIA Corp.', isin: 'US67066G1040', shares: '2', price: '100', amount: '-200.00', fee: '-1.00' }),
  row({ id: 't3', date: '2026-12-03', cat: 'TRADING', type: 'BUY', name: 'NVIDIA Corp.', isin: 'US67066G1040', shares: '2', price: '110', amount: '-220.00', fee: '-1.00' }),
  // Woche ab 07.12.: Hälfte verkaufen mit Gewinn, Dividende, Karte
  row({ id: 't4', date: '2026-12-08', cat: 'TRADING', type: 'SELL', name: 'NVIDIA Corp.', isin: 'US67066G1040', shares: '-2', price: '130', amount: '260.00', fee: '-1.00', tax: '-10.00' }),
  row({ id: 't5', date: '2026-12-09', cat: 'CASH', type: 'DIVIDEND', name: 'Allianz SE', isin: 'DE0008404005', amount: '12.00', tax: '-3.00' }),
  row({ id: 't6', date: '2026-12-10', cat: 'CASH', type: 'CARD_TRANSACTION', amount: '-25.50' }),
  row({ id: 't7', date: '2026-12-11', cat: 'CASH', type: 'CARD_ORDERING_FEE', amount: '0.000000', fee: '-5.00' }),
  // Verkauf ohne Kauf in der Historie
  row({ id: 't8', date: '2026-12-11', cat: 'TRADING', type: 'SELL', name: 'Rheinmetall AG', isin: 'DE0007030033', shares: '-1', price: '1500', amount: '1500.00', fee: '-1.00' }),
].join('\n');

test('CSV mit Anführungszeichen, Kommas und Semikolon lesen', () => {
  assert.deepEqual(parseCsv('a,b\n"x, y","sag ""hi"""\n'), [['a', 'b'], ['x, y', 'sag "hi"']]);
  assert.deepEqual(parseCsv('a;b\r\n1;2'), [['a', 'b'], ['1', '2']]);
});

test('Trade-Republic-Export erkennen und falsche Dateien ablehnen', () => {
  const rows = parseTrExport(CSV);
  assert.equal(rows.length, 8);
  assert.equal(rows[1].shares, 2);
  assert.equal(rows[1].fee, -1);
  assert.throws(() => parseTrExport('Datum;Typ;Wert\n01.01.2026;Kauf;10'), /alte Exportformat/);
  assert.throws(() => parseTrExport('foo,bar\n1,2'), /fehlen die Spalten/);
});

test('Doppelte Buchungen beim zweiten Hochladen ignorieren', () => {
  const a = parseTrExport(CSV);
  assert.equal(mergeRows(a, a).length, 8);
});

test('Woche beginnt am Montag', () => {
  assert.equal(weekStart('2026-12-20'), '2026-12-14'); // Sonntag
  assert.equal(weekStart('2026-12-14'), '2026-12-14');
  assert.equal(weekStart('2026-12-08'), '2026-12-07');
});

test('Wochenrückblick: Gewinn nach Durchschnittskosten, Dividende, Steuern, Gebühren', () => {
  const { weeks, positions, warnings } = analyze(parseTrExport(CSV));
  const w1 = weeks['2026-11-30'];
  assert.equal(w1.invested, 422); // 2×(Betrag + 1 € Gebühr)
  assert.equal(w1.deposits, 1000);
  assert.equal(w1.result, 0);

  const w2 = weeks['2026-12-07'];
  // Einstand je Stück (201 + 221) / 4 = 105,50 → 2 Stück = 211; Erlös 260 − 1 = 259 → +48
  const nv = w2.trades.find((t) => t.isin === 'US67066G1040');
  assert.equal(nv.pnl, 48);
  assert.equal(Math.round(nv.pnlPct * 10) / 10, 22.7);
  assert.equal(nv.closed, false);
  assert.equal(w2.realized, 48);
  assert.equal(w2.realizedComplete, false); // Rheinmetall ohne Kauf
  assert.equal(w2.dividends, 12);
  assert.equal(w2.tax, -13);
  assert.equal(w2.result, 60);
  assert.equal(w2.resultAfterTax, 47);
  assert.equal(w2.card, -25.5);
  assert.equal(w2.fees, 7); // 2 Ordergebühren + 5 € Karte bestellt
  assert.equal(w2.wins, 1);
  assert.ok(warnings.length === 1);

  assert.equal(positions.length, 1);
  assert.equal(positions[0].shares, 2);
  assert.equal(positions[0].cost, 211);
});

test('Gebühr schon im Betrag enthalten wird nicht doppelt gezählt', () => {
  const csv = [HEAD,
    row({ id: 'a', date: '2026-12-01', cat: 'TRADING', type: 'BUY', name: 'X', isin: 'X1', shares: '10', price: '10', amount: '-101.00', fee: '-1.00' }),
    row({ id: 'b', date: '2026-12-02', cat: 'TRADING', type: 'SELL', name: 'X', isin: 'X1', shares: '-10', price: '12', amount: '119.00', fee: '-1.00' }),
  ].join('\n');
  const { weeks } = analyze(parseTrExport(csv));
  assert.equal(weeks['2026-11-30'].realized, 18);
});

test('Split ändert Stückzahl, nicht den Einstand', () => {
  const csv = [HEAD,
    row({ id: 'a', date: '2026-12-01', cat: 'TRADING', type: 'BUY', name: 'X', isin: 'X1', shares: '1', price: '100', amount: '-100', fee: '' }),
    row({ id: 'b', date: '2026-12-02', cat: 'CORPORATE_ACTION', type: 'SPLIT', name: 'X', isin: 'X1', shares: '9' }),
    row({ id: 'c', date: '2026-12-03', cat: 'TRADING', type: 'SELL', name: 'X', isin: 'X1', shares: '-10', price: '11', amount: '110', fee: '' }),
  ].join('\n');
  const { weeks } = analyze(parseTrExport(csv));
  assert.equal(weeks['2026-11-30'].realized, 10);
});

test('Kauf einem Signal zuordnen (Name + Zeitfenster)', () => {
  assert.equal(nameKey('NVIDIA Corp.'), 'nvidia');
  assert.equal(nameKey('The Coca-Cola Co'), 'coca');
  const signals = [{ id: 's1', symbol: 'NVDA', name: 'NVIDIA Corporation', createdAt: '2026-12-01T15:00:00Z' }];
  assert.equal(matchSignal({ name: 'NVIDIA Corp.', buyDate: '2026-12-02' }, signals)?.id, 's1');
  assert.equal(matchSignal({ name: 'NVIDIA Corp.', buyDate: '2026-12-20' }, signals), null);
  assert.equal(matchSignal({ name: 'Apple Inc.', buyDate: '2026-12-02' }, signals), null);
});
