// Gemeinsame Helfer für Feed (app.js) und Terminal (terminal.js)
import { isEncrypted, decryptJson, encryptJson, unlock, importKey, exportKey, chartName } from './crypt.js';
export const CFG = window.APP_CONFIG || {};
export const DEMO = new URLSearchParams(location.search).has('demo') || !CFG.repo || CFG.repo.startsWith('DEIN-');
export const ADMIN = CFG.adminName || 'Till';
export const API = `https://api.github.com/repos/${CFG.repo}/contents/docs/data`;

// ---------- Helfer ----------
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Preise unter 1 mit 4 Nachkommastellen (Penny Stocks), sonst d Stellen
export const nf = (x, d = 2, small = d === 2) => {
  if (x == null || !isFinite(x)) return '–';
  const dd = small && Math.abs(x) < 1 ? 4 : d;
  return Number(x).toLocaleString('de-DE', { minimumFractionDigits: dd, maximumFractionDigits: dd });
};
export const CUR = { USD: '$', EUR: '€', GBP: '£' };
export const money = (x, c = 'USD') => (x == null ? '–' : `${nf(x)} ${CUR[c] || c}`);
export const pct = (x, d = 1) => (x == null ? '–' : `${x >= 0 ? '+' : ''}${nf(x, d)} %`);
export const ago = (iso) => {
  const m = Math.round((Date.now() - new Date(iso)) / 60000);
  if (m < 60) return `vor ${Math.max(1, m)} Min.`;
  if (m < 1440) return `vor ${Math.round(m / 60)} Std.`;
  return new Date(iso).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }) + ' ' + new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
};
export const b64 = (str) => btoa(String.fromCharCode(...new TextEncoder().encode(str)));
export const unb64 = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\n/g, '')), (c) => c.charCodeAt(0)));

export const token = () => localStorage.getItem('gh_token') || '';

// ---------- Daten laden / speichern (GitHub als Speicher) ----------
export async function ghGet(file) {
  const headers = { Accept: 'application/vnd.github+json' };
  if (token()) headers.Authorization = `Bearer ${token()}`;
  const r = await fetch(`${API}/${file}?ref=${CFG.branch || 'main'}&t=${Date.now()}`, { headers, cache: 'no-store' });
  if (r.status === 404) return { data: null, sha: null };
  if (!r.ok) throw new Error(`GitHub ${r.status}`);
  const j = await r.json();
  return { data: await openData(JSON.parse(unb64(j.content))), sha: j.sha };
}

export async function loadFile(file, fallback) {
  try {
    const { data, sha } = await ghGet(file);
    return { data: data ?? fallback, sha };
  } catch {
    return { data: await loadStatic(file, fallback), sha: null };
  }
}

// Ohne API (z. B. Rate-Limit): raw.githubusercontent.com (bis 5 Min. Cache), danach GitHub Pages
export async function loadStatic(file, fallback) {
  const urls = [];
  if (!DEMO) urls.push(`https://raw.githubusercontent.com/${CFG.repo}/${CFG.branch || 'main'}/docs/data/${file}`);
  urls.push(`data/${file}?t=${Date.now()}`);
  for (const u of urls) {
    try {
      const r = await fetch(u, { cache: 'no-store' });
      if (r.ok) return await openData(await r.json());
    } catch { /* nächste Quelle */ }
  }
  return fallback;
}

export async function ghPut(file, data, sha, message) {
  const r = await fetch(`${API}/${file}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token()}`, Accept: 'application/vnd.github+json' },
    body: JSON.stringify({ message, content: b64(JSON.stringify(await sealData(data), null, 2) + '\n'), sha: sha || undefined, branch: CFG.branch || 'main' }),
  });
  if (!r.ok) throw Object.assign(new Error(`GitHub ${r.status}`), { status: r.status });
  return (await r.json()).content.sha;
}


// ---------- Passwortschutz (siehe crypt.js) ----------
// Ist docs/data/crypto.json vorhanden, sind die Daten verschlüsselt. Das Passwort wird einmal pro Gerät abgefragt,
// danach liegt nur der abgeleitete Schlüssel im localStorage dieses Geräts.
let keyPromise = null;
export function dataKey() {
  if (DEMO) return Promise.resolve(null);
  keyPromise ??= (async () => {
    const meta = await fetchMeta();
    if (!meta) return null;
    const saved = localStorage.getItem('data_key');
    if (saved) {
      try {
        const key = await importKey(saved);
        await decryptJson(key, meta.check);
        return key;
      } catch {
        localStorage.removeItem('data_key'); // Passwort wurde geändert
      }
    }
    const key = await askPassword(meta);
    localStorage.setItem('data_key', await exportKey(key));
    return key;
  })();
  return keyPromise;
}

export function forgetKey() {
  localStorage.removeItem('data_key');
  keyPromise = null;
}

async function fetchMeta() {
  const urls = [];
  if (!DEMO) urls.push(`${API}/crypto.json?ref=${CFG.branch || 'main'}&t=${Date.now()}`);
  urls.push(`data/crypto.json?t=${Date.now()}`);
  for (const u of urls) {
    try {
      const r = await fetch(u, { cache: 'no-store', headers: u.startsWith(API) ? { Accept: 'application/vnd.github.raw+json' } : {} });
      if (r.status === 404) continue;
      if (r.ok) return await r.json();
    } catch { /* nächste Quelle */ }
  }
  return null;
}

async function openData(obj) {
  if (!isEncrypted(obj)) return obj;
  const key = await dataKey();
  if (!key) throw new Error('Daten verschlüsselt, aber kein Schlüssel');
  return decryptJson(key, obj);
}

async function sealData(data) {
  const key = await dataKey();
  return key ? encryptJson(key, data) : data;
}

export async function chartPath(symbol) {
  return `charts/${await chartName(symbol, await dataKey())}`;
}

function askPassword(meta) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.setAttribute('style', 'position:fixed;inset:0;z-index:9999;display:grid;place-items:center;background:var(--bg,#f5f5f5);padding:20px;font:16px var(--sans,system-ui,sans-serif);color:var(--text,#2d3142)');
    wrap.innerHTML = `<form style="width:100%;max-width:340px;background:var(--card,var(--panel,#fbfbfb));border:1px solid var(--line,#ccc);border-radius:16px;padding:20px">
      <div style="font-size:28px">🔒</div>
      <h2 style="margin:6px 0 4px;font:400 28px var(--serif,Georgia,serif)">Invest Signals</h2>
      <p style="margin:0 0 14px;color:var(--muted,#4f5d75);font-size:14px">Bitte das Passwort eingeben, das du von ${esc(ADMIN)} bekommen hast. Es wird nur einmal auf diesem Gerät gefragt.</p>
      <input type="password" autocomplete="current-password" required placeholder="Passwort"
        style="width:100%;box-sizing:border-box;padding:12px;border-radius:10px;border:1px solid var(--line,#ccc);background:var(--bg,#fff);color:var(--text,#2d3142);font-size:16px">
      <p class="err" style="color:var(--red,#b3261e);font-size:14px;min-height:20px;margin:8px 0"></p>
      <button style="width:100%;padding:12px;border:0;border-radius:10px;background:var(--text,#2d3142);color:var(--bg,#f5f5f5);font-weight:600;font-size:16px">Öffnen</button>
    </form>`;
    document.body.appendChild(wrap);
    const form = wrap.querySelector('form');
    const input = wrap.querySelector('input');
    const err = wrap.querySelector('.err');
    const btn = wrap.querySelector('button');
    input.focus();
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      btn.disabled = true;
      err.textContent = 'Prüfe …';
      const key = await unlock(meta, input.value);
      btn.disabled = false;
      if (!key) {
        err.textContent = 'Passwort stimmt nicht.';
        input.select();
        return;
      }
      wrap.remove();
      resolve(key);
    });
  });
}
