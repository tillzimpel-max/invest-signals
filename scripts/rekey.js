// Verschlüsselung einschalten oder Passwort wechseln.
//   Erstes Mal:       NEW_PASSWORD='…' npm run rekey
//   Passwort ändern:  OLD_PASSWORD='alt' NEW_PASSWORD='neu' npm run rekey
// Liest alle Daten (docs/data/*.json und charts/), entschlüsselt sie bei Bedarf mit dem alten Passwort,
// legt eine neue crypto.json an und speichert alles mit dem neuen Passwort verschlüsselt.
// Danach: Secret DATA_PASSWORD in GitHub auf das neue Passwort setzen und das neue Passwort weitergeben.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isEncrypted, decryptJson, encryptJson, makeMeta, unlock, chartName } from '../docs/crypt.js';

const DATA = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'data');
const { OLD_PASSWORD, NEW_PASSWORD } = process.env;
if (!NEW_PASSWORD || NEW_PASSWORD.length < 12) {
  console.error('NEW_PASSWORD fehlt oder ist kürzer als 12 Zeichen.');
  process.exit(1);
}

let oldKey = null;
const metaFile = path.join(DATA, 'crypto.json');
const oldMeta = await fs.readFile(metaFile, 'utf8').then(JSON.parse).catch(() => null);
if (oldMeta) {
  if (!OLD_PASSWORD) { console.error('Daten sind schon verschlüsselt: OLD_PASSWORD angeben.'); process.exit(1); }
  oldKey = await unlock(oldMeta, OLD_PASSWORD);
  if (!oldKey) { console.error('OLD_PASSWORD stimmt nicht.'); process.exit(1); }
}
const open = async (obj) => (isEncrypted(obj) ? decryptJson(oldKey, obj) : obj);

const SKIP = new Set(['crypto.json', 'demo.json', 'demo-market.json']);
const files = (await fs.readdir(DATA)).filter((f) => f.endsWith('.json') && !SKIP.has(f));
const plain = {};
for (const f of files) {
  const obj = JSON.parse(await fs.readFile(path.join(DATA, f), 'utf8'));
  if (isEncrypted(obj) && !oldKey) throw new Error(`${f} ist verschlüsselt, aber es gibt keine crypto.json`);
  plain[f] = await open(obj);
}
const chartDir = path.join(DATA, 'charts');
const charts = [];
for (const f of await fs.readdir(chartDir).catch(() => [])) {
  if (!f.endsWith('.json')) continue;
  const obj = await open(JSON.parse(await fs.readFile(path.join(chartDir, f), 'utf8')));
  charts.push({ f, obj });
}

const { meta, key } = await makeMeta(NEW_PASSWORD);
for (const [f, data] of Object.entries(plain)) await fs.writeFile(path.join(DATA, f), JSON.stringify(await encryptJson(key, data)) + '\n');
for (const { f, obj } of charts) {
  await fs.rm(path.join(chartDir, f));
  if (obj?.symbol) await fs.writeFile(path.join(chartDir, await chartName(obj.symbol, key)), JSON.stringify(await encryptJson(key, obj)));
}
await fs.writeFile(metaFile, JSON.stringify(meta, null, 2) + '\n');
console.log(`Fertig: ${files.length} Dateien und ${charts.length} Charts mit dem neuen Passwort verschlüsselt.`);
