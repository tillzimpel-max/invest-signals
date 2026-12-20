// Wochenrückblick: Trade-Republic-Transaktionsexport (CSV) lokal auswerten.
// Die Buchungen bleiben im localStorage dieses Geräts. Es wird nichts hochgeladen.
import { esc, nf, loadFile, DEMO } from './shared.js';
import { parseTrExport, mergeRows, analyze, weekStart, addDays, matchSignal } from './depot.js';

const KEY = 'depot_rows';
const $ = (s) => document.querySelector(s);
const state = { rows: [], result: null, week: null, signals: [], demo: false };

const eur = (x, sign = false) => (x == null ? '–' : `${sign && x > 0 ? '+' : ''}${nf(x, 2, false)} €`);
const pctTxt = (x) => (x == null ? '' : `${x >= 0 ? '+' : ''}${nf(x, 1)} %`);
const cls = (x) => (x == null || Math.abs(x) < 0.005 ? '' : x > 0 ? 'up' : 'down');
const qty = (x) => Number(x).toLocaleString('de-DE', { maximumFractionDigits: 6 });
const dm = (d) => `${d.slice(8, 10)}.${d.slice(5, 7)}.`;
const dmy = (d) => `${dm(d)}${d.slice(0, 4)}`;
const isoWeek = (date) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 3 - ((d.getUTCDay() + 6) % 7));
  const jan4 = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((d - jan4) / 864e5 - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7);
};
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { t.hidden = true; }, 3500);
}

// ---------- Speicher ----------
function loadRows() {
  try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; }
}
function saveRows(rows) {
  try { localStorage.setItem(KEY, JSON.stringify(rows)); return true; } catch { return false; }
}

// ---------- Ablauf ----------
function recompute() {
  state.result = state.rows.length ? analyze(state.rows) : null;
  if (!state.result) { state.week = null; return; }
  const current = weekStart(today());
  // Standard: aktuelle Woche, wenn sie schon Buchungen hat, sonst die letzte Woche mit Buchungen
  if (!state.week || !state.result.weeks[state.week]) {
    state.week = state.result.weeks[current] ? current : weekStart(state.result.last);
  }
}

async function onFile(file) {
  if (!file) return;
  try {
    const text = await file.text();
    const fresh = parseTrExport(text);
    if (!fresh.length) throw new Error('In der Datei stehen keine Buchungen.');
    const before = state.demo ? 0 : state.rows.length;
    state.rows = mergeRows(state.demo ? [] : state.rows, fresh);
    state.demo = false;
    if (!saveRows(state.rows)) toast('Speicher voll: Die Daten gelten nur bis zum Schließen der Seite.');
    else toast(`${state.rows.length - before} neue Buchungen übernommen.`);
    state.week = null;
    recompute();
    render();
  } catch (e) {
    toast(e.message || 'Datei konnte nicht gelesen werden.');
  } finally {
    $('#file').value = '';
  }
}

function clearAll() {
  if (state.demo) { state.demo = false; state.rows = loadRows(); recompute(); return render(); }
  localStorage.removeItem(KEY);
  state.rows = [];
  recompute();
  render();
  toast('Depotdaten auf diesem Gerät gelöscht.');
}

// ---------- Ansicht ----------
function render() {
  const v = $('#view');
  if (!state.result) { v.innerHTML = emptyView(); return; }
  const { weeks, first, last, warnings } = state.result;
  const w = weeks[state.week] || { ...emptyLike(state.week) };
  const curWeek = weekStart(today());
  const stale = last < addDays(curWeek, 0) && state.week === weekStart(last) && !state.demo;

  $('#sub').textContent = state.demo ? 'Beispiel mit ausgedachten Zahlen' : `Daten vom ${dmy(first)} bis ${dmy(last)}`;

  const trades = w.trades.map((t) => {
    const sig = matchSignal(t, state.signals);
    return `<li>
      <div class="tr-main">
        <b>${esc(t.name || t.isin)}</b>
        <span class="muted">${dm(t.date)} · ${qty(t.shares)} Stk. · ${t.buyPrice != null ? `${nf(t.buyPrice)} → ` : ''}${nf(t.sellPrice)} €</span>
        ${sig ? `<span class="badge ok" title="Kauf passt zeitlich und vom Namen zu einem Signal">📡 Signal ${esc(sig.symbol)}</span>` : ''}
        ${t.closed ? '' : '<span class="badge wait">Teilverkauf</span>'}
      </div>
      <div class="tr-res ${cls(t.pnl)}">${t.pnl == null ? '<span class="muted">Kauf fehlt</span>' : `${eur(t.pnl, true)}<small>${pctTxt(t.pnlPct)}</small>`}</div>
    </li>`;
  }).join('');

  const buys = w.buys.map((b) => `<li><div class="tr-main"><b>${esc(b.name || b.isin)}</b>
      <span class="muted">${dm(b.date)} · ${qty(b.shares)} Stk. zu ${nf(b.price)} €</span>
      ${matchSignal(b, state.signals) ? '<span class="badge ok">📡 Signal</span>' : ''}</div>
      <div class="tr-res">${eur(b.cost)}</div></li>`).join('');

  const money = [
    ['Einzahlungen', w.deposits], ['Auszahlungen', w.withdrawals], ['Kartenzahlungen', w.card], ['Sonstiges', w.other],
  ].filter(([, x]) => Math.abs(x) >= 0.005);

  v.innerHTML = `
    <div class="week-nav">
      <button class="icon-btn" data-step="-7" aria-label="Woche davor">‹</button>
      <div><b>KW ${isoWeek(state.week)}</b><span class="muted">${dm(state.week)} – ${dmy(addDays(state.week, 6))}${state.week === curWeek ? ' · diese Woche' : ''}</span></div>
      <button class="icon-btn" data-step="7" aria-label="Woche danach" ${state.week >= curWeek ? 'disabled' : ''}>›</button>
    </div>

    ${state.demo ? '<div class="hint">🧪 Beispiel mit ausgedachten Zahlen. Lade deinen eigenen Export über <b>＋</b>.</div>' : ''}
    ${stale ? `<div class="hint">Dein Export geht nur bis ${dmy(last)}. Für die aktuelle Woche in der Trade-Republic-App einen neuen Export erstellen und über <b>＋</b> laden.</div>` : ''}

    <article class="card hero">
      <div class="muted">Diese Woche verdient (nach Steuern)</div>
      <div class="big ${cls(w.resultAfterTax)}">${eur(w.resultAfterTax, true)}</div>
      <div class="muted">vor Steuern ${eur(w.result, true)}${w.realizedComplete ? '' : ' · unvollständig, Kaufdaten fehlen'}</div>
      <div class="grid">
        <div><span>Aus Verkäufen</span><b class="${cls(w.realized)}">${eur(w.realized, true)}</b><small>nach Ordergebühren</small></div>
        <div><span>Dividenden &amp; Zinsen</span><b class="${cls(w.income)}">${eur(w.income, true)}</b></div>
        <div><span>Steuern</span><b class="${cls(w.tax)}">${eur(w.tax, true)}</b></div>
        <div><span>Gebühren</span><b>${eur(w.fees)}</b><small>Orders, Karte o. ä.</small></div>
        <div><span>Verkäufe</span><b>${w.trades.length}</b><small>${w.wins} im Plus · ${w.losses} im Minus</small></div>
        <div><span>Gekauft für</span><b>${eur(w.invested)}</b></div>
      </div>
      ${w.best && w.trades.length > 1 ? `<p class="muted hero-note">Bester Trade: <b class="up">${esc(w.best.name)} ${eur(w.best.pnl, true)}</b>${w.worst && w.worst !== w.best ? ` · Schwächster: <b class="${cls(w.worst.pnl)}">${esc(w.worst.name)} ${eur(w.worst.pnl, true)}</b>` : ''}</p>` : ''}
    </article>

    ${chart()}

    <article class="card">
      <div class="title">Verkäufe</div>
      ${trades ? `<ul class="tr-list">${trades}</ul>` : '<p class="muted">Diese Woche nichts verkauft.</p>'}
      <p class="muted fine">Gewinn = Verkaufserlös minus durchschnittlicher Kaufpreis (inkl. Ordergebühren). Noch nicht verkaufte Positionen zählen nicht mit.</p>
    </article>

    ${buys ? `<article class="card"><div class="title">Käufe</div><ul class="tr-list">${buys}</ul></article>` : ''}

    ${money.length ? `<article class="card"><div class="title">Geld bewegt</div><div class="grid">${money.map(([k, x]) => `<div><span>${k}</span><b>${eur(x, true)}</b></div>`).join('')}</div>
      <p class="muted fine">Zählt nicht zum Gewinn.</p></article>` : ''}

    ${w.notes?.length || warnings.length ? `<article class="card"><ul class="flags">${[...warnings, ...(w.notes || [])].map((n) => `<li>⚠︎ ${esc(n)}</li>`).join('')}</ul></article>` : ''}

    ${positionsCard()}

    <div class="actions">
      <button class="btn primary" id="add-file-2">Neuen Export hinzufügen</button>
      <button class="btn danger" id="clear">${state.demo ? 'Beispiel schließen' : 'Depotdaten von diesem Gerät löschen'}</button>
    </div>`;
}

const emptyLike = (start) => ({
  start, trades: [], buys: [], realized: 0, realizedComplete: true, income: 0, tax: 0, fees: 0, invested: 0,
  result: 0, resultAfterTax: 0, wins: 0, losses: 0, deposits: 0, withdrawals: 0, card: 0, other: 0, notes: [],
});

// Ergebnis der letzten 12 Wochen als Balken
function chart() {
  const list = [];
  for (let i = 11; i >= 0; i--) {
    const s = addDays(state.week, -7 * i);
    list.push({ s, x: state.result.weeks[s]?.resultAfterTax ?? 0 });
  }
  const max = Math.max(1, ...list.map((l) => Math.abs(l.x)));
  const sum = list.reduce((a, l) => a + l.x, 0);
  return `<article class="card">
    <div class="stat-head"><span class="title">Letzte 12 Wochen</span><b class="${cls(sum)}">${eur(sum, true)}</b></div>
    <div class="weeks">${list.map((l) => `<button class="wk ${l.s === state.week ? 'sel' : ''}" data-week="${l.s}" title="KW ${isoWeek(l.s)}: ${eur(l.x, true)}">
      <i class="${l.x >= 0 ? 'pos' : 'neg'}" style="height:${Math.max(2, (Math.abs(l.x) / max) * 100)}%"></i><span>${isoWeek(l.s)}</span></button>`).join('')}</div>
    <p class="muted fine">Nach Steuern, je Kalenderwoche. Antippen zum Anzeigen.</p>
  </article>`;
}

function positionsCard() {
  const ps = state.result.positions;
  if (!ps.length) return '';
  return `<article class="card">
    <div class="title">Noch im Depot (${ps.length})</div>
    <ul class="tr-list">${ps.slice(0, 30).map((p) => `<li><div class="tr-main"><b>${esc(p.name || p.isin)}</b>
      <span class="muted">${qty(p.shares)} Stk. · Ø ${nf(p.avg)} €${p.unknownCost ? ' · Einstand unsicher' : ''}</span></div>
      <div class="tr-res">${eur(p.cost)}</div></li>`).join('')}</ul>
    <p class="muted fine">Kaufwert laut Export, nicht der aktuelle Kurs. Buchgewinne siehst du in der Trade-Republic-App.</p>
  </article>`;
}

function emptyView() {
  $('#sub').textContent = 'Dein Trade-Republic-Depot';
  return `<article class="card">
    <div class="title">So bekommst du deinen Wochenrückblick</div>
    <ol class="steps">
      <li>Trade-Republic-App öffnen → <b>Profil</b> bzw. <b>Service</b> → <b>Kontoauszüge</b> → <b>Transaktionsexport</b>.</li>
      <li>Zeitraum <b>ab Kontoeröffnung</b> wählen (sonst fehlen alte Kaufkurse) und <b>Erstellen</b> tippen.</li>
      <li>Datei in <b>Dateien</b> sichern und hier auf <b>CSV-Datei auswählen</b> tippen.</li>
    </ol>
    <button class="btn primary" id="add-file-2">CSV-Datei auswählen</button>
    <button class="btn" id="demo" style="width:100%;margin-top:8px">Beispiel ansehen</button>
    <p class="muted fine">🔒 Kein Login, kein Passwort, kein Zugriff auf dein Konto. Die App liest nur die Datei, die du ihr gibst, und speichert sie nur auf diesem Gerät.
    Ab dann reicht einmal pro Woche ein neuer Export (z. B. die letzten 7 Tage), doppelte Buchungen werden erkannt.</p>
  </article>`;
}

// ---------- Beispiel ----------
function demoRows() {
  const head = 'datetime,date,account_type,category,type,asset_class,name,symbol,shares,price,amount,fee,tax,currency,original_amount,original_currency,fx_rate,description,transaction_id,counterparty_name,counterparty_iban,payment_reference,mcc_code';
  const w = weekStart(today());
  const d = (n) => addDays(w, n);
  const L = [];
  const add = (date, cat, type, name, isin, shares, price, amount, fee = '', tax = '') => L.push(
    [`${date}T10:00:00Z`, date, 'DEFAULT', cat, type, 'STOCK', name, isin, shares, price, amount, fee, tax, 'EUR', '', '', '', '', `demo-${L.length}`, '', '', '', ''].join(','));
  add(d(-60), 'CASH', 'DEPOSIT', '', '', '', '', 3000);
  add(d(-40), 'TRADING', 'BUY', 'NVIDIA Corp', 'US67066G1040', 5, 118, -590, -1);
  add(d(-30), 'TRADING', 'BUY', 'Rheinmetall AG', 'DE0007030033', 1, 1480, -1480, -1);
  add(d(-23), 'TRADING', 'SELL', 'Rheinmetall AG', 'DE0007030033', -1, 1561, 1561, -1, -20.9);
  add(d(-16), 'TRADING', 'BUY', 'Palantir Technologies', 'US69608A1088', 10, 61.2, -612, -1);
  add(d(-10), 'TRADING', 'SELL', 'Palantir Technologies', 'US69608A1088', -10, 58.4, 584, -1);
  add(d(-8), 'TRADING', 'BUY', 'Allianz SE', 'DE0008404005', 2, 352, -704, -1);
  add(d(-6), 'TRADING', 'BUY', 'Plug Power', 'US72919P2020', 200, 2.11, -422, -1);
  add(d(0), 'TRADING', 'SELL', 'NVIDIA Corp', 'US67066G1040', -3, 131.5, 394.5, -1, -9.6);
  add(d(1), 'TRADING', 'SELL', 'Plug Power', 'US72919P2020', -200, 1.98, 396, -1);
  add(d(2), 'CASH', 'DIVIDEND', 'Allianz SE', 'DE0008404005', '', '', 7.6, '', -2);
  add(d(2), 'CASH', 'INTEREST_PAYMENT', '', '', '', '', 3.12);
  add(d(3), 'CASH', 'CARD_TRANSACTION', '', '', '', '', -18.4);
  return parseTrExport([head, ...L].join('\n'));
}

// ---------- Start ----------
document.addEventListener('click', (e) => {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.id === 'add-file' || t.id === 'add-file-2') $('#file').click();
  else if (t.id === 'clear') clearAll();
  else if (t.id === 'demo') { state.demo = true; state.rows = demoRows(); state.week = null; recompute(); render(); }
  else if (t.dataset.step) { state.week = addDays(state.week, Number(t.dataset.step)); render(); window.scrollTo(0, 0); }
  else if (t.dataset.week) { state.week = t.dataset.week; render(); }
});
$('#file').addEventListener('change', (e) => onFile(e.target.files?.[0]));

state.rows = loadRows();
if (!state.rows.length && new URLSearchParams(location.search).has('beispiel')) { state.demo = true; state.rows = demoRows(); }
recompute();
render();

// Signale für den Abgleich (nur Namen und Datum, still im Hintergrund)
(async () => {
  try {
    const [s, p] = await Promise.all([
      loadFile(DEMO ? 'demo.json' : 'signals.json', []),
      loadFile('performance.json', { results: {} }),
    ]);
    const list = Array.isArray(s.data) ? s.data : s.data?.signals || [];
    state.signals = [...list, ...Object.values(p.data?.results || {})].filter((x) => x?.name && x?.createdAt);
    if (state.result) render();
  } catch { /* ohne Abgleich weiter */ }
})();
