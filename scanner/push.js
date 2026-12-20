// Web-Push (funktioniert auf iPhone ab iOS 16.4, wenn die App auf dem Home-Bildschirm liegt,
// und auf dem MacBook in Safari/Chrome). Kostenlos, kein externer Dienst – nur VAPID-Schlüssel.
//
// Empfänger kommen aus dem GitHub-Secret PUSH_SUBSCRIPTIONS (JSON-Array):
// [{ "name": "Till", "role": "admin", "mode": "all", "subscription": { ...aus der App kopiert... } }]
// mode: "all" = jedes Signal, "approved" = nur Freigaben + Tagesausblick, "off" = nichts
import * as webpush from 'web-push';

let configured = false;
function setup() {
  if (configured) return true;
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
    console.warn('VAPID-Schlüssel fehlen – Push wird übersprungen.');
    return false;
  }
  webpush.setVapidDetails(VAPID_SUBJECT || 'mailto:privat@example.com', VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
  configured = true;
  return true;
}

export function recipients() {
  try {
    const list = JSON.parse(process.env.PUSH_SUBSCRIPTIONS || '[]');
    return Array.isArray(list) ? list.filter((r) => r?.subscription?.endpoint) : [];
  } catch {
    console.warn('PUSH_SUBSCRIPTIONS ist kein gültiges JSON.');
    return [];
  }
}

export async function sendTo(filter, payload) {
  if (!setup()) return 0;
  let sent = 0;
  for (const r of recipients().filter(filter)) {
    try {
      await webpush.sendNotification(r.subscription, JSON.stringify(payload), { TTL: 6 * 3600, urgency: 'high' });
      sent++;
    } catch (e) {
      const gone = e.statusCode === 404 || e.statusCode === 410;
      console.warn(`Push an ${r.name || '?'} fehlgeschlagen (${e.statusCode || e.message})${gone ? ' – Abo abgelaufen, in der App neu aktivieren und Secret aktualisieren' : ''}`);
    }
  }
  return sent;
}

export const isAdmin = (r) => r.role === 'admin';
export const wantsAll = (r) => (r.mode || 'all') === 'all';
export const wantsApproved = (r) => ['all', 'approved'].includes(r.mode || 'all');
