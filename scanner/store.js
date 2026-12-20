// Daten liegen als JSON-Dateien im Repo (docs/data). Kein externer Datenbank-Dienst nötig.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isEncrypted, encryptJson, decryptJson, makeMeta, unlock, chartName } from '../docs/crypt.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = path.join(ROOT, 'docs', 'data');

// --- Verschlüsselung (siehe docs/crypt.js). Aktiv, sobald das Secret DATA_PASSWORD gesetzt ist. ---
let keyPromise = null;
export function dataKey(password = process.env.DATA_PASSWORD) {
  if (!password) return Promise.resolve(null);
  keyPromise ??= (async () => {
    const file = path.join(DATA_DIR, 'crypto.json');
    let meta = null;
    try { meta = JSON.parse(await fs.readFile(file, 'utf8')); } catch { /* noch keine Datei */ }
    if (!meta) {
      const made = await makeMeta(password);
      await fs.mkdir(DATA_DIR, { recursive: true });
      await fs.writeFile(file, JSON.stringify(made.meta, null, 2) + '\n');
      console.log('Neue crypto.json angelegt – Daten werden ab jetzt verschlüsselt gespeichert.');
      return made.key;
    }
    const key = await unlock(meta, password);
    if (!key) throw new Error('DATA_PASSWORD passt nicht zu docs/data/crypto.json');
    return key;
  })();
  return keyPromise;
}

// Entschlüsselt, falls nötig. Fehlt das Passwort, wird abgebrochen (sonst würden Daten überschrieben).
export async function decode(obj) {
  if (!isEncrypted(obj)) return obj;
  const key = await dataKey();
  if (!key) throw new Error('Daten sind verschlüsselt, aber das Secret DATA_PASSWORD fehlt');
  return decryptJson(key, obj);
}

export async function readJson(name, fallback) {
  let raw;
  try {
    raw = JSON.parse(await fs.readFile(path.join(DATA_DIR, name), 'utf8'));
  } catch {
    return fallback;
  }
  return (await decode(raw)) ?? fallback;
}

export async function writeJson(name, data) {
  const key = await dataKey();
  await fs.mkdir(DATA_DIR, { recursive: true });
  const out = key ? await encryptJson(key, data) : data;
  await fs.writeFile(path.join(DATA_DIR, name), JSON.stringify(out, null, key ? 0 : 2) + '\n');
}

// Signale älter als KEEP_DAYS werden entfernt, damit die Datei klein bleibt
export function prune(signals, keepDays = 30, maxItems = 400) {
  const cutoff = Date.now() - keepDays * 864e5;
  return signals
    .filter((s) => new Date(s.createdAt).getTime() >= cutoff)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, maxItems);
}

// Datum in deutscher Zeitzone (für Tageslimits)
export function berlinDay(d = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(d);
}

// Kerzen für die Charts im Terminal (ca. 14 Monate, damit die 200-Tage-Linie sichtbar ist), eine Datei pro Wert.
// Verschlüsselt: Dateiname ist ein Hash, Inhalt verschlüsselt.
export async function writeChart(symbol, candles) {
  const r = (x) => (x == null ? null : Math.round(x * 10000) / 10000);
  const data = candles.slice(-300).map((c) => [
    Math.floor(new Date(c.date).getTime() / 1000), r(c.open ?? c.close), r(c.high), r(c.low), r(c.close), Math.round(c.volume || 0),
  ]);
  const key = await dataKey();
  const body = { symbol, candles: data };
  await fs.mkdir(path.join(DATA_DIR, 'charts'), { recursive: true });
  await fs.writeFile(path.join(DATA_DIR, 'charts', await chartName(symbol, key)), JSON.stringify(key ? await encryptJson(key, body) : body));
}
