// Anzeige für „Mögliche Verläufe“ (Simulation + Rückblick) und den Trade-Republic-Check.
// Gemeinsam für Feed (app.js) und Terminal (terminal.js). Die Rechnung macht der Scanner (scanner/simulate.js).
import { esc, nf } from './shared.js';

const TR_ICON = { ja: '✅', unklar: '❔', nein: '⛔' };

export function trBadge(s) {
  const t = s.tradeRepublic;
  if (!t) return '';
  const word = { ja: 'bei TR handelbar', unklar: 'TR unklar', nein: 'nicht bei TR' }[t.status] || 'TR ?';
  return `<span class="tag tr tr-${esc(t.status)}" title="${esc(t.text)}">${TR_ICON[t.status] || ''} ${word}</span>`;
}

export function trLine(s) {
  const t = s.tradeRepublic;
  return t ? `<p class="tr-line">${TR_ICON[t.status] || ''} <b>Trade Republic:</b> ${esc(t.text)}</p>` : '';
}

// Ein Satz für die Karte
export function simShort(s) {
  const mc = s.sim?.mc;
  if (!mc) return '';
  return `<div class="sim-short">🎲 In ${nf(mc.paths, 0)} simulierten Verläufen: <b class="up">${mc.pZiel1} % Ziel 1</b> · <b class="down">${mc.pStop} % Stop</b> · ${mc.pOffen} % weder noch (in ${mc.horizon} Handelstagen)</div>`;
}

// Ausführlicher Block mit Balken, Korridor-Grafik und Rückblick
export function simDetails(s) {
  const { mc, hist } = s.sim || {};
  if (!mc && !hist) return '';
  const bar = mc ? `<div class="sim-bar" role="img" aria-label="Ziel ${mc.pZiel1} %, Stop ${mc.pStop} %, offen ${mc.pOffen} %">
      <span class="z" style="width:${mc.pZiel1}%"></span><span class="o" style="width:${mc.pOffen}%"></span><span class="s" style="width:${mc.pStop}%"></span>
    </div>` : '';
  const mcText = mc ? `<p>Der Scanner hat ${nf(mc.paths, 0)} mögliche Kursverläufe für die nächsten <b>${mc.horizon} Handelstage</b> durchgespielt.
      Dafür hat er echte Tagesbewegungen dieses Werts aus dem letzten Jahr (${mc.basisDays} Tage) zufällig neu zusammengewürfelt.</p>
    <ul>
      <li><b class="up">${mc.pZiel1} %</b> erreichen zuerst <b>Ziel 1</b>${mc.medianDaysZiel1 ? ` (typisch nach ${mc.medianDaysZiel1} Handelstag${mc.medianDaysZiel1 === 1 ? '' : 'en'})` : ''}, ${mc.pZiel2} % sogar Ziel 2</li>
      <li><b class="down">${mc.pStop} %</b> laufen zuerst in den <b>Stop</b></li>
      <li>${mc.pOffen} % erreichen keins von beiden</li>
    </ul>
    ${coneSvg(s)}
    <p class="muted">Der Korridor zeigt, wo der Kurs in 8 von 10 Verläufen lag (dunkler: 5 von 10). Grün = Ziel 1, Rot = Stop.</p>` : '';
  const histText = hist && hist.n
    ? `<p><b>Rückblick:</b> Dasselbe Setup gab es bei ${esc(s.symbol)} seit ${new Date(hist.since).toLocaleDateString('de-DE', { month: '2-digit', year: 'numeric' })} <b>${hist.n}×</b>:
        ${hist.ziel}× Ziel, ${hist.stop}× Stop, ${hist.abgelaufen}× nichts passiert.${hist.hitRate != null ? ` Trefferquote <b>${hist.hitRate} %</b>` : ''}${hist.avgPct != null ? `, Ø ${hist.avgPct >= 0 ? '+' : ''}${nf(hist.avgPct, 1)} % je Trade` : ''}.
        ${hist.n < 5 ? '<span class="muted">(wenige Fälle – nur ein grober Hinweis)</span>' : ''}</p>`
    : hist ? `<p><b>Rückblick:</b> Dieses Setup gab es bei ${esc(s.symbol)} in den letzten 2 Jahren nicht – keine Vergleichswerte.</p>` : '';
  return `<div class="sim">
    <h4>🎲 Mögliche Verläufe</h4>
    ${bar}${mcText}${histText}
    <p class="muted">Statistik aus der Vergangenheit, keine Vorhersage. Ohne Gebühren und Spread.</p>
  </div>`;
}

// Kleine Grafik: Kurs-Korridor (10–90 % und 25–75 %), Median, Stop und Ziel
export function coneSvg(s, w = 320, h = 120) {
  const mc = s.sim?.mc;
  if (!mc?.cone?.length) return '';
  const pts = [[s.price, s.price, s.price, s.price, s.price], ...mc.cone];
  const vals = pts.flat().concat([s.stop, s.target1].filter(Boolean));
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const pad = 6;
  const x = (i) => pad + (i / (pts.length - 1)) * (w - 2 * pad);
  const y = (v) => pad + (1 - (v - lo) / (hi - lo || 1)) * (h - 2 * pad);
  const band = (a, b) => {
    const top = pts.map((p, i) => `${x(i).toFixed(1)},${y(p[b]).toFixed(1)}`);
    const bot = pts.map((p, i) => `${x(i).toFixed(1)},${y(p[a]).toFixed(1)}`).reverse();
    return [...top, ...bot].join(' ');
  };
  const median = pts.map((p, i) => `${x(i).toFixed(1)},${y(p[2]).toFixed(1)}`).join(' ');
  const hline = (v, cls, label) => (v ? `<line class="${cls}" x1="${pad}" x2="${w - pad}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text class="${cls}" x="${w - pad}" y="${(y(v) - 3).toFixed(1)}" text-anchor="end">${label} ${nf(v)}</text>` : '');
  return `<svg class="cone" viewBox="0 0 ${w} ${h}" width="100%" preserveAspectRatio="none" role="img" aria-label="Simulierter Kurs-Korridor">
    <polygon class="b90" points="${band(0, 4)}"/>
    <polygon class="b50" points="${band(1, 3)}"/>
    <polyline class="med" points="${median}"/>
    ${hline(s.target1, 'tgt', 'Ziel 1')}${hline(s.stop, 'stp', 'Stop')}
  </svg>`;
}
