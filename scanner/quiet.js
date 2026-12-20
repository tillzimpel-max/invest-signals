// Das Repo ist öffentlich, und damit auch die Logs von GitHub Actions.
// Sobald die Daten verschlüsselt sind (DATA_PASSWORD gesetzt) und wir in GitHub Actions laufen,
// werden darum keine Signale, Symbole oder Fehlermeldungen mit Details ausgegeben.
// Lokal (npm run dry) bleibt die volle Ausgabe.
export const QUIET = !!(process.env.CI && process.env.DATA_PASSWORD);

if (QUIET) {
  const out = console.log.bind(console);
  const keep = (args) => typeof args[0] === 'string' && args[0].startsWith('[ok]');
  console.log = (...a) => { if (keep(a)) out(...a); };
  console.info = console.log;
  console.warn = console.log;
  let errors = 0;
  console.error = () => { errors++; out('[Fehler – Details verborgen, weil das Repo öffentlich ist. Lokal mit npm run dry prüfen.]'); };
  for (const ev of ['uncaughtException', 'unhandledRejection']) {
    process.on(ev, () => { out('[Fehler – Details verborgen]'); process.exit(1); });
  }
  out('[ok] Ausgabe gekürzt: Das Repo ist öffentlich, Details stehen nur verschlüsselt in docs/data.');
  process.on('exit', (code) => out(`[ok] Fertig (Code ${code}${errors ? `, ${errors} Fehler` : ''}).`));
}
