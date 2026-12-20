// Test-Push an alle Empfänger: über GitHub Actions ("Test-Push" Workflow) oder lokal mit gesetzten Env-Variablen.
import { sendTo, recipients } from '../scanner/push.js';

console.log(`${recipients().length} Empfänger im Secret gefunden`);
const n = await sendTo(() => true, {
  title: '🔔 Test von Invest Signals',
  body: 'Wenn du das liest, funktionieren die Push-Nachrichten.',
  url: './',
  tag: 'test',
});
console.log(`${n} Push(es) gesendet`);
