# CLAUDE.md – Projektkontext für Claude Code

Private Trading-Signal-App für wenige Personen (ein Admin, eingeladene Leser). Sprache in UI und Texten: **Deutsch**.
Gehandelt wird über **Trade Republic** (Aktien, ETFs, Krypto, Knock-outs). Fokus: Swing-Trades über Stunden bis Tage,
dazu Penny Stocks und frühe Runner. Echtzeit ist nicht nötig.

## Harte Vorgaben
- **Kostenlos und nur GitHub als Dienst.** Keine Datenbank, kein Vercel, keine bezahlten APIs, keine weiteren Konten.
- Datenquellen: `yahoo-finance2` (v4, `new YahooFinance()`, Aufrufe mit `{ validateResult: false }`) und SEC EDGAR (User-Agent nötig).
- Frontend ohne Build-Schritt und ohne Framework (Vanilla-JS-ES-Module in `docs/`).

## Aufbau
- `scanner/run.js`: Ablauf: Universum → Kurse → Tageshistorie → `findSetups` → Top 15 anreichern (News, Fundamentaldaten, SEC) → `enrich` → speichern → Push
- `scanner/strategies.js`: `buildContext` (Indikatoren), `STRATEGIES` (Regeln), `enrich` (Warnungen, Score, Hebel-Idee). **Hier wird getunt.**
- `scanner/universe.js`: Basis-Watchlist, Yahoo-Screener, Werte für den Tagesausblick
- `scanner/push.js`: Web-Push über VAPID; Empfänger aus Secret `PUSH_SUBSCRIPTIONS`
- `scanner/notify-approvals.js`: Diff von `approvals.json` gegen `HEAD~1` → Push „Approved by Till“
- `docs/sizing.js`: Positionsgrößen-Rechner (reine Rechnung, getestet in `test/sizing.test.js`); Dialog „🧮 Wie viel kaufen?“ in `index.html`/`app.js`, Risiko und Depotgröße in localStorage
- `docs/shared.js`: gemeinsame Helfer (Formatierung, GitHub-Laden/Speichern) für beide Ansichten
- `docs/terminal.html|js|css`: Terminal-Ansicht (Bloomberg-Look, Lightweight Charts v4 per CDN), Klartext-Erklärungen sind Pflicht (Zielgruppe: Einsteigerin)
- `docs/data/market.json` (Laufleiste + Watchlist-Tabelle) und `docs/data/charts/<SYMBOL>.json` (Tageskerzen `[t,o,h,l,c,v]`) schreibt der Scanner
- `docs/app.js`: liest JSON über die GitHub Contents API (Fallback: Pages), Admin schreibt mit Fine-grained-Token aus localStorage
- `scanner/performance.js` + `docs/perf.js`: Performance-Tracking. `docs/perf.js` (rein, ohne Browser/Node-APIs) enthält die Regeln
  (`evaluateSignal`, `summarize`, Haltedauer `MAX_DAYS`) und wird von Scanner und App gemeinsam benutzt. Ergebnis: `docs/data/performance.json`
  = `{ updatedAt, results: { [id]: { …Signal-Eckdaten, status:'offen'|'ziel1'|'ziel2'|'stop'|'abgelaufen', done, hitAt, t1At, exitPrice, resultPct, bestPct, worstPct, lastPrice, checkedAt } } }`.
  Trefferquote = (ziel1+ziel2) / (ziel1+ziel2+stop).
- `docs/depot.js` + `docs/rueckblick.html|js`: Wochenrückblick aus dem Trade-Republic-Transaktionsexport (CSV, 23 Spalten, seit 04/2026). `depot.js` ist rein (getestet in `test/depot.test.js`): `parseTrExport`, `mergeRows` (doppelte über transaction_id raus), `analyze` (Durchschnittskosten je ISIN, Wochen ab Montag), `matchSignal` (Name + Zeitfenster).
  **Depotdaten nie ins Repo** (Repo ist öffentlich): CSV wird nur im Browser gelesen und in localStorage `depot_rows` gehalten. Kein Login bei Trade Republic, keine inoffizielle API.
- `docs/data/signals.json` und `performance.json` schreibt nur der Scanner, `approvals.json` und `watchlist.json` schreibt nur die App

## Verschlüsselung
- Alle Daten in `docs/data` (außer `crypto.json` und Demo-Dateien) sind mit AES-GCM verschlüsselt, sobald `crypto.json` existiert.
  Code: `docs/crypt.js` (WebCrypto, für App und Scanner gleich). Scanner: Secret `DATA_PASSWORD` (`scanner/store.js`).
  App: Passwort-Abfrage in `docs/shared.js`, Schlüssel im localStorage. Chart-Dateinamen sind Hashes (`chartName`).
- Passwort wechseln: `scripts/rekey.js` bzw. Workflow `rekey.yml` (Secrets `DATA_PASSWORD_OLD` → `DATA_PASSWORD`).

## Datenformat Signal
`{ id, type:'signal'|'overview', createdAt, symbol, name, currency, category:'swing'|'runner'|'penny'|'krypto', strategy, label,
direction:'long'|'short', timeframe, score, riskLevel, price, priceEur, changePct, bid, ask, spreadPct, relVol, rsi,
stop, target1, target2, crv, leverage:{type,ko,leverage}|null, analystTarget, analystUpside, analystCount, nextEarnings,
reasons[], flags[], news[], title, summary,
  tradeRepublic:{status:'ja'|'unklar'|'nein',text}, sim:{ mc:{pZiel1,pZiel2,pStop,pOffen,horizon,cone[[p10,p25,p50,p75,p90]]}, hist:{n,ziel,stop,abgelaufen,hitRate,avgPct,since} } }`
Freigabe: `approvals.json` = `{ [id]: { status:'approved'|'rejected', note, at } }`

## Befehle
`npm test` · `npm run dry` (ohne Speichern/Push) · `npm run serve` → `/?demo=1&admin=1` · `npm run demo` (Demo-Daten neu erzeugen)

## Ideen für später
- Mehr Strategien (Gap-and-Go, Insider-Käufe über SEC Form 4)
