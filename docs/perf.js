// Performance-Tracking: Hat ein Signal sein Ziel oder seinen Stop erreicht?
// Reines ES-Modul ohne Browser- oder Node-Abhängigkeiten: wird vom Scanner (Auswertung)
// und von der App (Trefferquote) gemeinsam benutzt.
//
// Regeln (bewusst vorsichtig gerechnet):
//  - Einstieg = Kurs zum Zeitpunkt des Signals. Gezählt werden nur Kerzen, die NACH dem Signal beginnen.
//  - Erreicht eine Kerze Stop und Ziel gleichzeitig, zählt der Stop (man weiß nicht, was zuerst kam).
//  - Öffnet der Kurs mit einer Lücke hinter dem Stop, zählt der schlechtere Eröffnungskurs.
//  - Nach Ziel 1 wird der Stop gedanklich auf den Einstieg gezogen. Danach wird noch geschaut, ob Ziel 2 kommt.
//  - Passiert innerhalb der Haltedauer nichts, ist das Signal „abgelaufen“ (zählt nicht in die Trefferquote).
//  - Ohne Gebühren, Spread und Steuern.

// Maximale Haltedauer in Kalendertagen je Strategie
export const MAX_DAYS = {
  'trend-pullback': 14,
  breakout: 14,
  'oversold-bounce': 7,
  'downtrend-rejection': 14,
  breakdown: 14,
  runner: 3,
};
export const maxDaysFor = (strategy) => MAX_DAYS[strategy] ?? 14;

// Status mit feststehendem Ergebnis. „ziel1“ kann noch laufen (done: false), bis Ziel 2 oder Einstand kommt.
export const FINAL = new Set(['ziel1', 'ziel2', 'stop', 'abgelaufen']);
export const STATUS_TEXT = {
  offen: '⏳ Läuft noch',
  ziel1: '🎯 Ziel 1 erreicht',
  ziel2: '🎯🎯 Ziel 2 erreicht',
  stop: '🛑 Stop ausgelöst',
  abgelaufen: '⌛ Abgelaufen',
};

const move = (dir, entry, px) => (dir === 'short' ? (entry - px) / entry : (px - entry) / entry) * 100;
const round = (x, d = 2) => (x == null || !isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);

/**
 * Wertet ein Signal gegen Kerzen aus.
 * @param signal  { id, direction, price, stop, target1, target2, strategy, createdAt }
 * @param candles [{ date, open, high, low, close }] aufsteigend sortiert (Stunden- oder Tageskerzen)
 * @param now     Zeitpunkt der Prüfung (für den Ablauf)
 */
export function evaluateSignal(signal, candles, now = new Date()) {
  const { direction: dir = 'long', price: entry, stop, target1, target2 } = signal;
  const created = new Date(signal.createdAt).getTime();
  const expires = created + maxDaysFor(signal.strategy) * 864e5;
  const base = { status: 'offen', done: false, hitAt: null, t1At: null, exitPrice: null, resultPct: null, bestPct: null, worstPct: null, lastPrice: null };
  if (!entry || !stop || !target1) return { ...base, status: 'abgelaufen', done: true, error: 'Signal ohne Stop oder Ziel' };

  const long = dir !== 'short';
  const below = (a, b) => (long ? a <= b : a >= b); // „Kurs ist auf der Verlustseite von b“
  const above = (a, b) => (long ? a >= b : a <= b); // „Kurs ist auf der Gewinnseite von b“
  const adverse = (c) => (long ? c.low : c.high);
  const favorable = (c) => (long ? c.high : c.low);

  let best = 0, worst = 0, last = null, t1At = null;
  const finish = (status, exitPrice, at, done = true) => ({
    ...base, status, done, t1At, hitAt: at, exitPrice: round(exitPrice, 4),
    resultPct: round(move(dir, entry, exitPrice)), bestPct: round(best), worstPct: round(worst), lastPrice: round(last, 4),
  });

  for (const c of candles) {
    const t = new Date(c.date).getTime();
    if (!(t >= created)) continue;
    if (t >= expires) break;
    if (c.high == null || c.low == null) continue;
    const at = new Date(t).toISOString();
    const open = c.open ?? c.close;
    last = c.close ?? last;
    best = Math.max(best, move(dir, entry, favorable(c)));
    worst = Math.min(worst, move(dir, entry, adverse(c)));

    if (!t1At) {
      if (below(adverse(c), stop)) return finish('stop', below(open, stop) ? open : stop, at);
      if (above(favorable(c), target1)) {
        t1At = at;
        if (target2 && above(favorable(c), target2)) return finish('ziel2', target2, at);
      }
    } else {
      // Nach Ziel 1: Stop auf Einstand. Fällt der Kurs zurück, bleibt es bei Ziel 1.
      if (below(adverse(c), entry)) return finish('ziel1', target1, t1At);
      if (target2 && above(favorable(c), target2)) return finish('ziel2', target2, at);
    }
  }

  if (now.getTime() >= expires) {
    if (t1At) return finish('ziel1', target1, t1At);
    return last != null ? finish('abgelaufen', last, new Date(expires).toISOString()) : { ...base, status: 'abgelaufen', done: true };
  }
  // Ziel 1 schon erreicht (zählt als Treffer), Ziel 2 noch möglich → weiter beobachten
  if (t1At) return { ...finish('ziel1', target1, t1At, false), lastPrice: round(last, 4) };
  // Noch offen: aktueller Stand
  return {
    ...base, t1At, bestPct: round(best), worstPct: round(worst), lastPrice: round(last, 4),
    resultPct: last != null ? round(move(dir, entry, last)) : null,
  };
}

/**
 * Trefferquote = Ziel erreicht / (Ziel erreicht + Stop). Abgelaufene und offene zählen nicht mit.
 * @param results Liste von Auswertungen (performance.json → results)
 */
export function summarize(results) {
  const s = { total: results.length, offen: 0, ziel1: 0, ziel2: 0, stop: 0, abgelaufen: 0 };
  let sumClosed = 0, nClosed = 0;
  for (const r of results) {
    s[r.status] = (s[r.status] || 0) + 1;
    if (FINAL.has(r.status) && r.resultPct != null) { sumClosed += r.resultPct; nClosed++; }
  }
  s.hits = s.ziel1 + s.ziel2;
  s.decided = s.hits + s.stop;
  s.hitRate = s.decided ? (s.hits / s.decided) * 100 : null;
  s.avgPct = nClosed ? sumClosed / nClosed : null; // Ø Ergebnis je abgeschlossenem Signal
  s.closed = nClosed;
  return s;
}
