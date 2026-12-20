// Verschlüsselung der Daten im Repo (AES-256-GCM, Schlüssel per PBKDF2 aus dem Passwort).
// Reines WebCrypto: läuft im Browser (App) und in Node 20+ (Scanner) mit demselben Code.
//
// docs/data/crypto.json  = { v, salt, iter, check }  (öffentlich, enthält kein Geheimnis)
// jede Datendatei         = { enc: 1, iv, data }       (ohne Passwort nicht lesbar)
const subtle = globalThis.crypto.subtle;
const enc = new TextEncoder();
const dec = new TextDecoder();

export const ITERATIONS = 310000;
export const CHECK_TEXT = 'invest-signals-ok';

export const toB64 = (buf) => {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
export const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export const isEncrypted = (x) => !!x && typeof x === 'object' && x.enc === 1 && typeof x.data === 'string';

export function newSalt() {
  return toB64(globalThis.crypto.getRandomValues(new Uint8Array(16)));
}

export async function deriveKey(password, salt, iter = ITERATIONS) {
  const base = await subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey({ name: 'PBKDF2', salt: fromB64(salt), iterations: iter, hash: 'SHA-256' }, base,
    { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
}

// Schlüssel als Text speichern/laden (damit das Passwort nur einmal pro Gerät eingegeben werden muss)
export const exportKey = async (key) => toB64(await subtle.exportKey('raw', key));
export const importKey = (b64) => subtle.importKey('raw', fromB64(b64), { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);

export async function encryptJson(key, obj) {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const data = await subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj)));
  return { enc: 1, iv: toB64(iv), data: toB64(data) };
}

export async function decryptJson(key, env) {
  const plain = await subtle.decrypt({ name: 'AES-GCM', iv: fromB64(env.iv) }, key, fromB64(env.data));
  return JSON.parse(dec.decode(plain));
}

// Neue crypto.json für ein Passwort
export async function makeMeta(password) {
  const salt = newSalt();
  const key = await deriveKey(password, salt);
  return { meta: { v: 1, salt, iter: ITERATIONS, check: await encryptJson(key, CHECK_TEXT) }, key };
}

// Passwort prüfen: liefert den Schlüssel oder null
export async function unlock(meta, password) {
  const key = await deriveKey(password, meta.salt, meta.iter || ITERATIONS);
  try {
    return (await decryptJson(key, meta.check)) === CHECK_TEXT ? key : null;
  } catch {
    return null;
  }
}

// Dateiname der Chart-Datei: bei Verschlüsselung ein Hash mit dem geheimen Schlüssel,
// damit man am Dateinamen nicht sieht, welche Werte beobachtet werden
export async function chartName(symbol, key) {
  if (!key) return symbol.replace(/[^A-Za-z0-9.-]/g, '_') + '.json';
  const raw = new Uint8Array(await subtle.exportKey('raw', key));
  const msg = new Uint8Array([...raw, ...enc.encode(`|chart|${symbol}`)]);
  const h = new Uint8Array(await subtle.digest('SHA-256', msg));
  return Array.from(h.slice(0, 10), (b) => b.toString(16).padStart(2, '0')).join('') + '.json';
}
