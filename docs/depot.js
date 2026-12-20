// Wochenrückblick aus dem Trade-Republic-Transaktionsexport (CSV).
// Reine Rechnung ohne Browser- oder Node-APIs, damit sie in App und Tests gleich läuft.
// Die CSV wird nur im Browser gelesen und nie ins Repo geschrieben.
//
// Format (seit April 2026, App → Profil/Service → Kontoauszüge → Transaktionsexport), 23 Spalten:
// datetime,date,account_type,category,type,asset_class,name,symbol,shares,price,amount,fee,tax,currency,
// original_amount,original_currency,fx_rate,description,transaction_id,counterparty_name,counterparty_iban,payment_reference,mcc_code
// Vorzeichen: Kauf shares > 0 und amount < 0, Verkauf shares < 0 und amount > 0.

const REQUIRED = ['date', 'category', 'type', 'shares', 'amount'];

// ---------- CSV lesen ----------
export function parseCsv(text) {
  const src = String(text || '').replace(/^\uFEFF/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] || '';
  const delim = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x !== '')) rows.push(row);
  return rows;
}

const num = (s) => {
  if (s == null) return null;
  const t = String(s).trim();
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

/** CSV-Text → einheitliche Buchungen. Wirft einen Fehler mit deutschem Text, wenn die Datei nicht passt. */
export function parseTrExport(text) {
  const table = parseCsv(text);
  if (!table.length) throw new Error('Die Datei ist leer.');
  const head = table[0].map((h) => h.trim().toLowerCase());
  if (head.includes('datum') && head.includes('typ')) {
    throw new Error('Das ist das alte Exportformat. Bitte in der Trade-Republic-App den neuen „Transaktionsexport“ nutzen.');
  }
  const missing = REQUIRED.filter((k) => !head.includes(k));
  if (missing.length) throw new Error(`Das sieht nicht nach dem Trade-Republic-Transaktionsexport aus (es fehlen die Spalten ${missing.join(', ')}).`);
  const col = (r, k) => { const i = head.indexOf(k); return i < 0 ? '' : (r[i] ?? '').trim(); };

  const out = [];
  table.slice(1).forEach((r, n) => {
    const date = col(r, 'date') || col(r, 'datetime').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    out.push({
      id: col(r, 'transaction_id') || `zeile-${n + 2}-${col(r, 'datetime')}`,
      datetime: col(r, 'datetime'),
      date,
      category: col(r, 'category').toUpperCase(),
      type: col(r, 'type').toUpperCase(),
      assetClass: col(r, 'asset_class').toUpperCase(),
      name: col(r, 'name'),
      isin: col(r, 'symbol'),
      shares: num(col(r, 'shares')),
      price: num(col(r, 'price')),
      amount: num(col(r, 'amount')),
      fee: num(col(r, 'fee')),
      tax: num(col(r, 'tax')),
      currency: col(r, 'currency') || 'EUR',
      description: col(r, 'description'),
    });
  });
  return out;
}

/** Neue Buchungen zu vorhandenen hinzufügen (doppelte über die Transaktions-ID raus). */
export function mergeRows(oldRows = [], newRows = []) {
  const map = new Map();
  for (const r of [...oldRows, ...newRows]) map.set(r.id, r);
  return [...map.values()].sort((a, b) => (a.datetime || a.date).localeCompare(b.datetime || b.date));
}

// ---------- Einordnen ----------
export function classify(r) {
  const t = r.type;
  if (r.category === 'TRADING' || ((r.category === 'CRYPTO') && r.shares)) {
    if (t.includes('SELL') || (r.shares != null && r.shares < 0)) return 'sell';
    return 'buy';
  }
  if (r.category === 'DELIVERY') return (r.shares ?? 0) < 0 ? 'out' : 'in';
  if (r.category === 'CORPORATE_ACTION') return r.shares ? 'corp' : 'other';
  if (/DIVIDEND|DISTRIBUTION|AUSSCHUETT|AUSSCHÜTT/.test(t)) return 'dividend';
  if (/INTEREST|ZINS/.test(t)) return 'interest';
  if (/FEE|GEBUEHR|GEBÜHR/.test(t)) return 'fee';
  if (/CARD/.test(t)) return 'card';
  if (/DEPOSIT|EINZAHLUNG|TRANSFER_IN|INCOMING/.test(t)) return 'deposit';
  if (/WITHDRAW|AUSZAHLUNG|TRANSFER_OUT|OUTGOING/.test(t)) return 'withdrawal';
  if (/TRANSFER|PAYMENT|SEPA/.test(t)) return (r.amount ?? 0) >= 0 ? 'deposit' : 'withdrawal';
  return 'other';
}

// Ist die Gebühr schon im Betrag enthalten? Wenn |Betrag| ≈ Stück × Kurs ± Gebühr, ja.
function cashOfTrade(r, isBuy) {
  const amt = Math.abs(r.amount ?? 0);
  const fee = Math.abs(r.fee ?? 0);
  const gross = r.shares != null && r.price != null ? Math.abs(r.shares * r.price) : null;
  const feeIncluded = fee > 0 && gross != null && Math.abs(amt - (isBuy ? gross + fee : gross - fee)) <= 0.02 && Math.abs(amt - gross) > 0.02;
  if (isBuy) return feeIncluded ? amt : amt + fee;
  return feeIncluded ? amt : amt - fee;
}

// ---------- Wochen ----------
/** Montag der Woche (YYYY-MM-DD) für ein Datum YYYY-MM-DD. */
export function weekStart(date) {
  const d = new Date(`${date}T12:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7; // Mo = 0
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}
export function addDays(date, n) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const emptyWeek = (start) => ({
  start, end: addDays(start, 6),
  realized: 0, realizedComplete: true, trades: [], buys: [], fees: 0, tax: 0,
  dividends: 0, interest: 0, deposits: 0, withdrawals: 0, card: 0, other: 0,
  invested: 0, sold: 0, notes: [],
});

const r2 = (x) => Math.round(x * 100) / 100;

/**
 * Geht alle Buchungen der Reihe nach durch (Durchschnittskosten je Wertpapier) und
 * fasst sie je Woche zusammen. Ergebnis: { weeks: { [montag]: Woche }, positions, first, last, warnings }
 */
export function analyze(rows) {
  const pos = new Map(); // isin → { name, shares, cost, unknownCost }
  const weeks = {};
  const warnings = new Set();
  const wk = (date) => (weeks[weekStart(date)] ||= emptyWeek(weekStart(date)));
  const keyOf = (r) => r.isin || r.name;
  const sorted = [...rows].sort((a, b) => (a.datetime || a.date).localeCompare(b.datetime || b.date));

  for (const r of sorted) {
    const kind = classify(r);
    const w = wk(r.date);
    if (r.tax) w.tax += r.tax;
    const p = pos.get(keyOf(r)) || { name: r.name, isin: r.isin, shares: 0, cost: 0, unknownCost: false, firstBuy: null };

    if (kind === 'buy' || kind === 'in') {
      const sh = Math.abs(r.shares ?? 0);
      let cost;
      if (kind === 'buy') {
        cost = cashOfTrade(r, true);
        w.fees += Math.abs(r.fee ?? 0);
        w.invested += cost;
        w.buys.push({ date: r.date, name: r.name, isin: r.isin, shares: sh, price: r.price, cost: r2(cost) });
      } else {
        cost = r.price != null ? sh * r.price : 0;
        if (r.price == null) p.unknownCost = true;
      }
      if (p.shares <= 1e-9) p.firstBuy = r.date;
      p.shares += sh;
      p.cost += cost;
      p.name = r.name || p.name;
      pos.set(keyOf(r), p);
    } else if (kind === 'sell' || kind === 'out') {
      const sh = Math.abs(r.shares ?? 0);
      const held = p.shares;
      const avg = held > 1e-9 ? p.cost / held : null;
      const part = held > 1e-9 ? Math.min(sh, held) / held : 0;
      const costPart = p.cost * part;
      if (kind === 'sell') {
        const proceeds = cashOfTrade(r, false);
        w.fees += Math.abs(r.fee ?? 0);
        w.sold += proceeds;
        const missing = sh > held + 1e-6;
        const pnl = missing || p.unknownCost ? null : proceeds - costPart;
        if (pnl == null) {
          w.realizedComplete = false;
          warnings.add('Für manche Verkäufe fehlen die Kaufdaten. Am besten den Export ab Kontoeröffnung erstellen.');
        } else w.realized += pnl;
        w.trades.push({
          date: r.date, name: r.name || p.name, isin: r.isin, shares: sh, sellPrice: r.price,
          buyPrice: avg, buyDate: p.firstBuy, proceeds: r2(proceeds), cost: pnl == null ? null : r2(costPart),
          pnl: pnl == null ? null : r2(pnl), pnlPct: pnl == null || !costPart ? null : (pnl / costPart) * 100,
          tax: r.tax || 0, closed: sh >= held - 1e-6,
        });
      }
      p.shares = Math.max(0, held - sh);
      p.cost = Math.max(0, p.cost - costPart);
      if (p.shares <= 1e-9) { p.shares = 0; p.cost = 0; p.unknownCost = false; }
      pos.set(keyOf(r), p);
    } else if (kind === 'corp') {
      // Split, Gratisaktien, Umtausch: Stückzahl ändern, Einstand bleibt gleich
      p.shares = Math.max(0, p.shares + r.shares);
      if (p.shares <= 1e-9) { p.shares = 0; p.cost = 0; }
      pos.set(keyOf(r), p);
      w.notes.push(`Kapitalmaßnahme bei ${r.name || r.isin} (${r.type || 'unbekannt'}) – Stückzahl angepasst, Einstand unverändert.`);
    } else if (kind === 'dividend') w.dividends += r.amount ?? 0;
    else if (kind === 'interest') w.interest += r.amount ?? 0;
    else if (kind === 'fee') w.fees += Math.abs(r.amount || r.fee || 0);
    else if (kind === 'deposit') w.deposits += r.amount ?? 0;
    else if (kind === 'withdrawal') w.withdrawals += r.amount ?? 0;
    else if (kind === 'card') w.card += r.amount ?? 0;
    else w.other += r.amount ?? 0;
  }

  for (const w of Object.values(weeks)) {
    for (const k of ['realized', 'fees', 'tax', 'dividends', 'interest', 'deposits', 'withdrawals', 'card', 'other', 'invested', 'sold']) w[k] = r2(w[k]);
    w.income = r2(w.dividends + w.interest);
    w.result = r2(w.realized + w.income); // vor Steuern, Ordergebühren sind im Handelsergebnis schon drin
    w.resultAfterTax = r2(w.result + w.tax);
    const known = w.trades.filter((t) => t.pnl != null);
    w.wins = known.filter((t) => t.pnl > 0).length;
    w.losses = known.filter((t) => t.pnl <= 0).length;
    w.best = known.length ? known.reduce((a, b) => (b.pnl > a.pnl ? b : a)) : null;
    w.worst = known.length ? known.reduce((a, b) => (b.pnl < a.pnl ? b : a)) : null;
  }

  const positions = [...pos.values()].filter((p) => p.shares > 1e-9)
    .map((p) => ({ ...p, cost: r2(p.cost), avg: p.cost / p.shares }))
    .sort((a, b) => b.cost - a.cost);
  return {
    weeks,
    positions,
    first: sorted[0]?.date || null,
    last: sorted.at(-1)?.date || null,
    warnings: [...warnings],
  };
}

// ---------- Abgleich mit unseren Signalen ----------
const STOP = new Set(['inc', 'corp', 'corporation', 'ag', 'se', 'plc', 'ltd', 'nv', 'sa', 'co', 'the', 'holding', 'holdings', 'group', 'class', 'a', 'etf', 'ucits']);
export function nameKey(s) {
  return String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w.length >= 3 && !STOP.has(w))[0] || '';
}

/**
 * Passt ein Kauf zu einem unserer Signale? Gleicher Name (erstes markantes Wort) und
 * Kauf zwischen 1 Tag vor und 5 Tagen nach dem Signal. Nur eine Vermutung, weil TR keine Ticker liefert.
 */
export function matchSignal(trade, signals = []) {
  const key = nameKey(trade.name);
  const date = trade.buyDate || trade.date;
  if (!key || !date) return null;
  for (const s of signals) {
    if (!s?.createdAt || (nameKey(s.name) !== key && String(s.symbol || '').toLowerCase() !== key)) continue;
    const day = s.createdAt.slice(0, 10);
    if (date >= addDays(day, -1) && date <= addDays(day, 5)) return s;
  }
  return null;
}
