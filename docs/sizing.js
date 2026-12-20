// Positionsgrößen-Rechner: reine Rechnung ohne Browser-Abhängigkeiten (läuft auch in node --test)
//
// Idee: Ich lege vorher fest, wie viel Euro ich höchstens verlieren will, wenn der Stop greift.
// Stückzahl = (Risiko − Gebühren) ÷ Abstand zwischen Einstieg und Stop.

// "12,50" / "1.234,5" / "12.5" → Zahl (oder NaN)
export function parseNum(v) {
  if (typeof v === 'number') return v;
  let s = String(v ?? '').trim().replace(/\s|€|\$/g, '');
  if (!s) return NaN;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  return Number(s);
}

// Zahl → Text fürs Eingabefeld (Komma, keine Tausenderpunkte). Unter 1 € mit 4 Stellen (Penny Stocks).
export function toInput(x) {
  if (x == null || !isFinite(x)) return '';
  const d = Math.abs(x) < 1 ? 4 : 2;
  return String(Number(x.toFixed(d))).replace('.', ',');
}

/**
 * @param {object} p
 * @param {number} p.entry   Einstiegskurs (€)
 * @param {number} p.stop    Stop-Kurs (€)
 * @param {number} p.risk    max. Verlust in €, wenn der Stop greift (inkl. Gebühren)
 * @param {number} [p.account]    Kontogröße in € (optional, begrenzt die Position)
 * @param {number} [p.fees=0]     Gebühren für Kauf + Verkauf zusammen in €
 * @param {boolean} [p.fractional=false] Bruchstücke erlaubt (z. B. Krypto)
 */
export function positionSize({ entry, stop, risk, account, fees = 0, fractional = false }) {
  const fail = (error) => ({ ok: false, error });
  if (!(entry > 0)) return fail('Bitte einen Einstiegskurs eingeben.');
  if (!(stop > 0)) return fail('Bitte einen Stop-Kurs eingeben.');
  if (!(risk > 0)) return fail('Bitte eingeben, wie viel Euro du höchstens verlieren willst.');
  if (stop === entry) return fail('Stop und Einstieg dürfen nicht gleich sein.');

  const direction = stop < entry ? 'long' : 'short';
  const perShare = Math.abs(entry - stop); // Verlust pro Stück, wenn der Stop greift
  const distPct = (perShare / entry) * 100;
  const budget = risk - fees;
  if (budget <= 0) return fail(`Dein Risiko deckt nicht einmal die Gebühren (${fees} €). Bitte mehr Risiko eingeben.`);

  const round = (n) => (fractional ? Math.floor(n * 10000) / 10000 : Math.floor(n));
  let shares = round(budget / perShare);
  let capped = false;
  if (account > 0 && shares * entry > account) {
    shares = round(account / entry);
    capped = true;
  }

  const position = shares * entry;
  const loss = shares * perShare + (shares > 0 ? fees : 0);
  // Mindest-Risiko für 1 ganzes Stück (hilfreich, wenn 0 herauskommt)
  const minRisk = perShare + fees;
  const profitAt = (target) => (target > 0 && shares > 0 ? shares * (direction === 'long' ? target - entry : entry - target) - fees : null);

  return {
    ok: true, direction, perShare, distPct, shares, position, loss, capped, minRisk, profitAt,
    accountPct: account > 0 ? (position / account) * 100 : null,
  };
}
