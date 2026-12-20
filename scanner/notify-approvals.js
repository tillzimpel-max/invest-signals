// Läuft automatisch, wenn du in der App etwas freigibst (Commit auf docs/data/approvals.json).
// Vergleicht mit dem vorherigen Stand und schickt Freigaben per Push an die Leser.
import './quiet.js';
import { execSync } from 'node:child_process';
import { readJson, decode } from './store.js';
import { sendTo, isAdmin, wantsApproved } from './push.js';

const ADMIN_NAME = process.env.ADMIN_NAME || 'Till';

async function previousApprovals() {
  let raw;
  try {
    raw = JSON.parse(execSync('git show HEAD~1:docs/data/approvals.json', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
  } catch {
    return {};
  }
  try {
    return (await decode(raw)) || {};
  } catch (e) {
    return null; // z. B. nach einem Passwortwechsel mit altem Schlüssel verschlüsselt
  }
}

const before = await previousApprovals();
if (before === null) {
  console.log('Vorheriger Stand nicht lesbar (Passwort geändert?) – keine Pushes, um Doppelte zu vermeiden.');
  process.exit(0);
}
const now = await readJson('approvals.json', {});
const signals = await readJson('signals.json', []);

for (const [id, a] of Object.entries(now)) {
  if (a.status !== 'approved' || before[id]?.status === 'approved') continue;
  const s = signals.find((x) => x.id === id);
  if (!s) continue;
  const body = a.note ? `${s.summary}\n💬 ${ADMIN_NAME}: ${a.note}` : s.summary;
  const n = await sendTo((r) => !isAdmin(r) && wantsApproved(r), {
    title: `✅ Approved by ${ADMIN_NAME}: ${s.symbol}`,
    body: `${s.label} · ${body}`,
    url: `./#${id}`,
    tag: `${id}-approved`,
  });
  console.log(`Freigabe ${id} an ${n} Empfänger gesendet`);
}
