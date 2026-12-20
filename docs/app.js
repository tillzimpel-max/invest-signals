// Invest Signals – Feed-Ansicht (ohne Framework, ohne Build-Schritt)
import { CFG, DEMO, ADMIN, esc, nf, money, pct, ago, ghGet, loadFile, ghPut } from './shared.js';
import { positionSize, parseNum, toInput } from './sizing.js';
import { summarize, STATUS_TEXT, maxDaysFor } from './perf.js';
import { trBadge, trLine, simShort, simDetails } from './sim.js';
const $ = (s) => document.querySelector(s);

const state = {
  signals: [],
  approvals: {},
  approvalsSha: null,
  watchlist: [],
  watchSha: null,
  perf: {}, // Auswertung je Signal-ID aus performance.json
  filter: 'all',
  token: localStorage.getItem('gh_token') || '',
  open: new Set(),
};


function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (t.hidden = true), 2600);
}

async function load() {
  $('#sub').textContent = 'Lädt …';
  if (DEMO) {
    const d = await (await fetch('data/demo.json')).json();
    Object.assign(state, { signals: d.signals, approvals: d.approvals, watchlist: d.watchlist || [], perf: d.performance?.results || {} });
  } else {
    const [s, a, w, p] = await Promise.all([
      loadFile('signals.json', []),
      loadFile('approvals.json', {}),
      loadFile('watchlist.json', []),
      loadFile('performance.json', { results: {} }),
    ]);
    Object.assign(state, { signals: s.data, approvals: a.data, approvalsSha: a.sha, watchlist: w.data, watchSha: w.sha, perf: p.data?.results || {} });
  }
  render();
}

// Freigabe speichern – mit Wiederholung, falls die Datei zwischendurch geändert wurde
async function setApproval(id, patch) {
  if (DEMO) {
    state.approvals[id] = { ...(state.approvals[id] || {}), ...patch, at: new Date().toISOString() };
    render();
    return toast('Demo-Modus: nicht gespeichert');
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const fresh = await ghGet('approvals.json');
      const approvals = fresh.data || {};
      approvals[id] = { ...(approvals[id] || {}), ...patch, at: new Date().toISOString() };
      if (patch.status === 'pending') delete approvals[id].status;
      const sig = state.signals.find((s) => s.id === id);
      state.approvalsSha = await ghPut('approvals.json', approvals, fresh.sha, `${patch.status || 'Notiz'}: ${sig?.symbol || id}`);
      state.approvals = approvals;
      render();
      return toast(patch.status === 'approved' ? 'Freigegeben – Push geht gleich raus' : 'Gespeichert');
    } catch (e) {
      if (e.status !== 409 && e.status !== 422) return toast(`Fehler: ${e.message}`);
    }
  }
  toast('Konnte nicht speichern, bitte nochmal');
}

// ---------- Darstellung ----------
const statusOf = (s) => state.approvals[s.id]?.status || 'pending';
const isAdmin = () => !!state.token || (DEMO && new URLSearchParams(location.search).has('admin'));

function matches(s) {
  if (state.filter === 'all') return true;
  if (state.filter === 'perf') return false;
  if (s.type === 'overview') return false;
  if (state.filter === 'approved') return statusOf(s) === 'approved';
  if (state.filter === 'pending') return statusOf(s) === 'pending';
  if (state.filter === 'long' || state.filter === 'short') return s.direction === state.filter;
  if (state.filter === 'spec') return s.category === 'runner' || s.category === 'penny';
  return true;
}

function badge(s) {
  const st = statusOf(s);
  if (st === 'approved') return `<span class="badge ok">✅ Approved by ${esc(ADMIN)}</span>`;
  if (st === 'rejected') return `<span class="badge no">❌ Nicht approved by ${esc(ADMIN)}</span>`;
  return `<span class="badge wait">⏳ Noch nicht geprüft</span>`;
}

function overviewCard(o) {
  return `<article class="card overview" id="${esc(o.id)}">
    <div class="card-head"><div><div class="title">${esc(o.title)}</div><div class="meta">${ago(o.createdAt)} · Stimmung: <b>${esc(o.mood)}</b></div></div></div>
    <div class="grid">${(o.rows || []).map((r) => `<div><span>${esc(r.name)}</span><b class="${r.changePct >= 0 ? 'up' : 'down'}">${pct(r.changePct)}</b></div>`).join('')}</div>
  </article>`;
}

// ---------- Bilanz (Ziel oder Stop erreicht?) ----------
function outcomeBadge(s) {
  const r = state.perf[s.id];
  if (!r) return '';
  const cls = { ziel1: 'ok', ziel2: 'ok', stop: 'no', abgelaufen: 'wait', offen: 'wait' }[r.status] || 'wait';
  const extra = r.status === 'ziel1' && !r.done ? ' – Ziel 2 noch möglich'
    : r.resultPct != null ? ` (${pct(r.resultPct)})` : '';
  return `<span class="badge ${cls}" title="Automatisch nachgeprüft ${r.checkedAt ? ago(r.checkedAt) : ''}">${STATUS_TEXT[r.status] || esc(r.status)}${extra}</span>`;
}

const rate = (x) => (x.hitRate == null ? '–' : `${nf(x.hitRate, 0)} %`);
function statLine(title, x, hint = '') {
  return `<div class="stat">
    <div class="stat-head"><span>${title}</span><b class="${x.hitRate == null ? '' : x.hitRate >= 50 ? 'up' : 'down'}">${rate(x)}</b></div>
    <div class="bar"><i style="width:${x.hitRate ?? 0}%"></i></div>
    <div class="muted perf-note">${x.hits} × Ziel · ${x.stop} × Stop${x.abgelaufen ? ` · ${x.abgelaufen} abgelaufen` : ''}${x.offen ? ` · ${x.offen} laufen noch` : ''}${x.avgPct != null ? ` · Ø ${pct(x.avgPct)} je Signal` : ''}${hint}</div>
  </div>`;
}

function perfGroups() {
  const all = Object.values(state.perf);
  const approved = all.filter((r) => state.approvals[r.id]?.status === 'approved');
  return { all, approved, sAll: summarize(all), sApproved: summarize(approved) };
}

// Kurze Übersicht oben im Feed
function perfTeaser() {
  const { sAll, sApproved } = perfGroups();
  if (!sAll.total) return '';
  return `<article class="card perf-teaser" data-goto="perf">
    <div class="card-head"><div><div class="title">📊 Trefferquote</div>
      <div class="meta">Alle Signale: <b>${rate(sAll)}</b> (${sAll.hits} von ${sAll.decided}) · ✅ Approved: <b>${rate(sApproved)}</b> (${sApproved.hits} von ${sApproved.decided})</div></div>
      <div class="score">›</div></div>
  </article>`;
}

// Ganze Bilanz-Ansicht (Filter „📊 Bilanz“)
function perfView() {
  const { all, sAll, sApproved } = perfGroups();
  if (!all.length) return `<p class="empty">Noch keine Bilanz. Der Scanner prüft bei jedem Lauf nach, ob alte Signale ihr Ziel oder ihren Stop erreicht haben.</p>`;
  const byStrat = new Map();
  for (const r of all) {
    const k = r.label || r.strategy;
    if (!byStrat.has(k)) byStrat.set(k, []);
    byStrat.get(k).push(r);
  }
  const strat = [...byStrat].map(([k, rs]) => ({ k, x: summarize(rs) })).sort((a, b) => b.x.decided - a.x.decided);
  const long = summarize(all.filter((r) => r.direction !== 'short'));
  const short = summarize(all.filter((r) => r.direction === 'short'));
  const recent = all.filter((r) => r.status !== 'offen').sort((a, b) => new Date(b.hitAt || b.createdAt) - new Date(a.hitAt || a.createdAt)).slice(0, 25);
  return `<article class="card">
    <div class="title">📊 Bilanz der Signale</div>
    <p class="muted perf-note">Der Scanner schaut nach jedem Signal stündlich auf den Kurs: Wurde zuerst <b>Ziel 1</b> erreicht (Treffer) oder zuerst der <b>Stop</b> (Verlust)?
      <b>Trefferquote</b> = Treffer ÷ (Treffer + Stops). Passiert in der Haltedauer (je nach Strategie 3–14 Tage) nichts, gilt das Signal als <i>abgelaufen</i> und zählt nicht mit.
      Gerechnet ab dem Kurs beim Signal, ohne Gebühren. Weil Ziel 1 meist 1,5-mal so weit weg ist wie der Stop, reicht schon eine Quote von rund 40 % für ein Plus.</p>
    ${statLine('Alle Signale', sAll)}
    ${statLine(`✅ Approved by ${esc(ADMIN)}`, sApproved)}
    ${statLine('Long', long)}
    ${statLine('Short', short)}
  </article>
  <article class="card">
    <div class="title">Nach Strategie</div>
    ${strat.map(({ k, x }) => statLine(esc(k), x)).join('')}
  </article>
  <article class="card">
    <div class="title">Zuletzt entschieden</div>
    <ul class="perf-list">${recent.map((r) => `<li>
      <span class="dir ${r.direction === 'short' ? 'short' : 'long'}">${r.direction === 'short' ? 'S' : 'L'}</span>
      <b>${esc(r.symbol)}</b> <span class="muted">${esc(r.label || '')} · ${new Date(r.createdAt).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })}</span>
      <span class="res ${r.resultPct > 0 ? 'up' : r.resultPct < 0 ? 'down' : ''}">${STATUS_TEXT[r.status] || ''} ${pct(r.resultPct)}</span>
      ${state.approvals[r.id]?.status === 'approved' ? '<span title="Approved">✅</span>' : ''}
    </li>`).join('') || '<li class="muted">Noch nichts entschieden.</li>'}</ul>
  </article>`;
}

function signalCard(s) {
  const a = state.approvals[s.id] || {};
  const open = state.open.has(s.id);
  const dirCls = s.direction === 'long' ? 'long' : 'short';
  const tag = { runner: '🚀 Runner', penny: '🪙 Penny', krypto: '₿ Krypto', swing: '📈 Swing' }[s.category] || '';
  const lev = s.leverage
    ? `<div class="lev"><b>Hebel-Idee:</b> ${esc(s.leverage.type)} mit KO-Schwelle ≈ ${nf(s.leverage.ko)} (hinter dem Stop, <b>${nf(Math.abs(s.price - s.leverage.ko) / s.price * 100, 1)} % vom Kurs entfernt</b>) → Hebel ≈ ${nf(s.leverage.leverage, 1)}. In Trade Republic nach „${esc(s.name)}“ → Derivate suchen.</div>`
    : '';
  return `<article class="card ${statusOf(s)}" id="${esc(s.id)}">
    <div class="card-head" data-toggle="${esc(s.id)}">
      <div>
        <div class="title"><span class="dir ${dirCls}">${s.direction === 'long' ? 'LONG' : 'SHORT'}</span> ${esc(s.symbol)} <span class="name">${esc(s.name)}</span></div>
        <div class="meta">${esc(s.label)} · ${esc(s.timeframe)} · ${ago(s.createdAt)}</div>
      </div>
      <div class="score" title="Score">${s.score}</div>
    </div>
    <div class="badges">${badge(s)} ${outcomeBadge(s)} <span class="tag">${tag}</span> <span class="tag risk-${s.riskLevel === 'sehr hoch' ? 'xx' : s.riskLevel === 'hoch' ? 'x' : 'm'}">Risiko ${esc(s.riskLevel)}</span> ${trBadge(s)}</div>
    ${a.note ? `<div class="note">💬 <b>${esc(ADMIN)}:</b> ${esc(a.note)}</div>` : ''}
    <div class="grid">
      <div><span>Kurs</span><b>${money(s.price, s.currency)}</b>${s.priceEur && s.currency !== 'EUR' ? `<small>≈ ${money(s.priceEur, 'EUR')}</small>` : ''}</div>
      <div><span>Heute</span><b class="${s.changePct >= 0 ? 'up' : 'down'}">${pct(s.changePct)}</b></div>
      <div><span>Stop</span><b>${nf(s.stop)}</b></div>
      <div><span>Ziel 1 / 2</span><b>${nf(s.target1)} / ${nf(s.target2)}</b></div>
      <div><span>CRV</span><b>${nf(s.crv, 1)}</b></div>
      <div><span>Rel. Volumen</span><b>${s.relVol ? nf(s.relVol, 1) + '×' : '–'}</b></div>
    </div>
    ${simShort(s)}
    ${s.flags?.length ? `<ul class="flags">${s.flags.map((f) => `<li>⚠️ ${esc(f)}</li>`).join('')}</ul>` : ''}
    <div class="more" ${open ? '' : 'hidden'}>
      <h4>Warum?</h4>
      <ul>${(s.reasons || []).map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
      <div class="grid small">
        <div><span>Geld / Brief</span><b>${nf(s.bid)} / ${nf(s.ask)}</b></div>
        <div><span>Spread</span><b>${s.spreadPct != null ? nf(s.spreadPct, 2, false) + ' %' : '–'}</b></div>
        <div><span>RSI</span><b>${nf(s.rsi, 0)}</b></div>
        <div><span>Analysten-Ziel</span><b>${s.analystTarget ? `${nf(s.analystTarget)} (${pct(s.analystUpside, 0)}, ${s.analystCount})` : '–'}</b></div>
        <div><span>Zahlen</span><b>${s.nextEarnings ? new Date(s.nextEarnings).toLocaleDateString('de-DE') : '–'}</b></div>
        <div><span>Börse</span><b>${esc(s.exchange)}</b></div>
      </div>
      ${trLine(s)}
      ${lev}
      ${simDetails(s)}
      ${state.perf[s.id] ? `<p class="muted perf-note">Seit dem Signal: bestes Zwischenergebnis ${pct(state.perf[s.id].bestPct)}, schlechtestes ${pct(state.perf[s.id].worstPct)}. Haltedauer für die Auswertung: ${maxDaysFor(s.strategy)} Tage.</p>` : ''}
      ${s.news?.length ? `<h4>News</h4><ul class="news">${s.news.map((n) => `<li><a href="${esc(n.link)}" target="_blank" rel="noopener">${esc(n.title)}</a> <small>${esc(n.publisher || '')}${n.time ? ' · ' + ago(n.time) : ''}</small></li>`).join('')}</ul>` : ''}
    </div>
    <button class="btn calc" data-calc="${esc(s.id)}">🧮 Wie viel kaufen?</button>
    <button class="link" data-toggle="${esc(s.id)}">${open ? 'Weniger' : 'Details, Verläufe, News & Hebel'}</button>
    ${isAdmin() ? `<div class="admin-row">
      <button class="btn ok" data-act="approved" data-id="${esc(s.id)}">✅ Approve</button>
      <button class="btn no" data-act="rejected" data-id="${esc(s.id)}">❌ Nein</button>
      <button class="btn" data-act="note" data-id="${esc(s.id)}">💬</button>
      ${statusOf(s) !== 'pending' ? `<button class="btn" data-act="pending" data-id="${esc(s.id)}">↺</button>` : ''}
    </div>` : ''}
  </article>`;
}

function render() {
  const list = state.signals.filter(matches);
  const pending = state.signals.filter((s) => s.type !== 'overview' && statusOf(s) === 'pending').length;
  $('#sub').textContent = `${isAdmin() ? `Admin · ${pending} offen` : 'Leseansicht'}${DEMO ? ' · DEMO' : ''}`;
  const demoNote = DEMO ? `<div class="hint">🧪 Demo-Modus mit ausgedachten Zahlen. Echte Signale erscheinen, sobald <b>config.js</b> ausgefüllt ist.</div>` : '';
  if (state.filter === 'perf') {
    $('#feed').innerHTML = demoNote + perfView();
    return renderWatchlist();
  }
  const teaser = state.filter === 'all' || state.filter === 'approved' ? perfTeaser() : '';
  $('#feed').innerHTML = demoNote + teaser + (list.length
    ? list.map((s) => (s.type === 'overview' ? overviewCard(s) : signalCard(s))).join('')
    : `<p class="empty">Noch keine Signale. Der Scanner läuft werktags mehrmals täglich.</p>`);
  renderWatchlist();
}

function renderWatchlist() {
  $('#admin-off').hidden = isAdmin();
  $('#admin-on').hidden = !isAdmin();
  $('#watch-list').innerHTML = state.watchlist
    .map((w) => `<span class="chip">${esc(w)} <button type="button" data-unwatch="${esc(w)}" aria-label="entfernen">✕</button></span>`)
    .join('') || '<span class="muted">Leer – die Basis-Watchlist (NVDA, PLTR, …) läuft immer mit.</span>';
}

// ---------- Ereignisse ----------
function setFilter(f) {
  state.filter = f;
  document.querySelectorAll('#filters button').forEach((x) => x.classList.toggle('active', x.dataset.f === f));
  render();
}
$('#filters').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-f]');
  if (b) setFilter(b.dataset.f);
});

$('#feed').addEventListener('click', (e) => {
  if (e.target.closest('[data-goto="perf"]')) return setFilter('perf');
  const t = e.target.closest('[data-toggle]');
  if (t && !e.target.closest('a')) {
    const id = t.dataset.toggle;
    state.open.has(id) ? state.open.delete(id) : state.open.add(id);
    return render();
  }
  const c = e.target.closest('button[data-calc]');
  if (c) return openCalc(state.signals.find((s) => s.id === c.dataset.calc));
  const b = e.target.closest('button[data-act]');
  if (!b) return;
  const { act, id } = b.dataset;
  if (act === 'note') {
    const note = prompt('Notiz für die Leseansicht:', state.approvals[id]?.note || '');
    if (note !== null) setApproval(id, { note: note.trim() });
  } else {
    setApproval(id, { status: act });
  }
});

$('#refresh').addEventListener('click', () => load().then(() => toast('Aktualisiert')));
$('#open-settings').addEventListener('click', () => { updatePushState(); $('#settings').showModal(); });
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && load());

// Admin
$('#admin-login').addEventListener('click', async () => {
  const token = $('#admin-token').value.trim();
  if (!token) return;
  try {
    const r = await fetch(`https://api.github.com/repos/${CFG.repo}`, { headers: { Authorization: `Bearer ${token}` } });
    const j = await r.json();
    if (!r.ok || !j.permissions?.push) throw new Error('Token hat keine Schreibrechte auf das Repo');
    localStorage.setItem('gh_token', token);
    state.token = token;
    $('#admin-token').value = '';
    toast('Admin-Modus aktiv');
    load();
  } catch (e) {
    toast(e.message);
  }
});
$('#admin-logout').addEventListener('click', () => {
  localStorage.removeItem('gh_token');
  state.token = '';
  render();
});

async function saveWatchlist(list) {
  if (DEMO) { state.watchlist = list; return renderWatchlist(); }
  try {
    const fresh = await ghGet('watchlist.json');
    state.watchSha = await ghPut('watchlist.json', list, fresh.sha, 'Watchlist aktualisiert');
    state.watchlist = list;
    renderWatchlist();
    toast('Watchlist gespeichert');
  } catch (e) {
    toast(`Fehler: ${e.message}`);
  }
}
$('#watch-add-btn').addEventListener('click', () => {
  const t = $('#watch-add').value.trim().toUpperCase();
  if (!t || state.watchlist.includes(t)) return;
  $('#watch-add').value = '';
  saveWatchlist([...state.watchlist, t]);
});
$('#watch-list').addEventListener('click', (e) => {
  const b = e.target.closest('[data-unwatch]');
  if (b) saveWatchlist(state.watchlist.filter((w) => w !== b.dataset.unwatch));
});

// ---------- Positionsgrößen-Rechner ----------
const calc = { sig: null, fx: 1 };
const eur = (x) => money(x, 'EUR');

function openCalc(sig = null) {
  calc.sig = sig;
  // Umrechnungskurs in Euro aus dem Signal (Trade Republic zeigt Euro)
  calc.fx = !sig || sig.currency === 'EUR' ? 1 : sig.priceEur && sig.price ? sig.priceEur / sig.price : null;
  const fx = calc.fx || 1;
  $('#calc-entry').value = sig ? toInput(sig.price * fx) : '';
  $('#calc-stop').value = sig ? toInput(sig.stop * fx) : '';
  $('#calc-risk').value = localStorage.getItem('calc_risk') || '';
  $('#calc-account').value = localStorage.getItem('calc_account') || '';
  $('#calc-fees').checked = localStorage.getItem('calc_fees') !== '0';
  $('#calc-frac').checked = sig?.category === 'krypto';
  let intro = 'Rechnet aus, wie viele Stück du kaufen kannst, damit du beim Stop nicht mehr als deinen Wunschbetrag verlierst.';
  if (sig) {
    intro = `<b>${esc(sig.symbol)}</b> ${esc(sig.name)}: Einstieg und Stop aus dem Signal`;
    if (sig.currency !== 'EUR') intro += calc.fx ? `, von ${esc(sig.currency)} in Euro umgerechnet.` : `. Achtung: Kurse sind in ${esc(sig.currency)}, bitte selbst in Euro umrechnen.`;
    else intro += '.';
  }
  $('#calc-for').innerHTML = intro;
  renderCalc();
  $('#calc').showModal();
  if (!$('#calc-risk').value) $('#calc-risk').focus();
}

function renderCalc() {
  const entry = parseNum($('#calc-entry').value);
  const stop = parseNum($('#calc-stop').value);
  const risk = parseNum($('#calc-risk').value);
  const account = parseNum($('#calc-account').value);
  const fees = $('#calc-fees').checked ? 2 : 0;
  const fractional = $('#calc-frac').checked;
  $('#calc-onepct').textContent = account > 0 ? `1 % davon = ${eur(account / 100)}` : '';

  const r = positionSize({ entry, stop, risk, account, fees, fractional });
  const out = $('#calc-out');
  if (!r.ok) { out.innerHTML = `<div class="err">${esc(r.error)}</div>`; return; }

  const sig = calc.sig;
  const short = r.direction === 'short';
  const warns = [];
  if (sig && sig.direction !== r.direction) {
    warns.push(short ? 'Dein Stop liegt über dem Einstieg. Das passt nur zu einem Short, das Signal ist aber Long.'
      : 'Dein Stop liegt unter dem Einstieg. Das passt nur zu Long, das Signal ist aber Short.');
  }
  if (short) warns.push('Short geht bei Trade Republic nur über einen Knock-out Put. Die Stückzahl gilt für die Aktie selbst, beim Hebelprodukt sieht die Rechnung anders aus.');
  else if (sig?.leverage) warns.push('Die Rechnung gilt für die Aktie selbst, nicht für das Hebelprodukt (Knock-out).');

  if (r.shares === 0) {
    out.innerHTML = `<div class="big">0 Stück</div>
      <p class="why">Ein Stück verliert beim Stop ${eur(r.perShare)}${fees ? ` plus ${eur(fees)} Gebühren` : ''}. Für ein ganzes Stück müsstest du also mindestens <b>${eur(r.minRisk)}</b> riskieren.</p>
      <p class="warn">Tipp: weniger ist hier mehr. Entweder Bruchstücke erlauben, einen näheren Stop wählen oder den Trade auslassen.</p>
      ${warns.map((w) => `<p class="warn">⚠️ ${esc(w)}</p>`).join('')}`;
    return;
  }

  const fx = calc.fx || 1;
  const t1 = sig ? r.profitAt(sig.target1 * fx) : null;
  const t2 = sig ? r.profitAt(sig.target2 * fx) : null;
  const sharesTxt = nf(r.shares, fractional && r.shares % 1 ? 4 : 0, false);
  const raw = (risk - fees) / r.perShare;

  if (r.capped) warns.unshift(`Mit deinem Risiko wäre die Position größer als dein Depot. Darum auf ${sharesTxt} Stück begrenzt, dein echtes Risiko ist damit nur ${eur(r.loss)}.`);
  else if (r.accountPct > 25) warns.unshift(`Das wären ${nf(r.accountPct, 0)} % deines Depots in einem einzigen Wert. Das ist viel auf einmal.`);
  if (account > 0 && risk > account * 0.02) warns.push(`Du riskierst ${nf(risk / account * 100, 1)} % deines Depots. Üblich ist etwa 1 % (${eur(account / 100)}).`);
  if (r.distPct < 1) warns.push('Der Stop ist sehr eng (unter 1 %). Normale Kursschwankungen können ihn schnell auslösen.');

  out.innerHTML = `<div class="big">${sharesTxt} Stück <small>${short ? 'short' : 'kaufen'}</small></div>
    <div class="grid">
      <div><span>Einsatz</span><b>≈ ${eur(r.position)}</b></div>
      <div><span>Verlust, wenn der Stop greift</span><b class="down">≈ −${eur(r.loss)}</b></div>
      ${t1 != null ? `<div><span>Gewinn bei Ziel 1</span><b class="up">≈ +${eur(t1)}</b></div>` : ''}
      ${t2 != null ? `<div><span>Gewinn bei Ziel 2</span><b class="up">≈ +${eur(t2)}</b></div>` : ''}
      <div><span>Abstand zum Stop</span><b>${nf(r.distPct, 1)} %</b></div>
      ${r.accountPct != null ? `<div><span>Anteil am Depot</span><b>${nf(r.accountPct, 0)} %</b></div>` : ''}
    </div>
    <p class="why">So gerechnet: ${fees ? `(${eur(risk)} Risiko − ${eur(fees)} Gebühren)` : `${eur(risk)} Risiko`} ÷ ${eur(r.perShare)} Verlust pro Stück = ${nf(raw, 1)}${fractional ? '' : ` → ${sharesTxt} ganze Stück`}.</p>
    ${warns.map((w) => `<p class="warn">⚠️ ${esc(w)}</p>`).join('')}`;
}

$('#open-calc').addEventListener('click', () => openCalc());
$('#calc-form').addEventListener('input', renderCalc);
$('#calc-form').addEventListener('change', () => {
  localStorage.setItem('calc_risk', $('#calc-risk').value.trim());
  localStorage.setItem('calc_account', $('#calc-account').value.trim());
  localStorage.setItem('calc_fees', $('#calc-fees').checked ? '1' : '0');
});
// Enter im Eingabefeld soll den Rechner nicht schließen, sondern nur die Tastatur einklappen
$('#calc-form').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); e.target.blur(); }
});

// ---------- Push ----------
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
if (isIOS && !standalone) $('#install-hint').hidden = false;

function urlB64ToUint8(base64) {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function updatePushState() {
  $('#push-name').value = localStorage.getItem('push_name') || (isAdmin() ? ADMIN : '');
  $('#push-mode').value = localStorage.getItem('push_mode') || 'all';
  let msg;
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    msg = isIOS && !standalone ? 'Erst zum Home-Bildschirm hinzufügen und über das Icon öffnen.' : 'Dieser Browser unterstützt kein Web-Push.';
  } else {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    msg = sub ? 'Push ist auf diesem Gerät aktiv.' : 'Push ist noch nicht aktiv.';
    if (sub) showPushCode(sub);
  }
  $('#push-state').textContent = msg;
}

function showPushCode(sub) {
  const code = {
    name: $('#push-name').value.trim() || 'Gerät',
    role: isAdmin() ? 'admin' : 'reader',
    mode: $('#push-mode').value,
    subscription: sub.toJSON(),
  };
  $('#push-code').value = JSON.stringify(code);
  $('#push-code-wrap').hidden = false;
}

$('#push-enable').addEventListener('click', async () => {
  try {
    if (DEMO && !CFG.vapidPublicKey?.length) throw new Error('Erst config.js ausfüllen');
    if (!CFG.vapidPublicKey || CFG.vapidPublicKey.startsWith('HIER_')) throw new Error('VAPID-Schlüssel fehlt in config.js');
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') throw new Error('Benachrichtigungen wurden nicht erlaubt');
    const reg = await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) ||
      (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8(CFG.vapidPublicKey) }));
    localStorage.setItem('push_name', $('#push-name').value.trim());
    localStorage.setItem('push_mode', $('#push-mode').value);
    showPushCode(sub);
    $('#push-state').textContent = 'Push ist auf diesem Gerät aktiv.';
    toast('Push aktiviert – Code an den Admin schicken');
  } catch (e) {
    toast(e.message);
  }
});
['#push-name', '#push-mode'].forEach((s) => $(s).addEventListener('change', async () => {
  const reg = await navigator.serviceWorker?.ready;
  const sub = await reg?.pushManager.getSubscription();
  if (sub) showPushCode(sub);
}));
$('#push-copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('#push-code').value); toast('Kopiert'); }
  catch { $('#push-code').select(); toast('Markiert – jetzt kopieren'); }
});

// ---------- Start ----------
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
load().then(() => {
  const id = decodeURIComponent(location.hash.slice(1));
  const el = id && document.getElementById(id);
  if (el) { state.open.add(id); render(); document.getElementById(id).scrollIntoView({ block: 'start' }); document.getElementById(id).classList.add('flash'); }
});
window.addEventListener('hashchange', () => load());
