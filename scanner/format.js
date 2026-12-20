// Texte für Push-Nachrichten und Karten (deutsch)
const nf = (x, d = 2, small = d === 2) => {
  if (x == null || !isFinite(x)) return '–';
  const dd = small && Math.abs(x) < 1 ? 4 : d;
  return Number(x).toLocaleString('de-DE', { minimumFractionDigits: dd, maximumFractionDigits: dd });
};

const CUR = { USD: '$', EUR: '€', GBP: '£' };
export const money = (x, cur = 'USD') => `${nf(x)} ${CUR[cur] || cur}`;

const ARROW = { long: '🟢 LONG', short: '🔴 SHORT' };

export function signalTitle(s) {
  return `${ARROW[s.direction] || 'ℹ️'} ${s.symbol} · ${s.label}`;
}

export function signalPushBody(s) {
  const parts = [`Kurs ${money(s.price, s.currency)}`];
  if (s.priceEur && s.currency !== 'EUR') parts[0] += ` (~${money(s.priceEur, 'EUR')})`;
  parts.push(`Stop ${nf(s.stop)}`, `Ziel ${nf(s.target1)}`);
  if (s.crv) parts.push(`CRV ${nf(s.crv, 1)}`);
  if (s.flags?.length) parts.push(`⚠️ ${s.flags.length} Warnung(en)`);
  return parts.join(' · ');
}

export function overviewText(rows) {
  return rows
    .map((r) => `${r.name}: ${r.changePct == null ? '–' : `${r.changePct >= 0 ? '+' : ''}${nf(r.changePct, 1)} %`}`)
    .join(' · ');
}

export { nf };
