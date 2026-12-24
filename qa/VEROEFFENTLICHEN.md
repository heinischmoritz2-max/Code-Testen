# Veröffentlichen, prüfen, zurückgehen

Die App liegt bei Netlify unter **dartkamm-app.netlify.app**. Im Alltag sagst du Claude: „Veröffentliche den aktuellen Stand“.
Diese Seite beschreibt, was dabei passiert und wie man zurückkommt, wenn etwas schiefgeht.

## 1. Einstellungen bei Netlify

| Einstellung | Wert | Wo |
|---|---|---|
| Projekt | `dartkamm-app`, kostenloser Tarif | Netlify-Konto |
| Bau-Befehl | `node scripts/build-web.mjs` (kopiert nur Dateien, verändert nichts) | `netlify.toml` |
| Veröffentlichter Ordner | `dist` | `netlify.toml` |
| Zugangsschutz | Edge Function `zugang`, läuft vor **jeder** Adresse außer `robots.txt` | `netlify/edge-functions/zugang.js`, Logik in `netlify/zugang/core.js` |
| Geheimnis | Umgebungsvariable `DARTKAMM_ZUGANG_SECRET` (Wert steht nirgends im Projekt) | Netlify → Environment variables |
| Gerätespeicher | Netlify Blobs: freigegebene und gesperrte Geräte, eingelöste Links | automatisch |
| Kopfzeilen | Inhaltsregel, Kamera/Bluetooth nur für die App, `nosniff`; Service Worker wird nie zwischengespeichert | `netlify.toml` |
| Weiterleitungen, Formulare, Datenbank, Funktionen | keine | – |
| Node-Version beim Bauen | Vorgabe von Netlify (das Bau-Skript braucht nur Node 18 oder neuer) | – |
| Automatisches Veröffentlichen aus GitHub | **nicht eingerichtet**, jede Veröffentlichung ist eine bewusste Entscheidung | – |

**Kosten:** Der kostenlose Tarif hat 300 Punkte im Monat, eine Veröffentlichung kostet 15. Änderungen deshalb sammeln.

## 2. Checkliste für jede Veröffentlichung

Vorher
- [ ] Alle Änderungen sind auf GitHub.
- [ ] `npm run test:alles` ist vollständig bestanden.
- [ ] `dartcam-vNN` in `sw.js` ist um eins erhöht, wenn sich App-Dateien geändert haben.
- [ ] Keine Geheimnisse und keine echten Spielerdaten in den Dateien.
- [ ] Nummer der letzten guten Veröffentlichung ist notiert (Abschnitt 4).

Nachher
- [ ] Netlify meldet „ready“, 1 Edge Function, 3 Kopfzeilen-Regeln.
- [ ] `node scripts/pruefe-live.mjs --schluessel-datei …`: alles gesperrt, alle Dateien gleich, Kopfzeilen richtig.
- [ ] `node test/e2e/live-rauchtest.cjs --schluessel-datei …`: App startet, zählt, läuft offline.
- [ ] `node scripts/dateiabgleich.mjs …` schreibt den Bericht neu.
- [ ] App am iPad einmal öffnen: Spielstand und Spieler sind noch da.

**Vorschau:** Das Werkzeug, mit dem Claude veröffentlicht, kann keine Vorschau bei Netlify anlegen, es veröffentlicht immer
direkt. Als Vorschau dient deshalb der lokale Server `npm start`: Er liefert dieselben Dateien mit denselben Kopfzeilen, und
der Test `zugang` stellt den Zugangsschutz mit dem echten Code nach.

## 3. Zurück zu einer früheren Veröffentlichung

**Am schnellsten (etwa eine Minute, ohne Computer):**
1. <https://app.netlify.com> → Projekt `dartkamm-app` → **Deploys**.
2. Die letzte gute Veröffentlichung in der Liste antippen (Nummer siehe Abschnitt 4).
3. **Publish deploy**.
4. App am iPad schließen und neu öffnen. Sie lädt den alten Stand von selbst, denn sie fragt immer zuerst das Netz.

**Über das Projekt:** Claude bitten, den Stand zu veröffentlichen, der zur guten Version gehört (`git checkout <Stand>` in einem
eigenen Ordner, dann veröffentlichen). Das kostet 15 Punkte.

**Was dabei erhalten bleibt:** Spieler, Verlauf, Einstellungen und Kalibrierung liegen auf dem Gerät und werden vom Zurückgehen nicht
berührt. Freigegebene Geräte bleiben freigegeben.

**Wenn Netlify ganz ausfällt:** Die App startet auf Geräten, die sie schon einmal geöffnet haben, aus dem Offline-Speicher.

**Wenn der Zugangsschlüssel bekannt wurde:** neuen Schlüssel setzen (mindestens 32 zufällige Zeichen), neu veröffentlichen, neue
Links erstellen. Alle alten Zugänge sind dann ungültig.

> Das Zurückgehen wurde **nicht** an der echten Seite ausprobiert, um sie nicht zu stören. Geprüft ist: Die frühere
> Veröffentlichung ist bei Netlify noch vorhanden, und der Ausgangsstand lässt sich aus GitHub wiederherstellen.

## 4. Veröffentlichungen im neuen Konto

| Datum (UTC) | Nummer bei Netlify | Stand auf GitHub | App-Stand | Bemerkung |
|---|---|---|---|---|
| 24.12.2026 00:52 | `6b2c6ca84f703130e1264191` | `2c3f27a` | v37 | Umzug auf das neue Konto, unveränderte App |
| 24.12.2026 03:04 | `6b2c8bb8ea1033520a979321` | `b0deea6` | v38 | Korrekturen aus der Gesamtprüfung |
| 24.12.2026 03:59 | `6b2c989e1871ed9b408200ff` | `7c58499` | v39 | „Weiter“ frei von Netlifys Abzeichen, Online-Beitritt unter Last |
| 24.12.2026 13:11 | `6b2d19e0bdafd3e8553b1f70` | `fa94ea2` | v40 | Spielerwechsel mit Einblendung und Eingabesperre im manuellen Modus |
| 24.12.2026 13:54 | `6b2d240464d7d98e295690bc` | `1e9438e` | v41 | „Weiter“ gilt in einem neuen Spiel sofort |
| 24.12.2026 14:57 | `6b2d32b7019fa8226b270b1e` | `87616e7` | v42 | Name beim Spielerwechsel bleibt stehen und verschwimmt leicht |
| 24.12.2026 15:46 | `6b2d3e2f5976485ed2197d36` | `a647a8b` | v43 | Gewinner des Ausbullens steht vorne |
| 24.12.2026 17:15 | `6b2d533a8b151cd33dc418e1` | `65926d0` | v44 | **aktuell**, Hauptgeräte erstellen Freigabe-Passwörter |

Die alte Seite `dartkamm.netlify.app` im alten Konto ist unverändert (v36) und bleibt als zusätzliche Reserve bestehen.
