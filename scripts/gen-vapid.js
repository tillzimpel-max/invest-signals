// Einmalig ausführen: node scripts/gen-vapid.js
// Erzeugt das Schlüsselpaar für Push-Nachrichten.
import * as webpush from 'web-push';

const k = webpush.generateVAPIDKeys();
console.log('\nÖffentlicher Schlüssel  -> docs/config.js (vapidPublicKey) UND GitHub-Secret VAPID_PUBLIC_KEY:');
console.log(k.publicKey);
console.log('\nPrivater Schlüssel      -> NUR als GitHub-Secret VAPID_PRIVATE_KEY (niemals ins Repo!):');
console.log(k.privateKey, '\n');
