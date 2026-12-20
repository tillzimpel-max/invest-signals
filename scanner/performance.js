// Prüft alte Signale nach: Ziel oder Stop erreicht? Ergebnis landet in docs/data/performance.json.
// Die Regeln stehen in docs/perf.js (wird auch von der App benutzt).
import { evaluateSignal } from '../docs/perf.js';
import { hourlyHistory, mapLimit } from './data.js';

const KEEP_DAYS = 365; // Bilanz ein Jahr aufheben (signals.json wird schon nach 30 Tagen gekürzt)

/**
 * @param signals  aktuelle Liste aus signals.json
 * @param perf     bisheriger Inhalt von performance.json
 * @param fetchCandles (symbol, since) => Kerzen; austauschbar für Tests
 */
export async function trackPerformance(signals, perf, { fetchCandles = hourlyHistory, now = new Date() } = {}) {
  const results = { ...(perf?.results || {}) };
  const todo = signals.filter((s) => s.type === 'signal' && s.price && s.stop && s.target1 && !results[s.id]?.done);

  await mapLimit(todo, 4, async (s) => {
    const candles = await fetchCandles(s.symbol, s.createdAt);
    if (!candles.length && results[s.id]) return; // Abruf fehlgeschlagen: alten Stand behalten
    results[s.id] = {
      id: s.id, symbol: s.symbol, name: s.name, strategy: s.strategy, label: s.label, category: s.category,
      direction: s.direction, createdAt: s.createdAt, price: s.price, stop: s.stop, target1: s.target1, target2: s.target2,
      currency: s.currency, score: s.score,
      ...evaluateSignal(s, candles, now),
      checkedAt: now.toISOString(),
    };
  });

  const cutoff = now.getTime() - KEEP_DAYS * 864e5;
  for (const [id, r] of Object.entries(results)) if (new Date(r.createdAt).getTime() < cutoff) delete results[id];
  return { updatedAt: now.toISOString(), results, checked: todo.length };
}
