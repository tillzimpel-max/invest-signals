# Invest Signals

Private App für Trading-Ideen mit Freigabe: Der Scanner sucht werktags mehrmals täglich Einstiege
(Swing-Trades, Ausbrüche, Shorts, Runner und Penny Stocks). Du gibst sie frei, und deine Freundin
sieht alles mit dem Vermerk **„✅ Approved by Till“**, **„❌ Nicht approved“** oder **„⏳ Noch nicht geprüft“**.
Push-Nachrichten kommen aufs iPhone und den Mac.

**Alles kostenlos, nur ein Konto nötig: GitHub.**

| Teil | Wo es läuft |
|---|---|
| App: Feed fürs Handy (`index.html`) + Terminal für den Mac (`terminal.html`) | GitHub Pages (`docs/`) |
| Scanner + Push | GitHub Actions (`.github/workflows/`) |
| Daten (Signale, Freigaben, Watchlist) | JSON-Dateien im Repo (`docs/data/`) |
| Kurse, Volumen, Geld/Brief, News, Kursziele | Yahoo Finance (kostenlos, inoffiziell) |
| Verwässerungs-Warnungen | SEC EDGAR (kostenlos, offiziell) |

---

## Einrichtung (ca. 20 Minuten)

### 1. Repo anlegen
1. Bei GitHub ein **neues öffentliches Repo** `invest-signals` anlegen (GitHub Pages ist nur für öffentliche Repos kostenlos).
2. Diesen Ordner hochladen:
   ```bash
   cd invest-signals
   npm install
   git init && git add . && git commit -m "Start"
   git branch -M main
   git remote add origin https://github.com/DEIN-NAME/invest-signals.git
   git push -u origin main
   ```

> Das Repo ist öffentlich, die **Signale aber nicht**: Alle Daten (Signale, Freigaben, Watchlist, Charts, Bilanz) liegen
> nur verschlüsselt im Repo (AES-256). Lesen kann sie nur, wer das Passwort hat (siehe „Passwortschutz“ unten).
> Sichtbar bleiben nur der App-Code und die Strategie-Regeln. Push-Schlüssel und Abos liegen in den GitHub-Secrets.

### 2. Push-Schlüssel erzeugen
```bash
npm run vapid
```
- Den **öffentlichen** Schlüssel in `docs/config.js` bei `vapidPublicKey` eintragen.
- In `docs/config.js` auch `repo` setzen, z. B. `'tillzimpel/invest-signals'`.
- Commit und Push.

### 3. GitHub-Secrets anlegen
Repo → **Settings → Secrets and variables → Actions → New repository secret**:

| Name | Inhalt |
|---|---|
| `VAPID_PUBLIC_KEY` | öffentlicher Schlüssel aus Schritt 2 |
| `VAPID_PRIVATE_KEY` | privater Schlüssel aus Schritt 2 |
| `VAPID_SUBJECT` | `mailto:deine@mail.de` |
| `SEC_USER_AGENT` | `invest-signals deine@mail.de` (verlangt die SEC) |
| `PUSH_SUBSCRIPTIONS` | erstmal `[]` (kommt in Schritt 6) |
| `DATA_PASSWORD` | Passwort für die Daten, **mind. 12 Zeichen** (z. B. 4–5 zufällige Wörter). Das bekommt jede eingeladene Person. |

Optional unter **Variables**: `ADMIN_NAME` = `Till`.

Danach einmal lokal verschlüsseln und pushen (legt `docs/data/crypto.json` an):
```bash
NEW_PASSWORD='dein-passwort' npm run rekey
git add docs/data && git commit -m "Daten verschlüsselt" && git push
```

### 4. GitHub Pages einschalten
Repo → **Settings → Pages** → Source: *Deploy from a branch* → Branch `main`, Ordner `/docs` → Save.
Nach ca. 1 Minute läuft die App unter `https://DEIN-NAME.github.io/invest-signals/`.

### 5. Admin-Token (nur für dich)
GitHub → **Settings → Developer settings → Fine-grained tokens → Generate new token**
- Repository access: *Only select repositories* → `invest-signals`
- Permissions → Repository → **Contents: Read and write**
- In der App: ⚙︎ → Admin → Token einfügen → *Admin-Modus aktivieren*

Das Token bleibt nur auf deinem Gerät, auf iPhone und Mac jeweils einmal eintragen.

### 6. Push auf den iPhones aktivieren
1. App-Adresse in **Safari** öffnen → **Teilen → Zum Home-Bildschirm** (iOS 16.4 oder neuer).
2. App über das Icon öffnen → ⚙︎ → Name eintragen → **Push aktivieren** → erlauben.
3. Den angezeigten Code kopieren (deine Freundin schickt dir ihren per WhatsApp).
4. Alle Codes ins Secret `PUSH_SUBSCRIPTIONS` als Liste eintragen:
   ```json
   [
     {"name":"Till","role":"admin","mode":"all","subscription":{...}},
     {"name":"Lisa","role":"reader","mode":"all","subscription":{...}}
   ]
   ```
   `mode`: `all` = jedes Signal, `approved` = nur Freigaben + Tagesausblick, `off` = keine Pushes.
5. Testen: Repo → **Actions → Test-Push → Run workflow**.

Auf dem **MacBook** geht es genauso: in Safari *Ablage → Zum Dock hinzufügen* (oder Chrome → Installieren), dann Push aktivieren und den Code ebenfalls ins Secret eintragen.

### 7. Erster Scan
Repo → **Actions → Scanner → Run workflow** (Modus `overview`). Danach läuft alles automatisch.

---

## Ansichten

- **Feed** (`/`): Signal-Karten fürs Handy, mit Freigabe-Buttons im Admin-Modus.
- **Terminal** (`/terminal.html`, im Feed oben über das ▦-Symbol): dunkle Übersicht im Bloomberg-Stil für den Mac.
  Markt-Laufleiste, Watchlist mit Trend und RSI, Chart mit 20/50/200-Tage-Linien und den Signal-Linien
  (Einstieg, Stop, Ziele, KO), Klartext-Kacheln „Auf einen Blick“, Signale und News. Über **? Hilfe** werden alle Begriffe einfach erklärt.
  Charts: TradingView Lightweight Charts (Open Source, kostenlos, ohne Anmeldung).
- **Wochenrückblick** (`/rueckblick.html`, im Feed oben über 💶): eigenes Trade-Republic-Depot auswerten.
  In der TR-App unter Kontoauszüge den **Transaktionsexport** (CSV) erstellen und hier laden. Zeigt je Woche Gewinn aus Verkäufen
  (Durchschnittskosten, nach Gebühren), Dividenden, Zinsen, Steuern, Käufe und welche Trades vermutlich auf einem Signal beruhen.
  Kein Login bei Trade Republic: Die Datei bleibt nur auf dem Gerät (localStorage) und kommt nie ins Repo. Jede Person sieht nur ihr eigenes Depot.

## So funktioniert's

**Zeitplan (werktags, Berliner Zeit, Sommer- und Winterzeit werden automatisch berücksichtigt):** 08:40 Tagesausblick + Scan · 13:10 · 15:50 (nach US-Eröffnung) · 18:35 · 21:40.
Höchstens 4 Signale pro Lauf und 10 pro Tag. Derselbe Wert mit derselben Strategie kommt frühestens nach 3 Tagen wieder.

**Strategien** (`scanner/strategies.js`):
- 📈 Rücksetzer im Aufwärtstrend (Long, Swing)
- 📈 Ausbruch über das 20-Tage-Hoch mit Volumen (Long)
- 📈 Überverkauft, Rebound-Chance (Long, riskant)
- 📉 Abprall im Abwärtstrend (Short)
- 📉 Bruch des 20-Tage-Tiefs mit Volumen (Short)
- 🚀 Früher Runner-Kandidat (Small Caps mit +15 % und 3-fachem Volumen)

**Jedes Signal enthält:** Kurs in $ und ≈ €, Stop, Ziel 1/2, Chance-Risiko-Verhältnis, relatives Volumen, Geld/Brief + Spread, RSI,
Analysten-Kursziel, Termin der Quartalszahlen, News und bei großen Werten eine **Hebel-Idee** (Knock-out mit KO-Schwelle *hinter* dem Stop).

**Warnungen** erscheinen automatisch bei: OTC-Werten (meist nicht bei Trade Republic), Kursen unter 1 $, Penny Stocks,
breitem Spread, wenig Umsatz, Kapitalerhöhungs-Filings bei der SEC, anstehenden Quartalszahlen, Runnern ohne frische News (Pump-Gefahr)
und Shorts auf Small Caps (bei Trade Republic meist kein Hebelprodukt verfügbar).

**Freigabe:** In der App auf ✅ / ❌ tippen, optional 💬 Notiz. Das wird als Commit gespeichert, und
`notify.yml` schickt deiner Freundin automatisch „✅ Approved by Till“ per Push (dauert ca. 30–60 Sekunden).

**Bilanz / Trefferquote:** Bei jedem Scan prüft der Scanner alte Signale mit Stundenkerzen nach: zuerst Ziel 1 (Treffer) oder zuerst Stop?
Ergebnis steht in `docs/data/performance.json` (ein Jahr lang). In der App oben „📊 Trefferquote“ bzw. Filter **📊 Bilanz**:
alle Signale vs. nur die von dir freigegebenen, dazu Long/Short und je Strategie. Regeln (in `docs/perf.js`): Einstieg = Kurs beim Signal,
Stop und Ziel in derselben Kerze zählt als Stop, nach Ziel 1 wird noch auf Ziel 2 gewartet (Stop auf Einstand),
ohne Ergebnis nach 3–14 Tagen (je nach Strategie) gilt das Signal als abgelaufen und zählt nicht in die Quote. Ohne Gebühren.

## Lokal arbeiten
```bash
npm install
npm test              # Offline-Tests der Strategien
npm run dry           # Scanner testen, ohne zu speichern oder zu pushen
npm run serve         # App lokal ansehen → http://localhost:5173/?demo=1&admin=1
                      # Terminal: http://localhost:5173/terminal.html?demo=1
```

## Passwortschutz
- Beim ersten Öffnen fragt die App (Feed und Terminal) nach dem Passwort. Danach merkt sich das Gerät den Schlüssel.
- **Jemanden aussperren:** Secret `DATA_PASSWORD_OLD` = altes Passwort, `DATA_PASSWORD` = neues Passwort →
  **Actions → Passwort wechseln → Run workflow**. Alle Geräte fragen danach neu, und nur wer das neue Passwort hat, kommt rein.
- Weil das Repo öffentlich ist, sind auch die Logs unter **Actions** öffentlich. Darum schreibt der Scanner dort keine Symbole,
  Signale oder Fehlerdetails hin (`scanner/quiet.js`). Zum Fehlersuchen lokal `npm run dry` benutzen.
- Commit-Nachrichten verraten nichts („Freigabe aktualisiert“, „Neue Signale <Datum>“).
- Ehrlich: Wer das alte Passwort kennt, kann ältere Stände aus der Git-Historie weiterhin lesen, nur alles Neue nicht mehr.
  Das Passwort sollte lang sein, weil die verschlüsselten Dateien öffentlich herunterladbar sind.

## Mögliche Verläufe und Trade-Republic-Check
- **🎲 Mögliche Verläufe:** Für jedes Signal spielt der Scanner 2000 mögliche Kursverläufe durch (zusammengewürfelt aus echten
  Tagesbewegungen des letzten Jahres) und zeigt, wie oft zuerst Ziel 1 oder der Stop erreicht wird, dazu einen Kurs-Korridor.
  Außerdem ein **Rückblick**: Wie oft gab es dasselbe Setup bei diesem Wert in den letzten ~2 Jahren, und was kam danach?
  Code: `scanner/simulate.js`, Anzeige: `docs/sim.js`, im Terminal als gestrichelter Korridor im Chart.
- **Trade Republic:** Jedes Signal bekommt eine Einschätzung ✅ handelbar / ❔ unklar / ⛔ nicht umsetzbar.
  Signale, die bei Trade Republic nicht gehen (OTC-Werte, Krypto-Shorts, Shorts auf kleine Werte ohne Knock-out), werden gar nicht erst verschickt.
  Shorts gehen bei Trade Republic nur über Knock-out Puts. Es gibt keine offizielle Liste von Trade Republic, darum ist das eine Faustregel.

## Grenzen (ehrlich)
- Yahoo-Daten sind kostenlos, aber inoffiziell: teils 15 Min. verzögert, und die Schnittstelle kann sich ändern. Für Swing-Trades reicht das.
- Trade Republic handelt über die LS Exchange in Euro. Spread und Kurs dort können vom US-Kurs abweichen, vor allem vor- und nachbörslich.
- Die Strategien sind einfache, nachvollziehbare Regeln und keine Garantie. Viele Signale werden nicht aufgehen, deshalb steht bei jedem ein Stop.
- Keine Anlageberatung. Hebelprodukte können schnell zum Totalverlust führen.
