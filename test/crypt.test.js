import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMeta, unlock, encryptJson, decryptJson, isEncrypted, chartName, exportKey, importKey } from '../docs/crypt.js';

test('Verschlüsseln und Entschlüsseln', async () => {
  const { meta, key } = await makeMeta('ein-langes-passwort');
  const data = [{ id: 'x', symbol: 'NVDA', price: 100 }];
  const env = await encryptJson(key, data);
  assert.ok(isEncrypted(env));
  assert.ok(!JSON.stringify(env).includes('NVDA'));
  const key2 = await unlock(meta, 'ein-langes-passwort');
  assert.deepEqual(await decryptJson(key2, env), data);
  assert.equal(await unlock(meta, 'falsch'), null);
  const key3 = await importKey(await exportKey(key2));
  assert.deepEqual(await decryptJson(key3, env), data);
});

test('Chart-Dateiname verrät das Symbol nicht', async () => {
  const { key } = await makeMeta('ein-langes-passwort');
  const n = await chartName('NVDA', key);
  assert.match(n, /^[0-9a-f]{20}\.json$/);
  assert.equal(n, await chartName('NVDA', key));
  assert.equal(await chartName('SAP.DE', null), 'SAP.DE.json');
});
