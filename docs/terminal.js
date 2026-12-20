// Signals Terminal – Bloomberg-artige Übersicht für den Mac (funktioniert auch am Handy)
import { CFG, DEMO, ADMIN, esc, nf, money, pct, ago, ghGet, ghPut, loadFile, loadStatic, token, chartPath } from './shared.js';
import { summarize, STATUS_TEXT } from './perf.js';
import { trLine, simShort, simDetails } from './sim.js';

const $ = (s) => document.querySelector(s);
const LC = window.LightweightCharts;
const state = { signals: [], approvals: {}, perf: {}, market: null, selected: null, range: 66, candles: [] };

// ---------- Indikatoren (wie im Scanner) ----------
const smaSeries = (closes, n) => closes.map((_, i) => (i < n - 1 ? null : closes.slice(i - n + 1, i + 1).reduce((a, b) => a + b, 0) / n));
function rsi(closes, n = 14) {
  if (closes.length < n + 1) return null;
  let g = 0, l = 0;
  for (let i = 1; i <= n; i++) { const d = closes[i] - closes[i - 1]; d >= 0 ? (g += d) : (l -= d); }
  g /= n; l /= n;
  for (let i = n + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    g = (g * (n - 1) + Math.max(d, 0)) / n;
    l = (l * (n - 1) + Math.max(-d, 0)) / n;
  }
  return l === 0 ? 100 : 100 - 100 / (1 + g / l);
}

// ---------- Klartext ----------
const trendText = (t) => ({ aufwärts: 'Aufwärtstrend', abwärts: 'Abwärtstrend', seitwärts: 'Seitwärts', unklar: 'unklar' }[t] || t);
const trendShort = (t) => ({ aufwärts: '▲ auf', abwärts: '▼ ab', seitwärts: '◆ seitw.', unklar: '–' }[t] || t);
const trendCls = (t) => (t === 'aufwärts' ? 'up' : t === 'abwärts' ? 'down' : 'flat');
function rsiText(r) {
  if (r == null) return ['–', 'zu wenig Daten'];
  if (r < 30) return ['überverkauft', 'stark gefallen – oft folgt eine Erholung'];
  if (r > 70) return ['überhitzt', 'stark gestiegen – Rücksetzer möglich'];
  if (r < 45) return ['abgekühlt', 'eher schwach, aber nicht extrem'];
  if (r > 60) return ['kräftig', 'gute Dynamik, noch nicht überhitzt'];
  return ['neutral', 'weder heiß noch kalt'];
}
function volText(v) {
  if (v == null) return ['–', 'keine Volumendaten'];
  if (v >= 3) return ['sehr hoch', 'ungewöhnlich viel Handel – meist News'];
  if (v >= 1.5) return ['erhöht', 'mehr Interesse als sonst'];
  if (v >= 0.8) return ['normal', 'durchschnittlicher Handel'];
  return ['ruhig', 'wenig Handel heute'];
}
const statusOf = (id) => state.approvals[id]?.status || 'pending';
const statusHtml = (id) => ({
  approved: `<span class="st ok">✅ Approved by ${esc(ADMIN)}</span>`,
  rejected: `<span class="st no">❌ Nicht approved</span>`,
  pending: `<span class="st wait">⏳ offen</span>`,
}[statusOf(id)]);
// Ergebnis der Nachprüfung (Ziel oder Stop erreicht?)
const outcomeHtml = (id) => {
  const r = state.perf[id];
  if (!r) return '';
  const cls = r.status === 'stop' ? 'down' : r.status.startsWith('ziel') ? 'up' : 'muted';
  return `<div class="lbl ${cls}">${STATUS_TEXT[r.status] || ''}${r.resultPct != null ? ` ${pct(r.resultPct)}` : ''}</div>`;
};
const latestSignal = (sym) => state.signals.find((s) => s.symbol === sym && s.type !== 'overview');
const chartFile = (sym) => sym.replace(/[^A-Za-z0-9.-]/g, '_') + '.json';

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 2400);
}

// ---------- Daten ----------
async function load() {
  if (DEMO) {
    const d = await (await fetch('data/demo.json')).json();
    state.signals = d.signals; state.approvals = d.approvals; state.perf = d.performance?.results || {};
    state.market = await (await fetch('data/demo-market.json')).json();
  } else {
    const [s, a, m, p] = await Promise.all([loadFile('signals.json', []), loadFile('approvals.json', {}), loadFile('market.json', null), loadFile('performance.json', { results: {} })]);
    state.signals = s.data; state.approvals = a.data; state.market = m.data; state.perf = p.data?.results || {};
  }
  renderTape(); renderWatch(); renderSignals();
  if (!state.selected) {
    const first = state.signals.find((s) => s.symbol && statusOf(s.id) === 'approved') || state.signals.find((s) => s.symbol) || state.market?.watch?.[0];
    if (first) select(first.symbol);
  } else {
    select(state.selected, true);
  }
}

async function loadCandles(sym) {
  const file = DEMO ? null : await chartPath(sym);
  const d = DEMO ? await fetch(`data/demo-charts/${chartFile(sym)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null) : await loadStatic(file, null);
  return (d?.candles || []).map(([time, open, high, low, close, volume]) => ({ time, open, high, low, close, volume }));
}

// ---------- Kopfzeile ----------
function renderTape() {
  const m = state.market;
  $('#tape').innerHTML = (m?.overview || [])
    .map((r) => `<div><span>${esc(r.name)}</span><b class="${r.changePct >= 0 ? 'up' : 'down'}">${pct(r.changePct)}</b></div>`)
    .join('') || '<div><span>Noch keine Marktdaten – der Scanner läuft werktags.</span></div>';
  const pend = state.signals.filter((s) => s.type !== 'overview' && statusOf(s.id) === 'pending').length;
  $('#status').innerHTML = [
    m?.updatedAt ? `Stand: <b>${ago(m.updatedAt)}</b>` : 'Noch kein Scan gelaufen',
    m?.mood ? `Marktstimmung: <b>${esc(m.mood)}</b>` : '',
    m?.eurusd ? `EUR/USD ${nf(m.eurusd, 4, false)}` : '',
    token() ? `Admin · <b>${pend} offen</b>` : 'Leseansicht',
    'Kurse von Yahoo Finance, teils verzögert',
    DEMO ? '<b>DEMO mit ausgedachten Zahlen</b>' : '',
  ].filter(Boolean).join(' · ');
}

function tickClock() {
  const f = (tz) => new Date().toLocaleTimeString('de-DE', { timeZone: tz, hour: '2-digit', minute: '2-digit' });
  const ny = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }));
  const mins = ny.getHours() * 60 + ny.getMinutes();
  const open = ny.getDay() > 0 && ny.getDay() < 6 && mins >= 570 && mins < 960;
  $('#clock').innerHTML = `BER ${f('Europe/Berlin')} · NY ${f('America/New_York')} · US-Börse <span class="${open ? 'up' : 'muted'}">${open ? 'offen' : 'zu'}</span>`;
}

// ---------- Watchlist ----------
function renderWatch() {
  const rows = state.market?.watch || [];
  const withSignal = new Set(state.signals.filter((s) => s.symbol && Date.now() - new Date(s.createdAt) < 3 * 864e5).map((s) => s.symbol));
  $('#watch').innerHTML = rows.map((r) => `
    <tr data-sym="${esc(r.symbol)}" class="${r.symbol === state.selected ? 'sel' : ''}">
      <td><span class="t">${esc(r.symbol)}</span>${withSignal.has(r.symbol) ? '<span class="dot" title="Aktuelles Signal"></span>' : ''}<span class="n">${esc(r.name)}</span></td>
      <td class="r">${nf(r.price)}</td>
      <td class="r ${r.changePct >= 0 ? 'up' : 'down'}">${pct(r.changePct)}</td>
      <td><span class="pill ${trendCls(r.trend)}" title="${trendText(r.trend)}">${trendShort(r.trend)}</span></td>
      <td class="r ${r.rsi < 30 ? 'up' : r.rsi > 70 ? 'down' : ''}">${nf(r.rsi, 0)}</td>
    </tr>`).join('') || `<tr><td colspan="5" class="muted">Noch leer – kommt mit dem ersten Scan.</td></tr>`;
}

// ---------- Signale ----------
function renderSignals() {
  const list = state.signals.filter((s) => s.type !== 'overview').slice(0, 40);
  const sum = summarize(Object.values(state.perf));
  $('#sigcount').textContent = `${list.length} in den letzten Tagen${sum.hitRate != null ? ` · Trefferquote ${nf(sum.hitRate, 0)} % (${sum.hits}/${sum.decided})` : ''}`;
  $('#sigs').innerHTML = list.map((s) => `
    <div class="sig ${s.symbol === state.selected ? 'sel' : ''}" data-sym="${esc(s.symbol)}">
      <div class="row1"><span class="dir ${s.direction}">${s.direction === 'long' ? 'LONG' : 'SHORT'}</span><span class="t">${esc(s.symbol)}</span>${statusHtml(s.id)}</div>
      <div class="lbl">${esc(s.label)} · ${ago(s.createdAt)}</div>
      ${outcomeHtml(s.id)}
      <div class="lv"><span>Stop ${nf(s.stop)}</span><span>Ziel ${nf(s.target1)}</span><span>CRV ${nf(s.crv, 1)}</span></div>
      ${token() ? `<div class="adm"><button data-act="approved" data-id="${esc(s.id)}">✅ Approve</button><button data-act="rejected" data-id="${esc(s.id)}">❌ Nein</button></div>` : ''}
    </div>`).join('') || '<div class="muted">Noch keine Signale.</div>';
}

async function setApproval(id, status) {
  if (DEMO) { state.approvals[id] = { ...(state.approvals[id] || {}), status }; renderSignals(); select(state.selected, true); return toast('Demo – nicht gespeichert'); }
  for (let i = 0; i < 3; i++) {
    try {
      const fresh = await ghGet('approvals.json');
      const a = fresh.data || {};
      a[id] = { ...(a[id] || {}), status, at: new Date().toISOString() };
      await ghPut('approvals.json', a, fresh.sha, 'Freigabe aktualisiert');
      state.approvals = a; renderSignals(); renderTape(); select(state.selected, true);
      return toast(status === 'approved' ? 'Freigegeben – Push geht raus' : 'Gespeichert');
    } catch (e) {
      if (e.status !== 409 && e.status !== 422) return toast(`Fehler: ${e.message}`);
    }
  }
}

// ---------- Chart ----------
// Farben kommen aus terminal.css (CSS-Variablen), damit Hell/Dunkel und Design nur dort gepflegt werden.
const C = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const chart = LC.createChart($('#chart'), {
  autoSize: true,
  layout: { background: { color: C('--panel') }, textColor: C('--soft'), fontFamily: C('--mono') },
  grid: { vertLines: { color: C('--grid') }, horzLines: { color: C('--grid') } },
  rightPriceScale: { borderColor: C('--rule-solid') },
  timeScale: { borderColor: C('--rule-solid') },
  crosshair: { mode: LC.CrosshairMode.Normal },
  localization: { locale: 'de-DE' },
});
const candleS = chart.addCandlestickSeries({ upColor: C('--green'), downColor: C('--red'), borderVisible: false, wickUpColor: C('--green'), wickDownColor: C('--red') });
const volS = chart.addHistogramSeries({ priceScaleId: 'vol', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false });
chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
const lineOpts = (color) => ({ color, lineWidth: 1.5, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false });
const sma20S = chart.addLineSeries(lineOpts(C('--sma20')));
const sma50S = chart.addLineSeries(lineOpts(C('--sma50')));
const sma200S = chart.addLineSeries(lineOpts(C('--sma200')));
let priceLines = [];
// Simulierter Korridor (Monte Carlo) als gestrichelte Linien in die Zukunft
const coneOpts = (color, style) => ({ color, lineWidth: 1, lineStyle: style, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false });
const coneS = [coneOpts(C('--accent'), 2), coneOpts(C('--accent'), 0), coneOpts(C('--accent'), 2)].map((o) => chart.addLineSeries(o));
function nextTradingDays(lastTime, n) {
  const out = [];
  let t = lastTime;
  while (out.length < n) {
    t += 86400;
    const d = new Date(t * 1000).getUTCDay();
    if (d !== 0 && d !== 6) out.push(t);
  }
  return out;
}

function applyRange() {
  const n = state.candles.length;
  if (!n) return;
  chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, n - state.range), to: n + 2 + (state.coneLen || 0) });
}

async function select(sym, keepView = false) {
  state.selected = sym;
  document.querySelectorAll('#watch tr').forEach((tr) => tr.classList.toggle('sel', tr.dataset.sym === sym));
  document.querySelectorAll('.sig').forEach((el) => el.classList.toggle('sel', el.dataset.sym === sym));

  const row = state.market?.watch?.find((r) => r.symbol === sym);
  const sig = latestSignal(sym);
  $('#sym').textContent = sym;
  $('#symname').textContent = row?.name || sig?.name || '';

  const candles = keepView && state.candles.sym === sym ? state.candles : await loadCandles(sym);
  candles.sym = sym;
  state.candles = candles;
  const closes = candles.map((c) => c.close);
  const line = (vals) => vals.map((v, i) => (v == null ? null : { time: candles[i].time, value: v })).filter(Boolean);

  candleS.setData(candles);
  volS.setData(candles.map((c) => ({ time: c.time, value: c.volume, color: c.close >= c.open ? C('--vol-up') : C('--vol-down') })));
  sma20S.setData(line(smaSeries(closes, 20)));
  sma50S.setData(line(smaSeries(closes, 50)));
  sma200S.setData(line(smaSeries(closes, 200)));

  priceLines.forEach((p) => candleS.removePriceLine(p));
  priceLines = [];
  if (sig && Date.now() - new Date(sig.createdAt) < 14 * 864e5) {
    const add = (price, color, title, style = 0) => price && priceLines.push(candleS.createPriceLine({ price, color, title, lineWidth: 1, lineStyle: style, axisLabelVisible: true }));
    add(sig.price, C('--text'), 'Einstieg', 2);
    add(sig.stop, C('--red'), 'Stop');
    add(sig.target1, C('--green'), 'Ziel 1');
    add(sig.target2, C('--green'), 'Ziel 2', 2);
    if (sig.leverage) add(sig.leverage.ko, C('--soft'), 'KO', 1);
  }
  const cone = sig && Date.now() - new Date(sig.createdAt) < 14 * 864e5 ? sig.sim?.mc?.cone : null;
  if (cone && candles.length) {
    const last = candles.at(-1);
    const times = nextTradingDays(last.time, cone.length);
    [0, 2, 4].forEach((k, j) => coneS[j].setData([{ time: last.time, value: last.close }, ...cone.map((p, i) => ({ time: times[i], value: p[k] }))]));
    state.coneLen = cone.length;
  } else { coneS.forEach((x) => x.setData([])); state.coneLen = 0; }
  if (!keepView) applyRange();

  // Kurs + Veränderung
  const price = row?.price ?? closes.at(-1) ?? sig?.price;
  const chg = row?.changePct ?? (closes.length > 1 ? (closes.at(-1) / closes.at(-2) - 1) * 100 : null);
  const cur = row?.currency || sig?.currency || 'USD';
  const eur = row?.priceEur ?? sig?.priceEur;
  $('#px').textContent = money(price, cur);
  $('#pxchg').innerHTML = `<span class="${chg >= 0 ? 'up' : 'down'}">${pct(chg)}</span>${eur && cur !== 'EUR' ? ` <span class="muted">≈ ${money(eur, 'EUR')}</span>` : ''}`;

  renderGlance(sym, candles, row, sig, price);
  renderNews(sym, sig);
}

function renderGlance(sym, candles, row, sig, price) {
  const closes = candles.map((c) => c.close);
  const s200 = smaSeries(closes, 200).at(-1);
  const s50 = smaSeries(closes, 50).at(-1);
  const trend = row?.trend || (!s200 || !s50 ? 'unklar' : price > s200 && s50 > s200 ? 'aufwärts' : price < s200 && s50 < s200 ? 'abwärts' : 'seitwärts');
  const r = row?.rsi ?? rsi(closes);
  const vols = candles.map((c) => c.volume);
  const avg = vols.slice(-21, -1).reduce((a, b) => a + b, 0) / 20;
  const rv = row?.relVol ?? (avg ? vols.at(-1) / avg : null);
  const hi = Math.max(...candles.slice(-21, -1).map((c) => c.high));
  const lo = Math.min(...candles.slice(-21, -1).map((c) => c.low));
  const [rT, rE] = rsiText(r);
  const [vT, vE] = volText(rv);
  const trendE = { aufwärts: 'Kurs über der 200-Tage-Linie – Käufer haben die Oberhand', abwärts: 'Kurs unter der 200-Tage-Linie – Verkäufer dominieren', seitwärts: 'kein klarer Trend', unklar: 'zu wenig Historie' }[trend];

  const boxes = [];
  if (sig) {
    const a = state.approvals[sig.id] || {};
    boxes.push(`<div class="box signal">
      <div class="k">Aktuelles Signal · ${ago(sig.createdAt)}</div>
      <div class="v"><span class="dir ${sig.direction}">${sig.direction === 'long' ? 'LONG' : 'SHORT'}</span> ${esc(sig.label)} ${statusHtml(sig.id)}</div>
      <div class="e">Einstieg um ${nf(sig.price)} · Stop ${nf(sig.stop)} · Ziel ${nf(sig.target1)} / ${nf(sig.target2)} · CRV ${nf(sig.crv, 1)} · Risiko ${esc(sig.riskLevel)}</div>
      <div class="e">${(sig.reasons || []).map(esc).join(' · ')}</div>
      ${sig.leverage ? `<div class="e">Hebel-Idee: ${esc(sig.leverage.type)}, KO ≈ ${nf(sig.leverage.ko)} (${nf(Math.abs(sig.price - sig.leverage.ko) / sig.price * 100, 1)} % entfernt) → Hebel ≈ ${nf(sig.leverage.leverage, 1)}</div>` : ''}
      <div class="e">${trLine(sig)}</div>
      <div class="e">${simShort(sig)}</div>
      ${sig.sim ? `<details class="e"><summary>🎲 Mögliche Verläufe ansehen</summary>${simDetails(sig)}</details>` : ''}
      ${sig.flags?.length ? `<div class="e warn">⚠️ ${sig.flags.map(esc).join(' · ')}</div>` : ''}
      ${a.note ? `<div class="e">💬 ${esc(ADMIN)}: ${esc(a.note)}</div>` : ''}
    </div>`);
  }
  boxes.push(
    `<div class="box"><div class="k">Trend</div><div class="v ${trendCls(trend)}">${trendText(trend)}</div><div class="e">${trendE}</div></div>`,
    `<div class="box"><div class="k">RSI (Hitze)</div><div class="v">${nf(r, 0)} · ${rT}</div><div class="e">${rE}</div></div>`,
    `<div class="box"><div class="k">Volumen heute</div><div class="v">${rv ? nf(rv, 1) + '×' : '–'} · ${vT}</div><div class="e">${vE}</div></div>`,
    `<div class="box"><div class="k">20-Tage-Spanne</div><div class="v">${nf(lo)} – ${nf(hi)}</div><div class="e">${isFinite(hi) && price ? (price > hi ? 'Kurs über dem Hoch – Ausbruch' : price < lo ? 'Kurs unter dem Tief – Schwäche' : `${nf((hi / price - 1) * 100, 1)} % bis zum Hoch`) : ''}</div></div>`,
  );
  $('#glance').innerHTML = boxes.join('');
}

function renderNews(sym, sig) {
  $('#newsfor').textContent = sym;
  const list = sig?.news || [];
  $('#news').innerHTML = list.map((n) => `<a href="${esc(n.link)}" target="_blank" rel="noopener">${esc(n.title)}<small>${esc(n.publisher || '')}${n.time ? ' · ' + ago(n.time) : ''}</small></a>`).join('')
    + `<a href="https://finance.yahoo.com/quote/${encodeURIComponent(sym)}/news" target="_blank" rel="noopener">Alle News zu ${esc(sym)} bei Yahoo Finance →<small>öffnet neuen Tab</small></a>`;
}

// ---------- Ereignisse ----------
$('#watch').addEventListener('click', (e) => { const tr = e.target.closest('tr[data-sym]'); if (tr) select(tr.dataset.sym); });
$('#sigs').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-act]');
  if (b) return setApproval(b.dataset.id, b.dataset.act);
  const el = e.target.closest('.sig[data-sym]');
  if (el) select(el.dataset.sym);
});
$('#ranges').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-r]');
  if (!b) return;
  state.range = Number(b.dataset.r);
  document.querySelectorAll('#ranges button').forEach((x) => x.classList.toggle('active', x === b));
  applyRange();
});
$('#help-btn').addEventListener('click', () => { $('#help').hidden = !$('#help').hidden; });
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && load());
setInterval(load, 5 * 60 * 1000);
setInterval(tickClock, 20 * 1000);
tickClock();
if (localStorage.getItem('terminal_help_seen') !== '1') { $('#help').hidden = false; localStorage.setItem('terminal_help_seen', '1'); }
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
load();
