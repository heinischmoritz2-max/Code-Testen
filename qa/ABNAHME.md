# Abnahme (24.12.2026)

[x] = geprüft und belegt · [~] = nur teilweise oder nachgestellt · [ ] = nicht geprüft

## Projekt

- [x] Gesamtes Projekt durchgesehen, Dateiliste erstellt ([DATEILISTE.sha256](DATEILISTE.sha256))
- [x] Ausgangsstand gesichert (GitHub, dazu zwei Sicherungen im Arbeitsrechner); Probe-Wiederherstellung: 176 von 176 Dateien gleich
- [x] Jede Änderung einzeln auf GitHub und rückgängig zu machen
- [x] Alle benötigten Dateien bestimmt; ein Test wacht darüber (`dateien.test.js`)

## Übertragung zu Netlify

- [x] Richtiges Projekt im neuen Konto, neue Verbindung geprüft
- [x] Alle Dateien übertragen, Ordner und Inhalte verglichen (SHA-256): [DATEIABGLEICH.md](DATEIABGLEICH.md)
- [x] Veröffentlichte Dateien selbst heruntergeladen und verglichen, Unterschiede erklärt
- [~] Einstellungen bei Netlify, die man nicht herunterladen kann (Edge Function), nur über ihr Verhalten geprüft

## Veröffentlichung

- [x] Bau-Einstellungen und Verweise auf Umgebungsvariablen geprüft
- [x] Bau und Veröffentlichung erfolgreich, Adresse erreichbar, alle Dateien und Wege geprüft
- [x] Ohne Freigabe ist alles gesperrt
- [~] Vorschau: bei Netlify mit dem vorhandenen Werkzeug nicht möglich, dafür lokal mit denselben Kopfzeilen und dem echten Zugangsschutz
- [~] Protokoll: Zusammenfassung der Veröffentlichung geprüft; die Zeilen des Bau-Protokolls gibt das Werkzeug nicht heraus

## Prüfung

- [x] Vorhandene Funktionen geprüft, Testplan, Handtests und automatische Tests mit echten Prüfungen
- [x] Kurztest und vollständiger Testlauf auf dem veröffentlichten Stand
- [x] Fehlerbehandlung geprüft: kaputte Daten, voller Speicher, Netzausfall, zwei Fenster, Update mitten im Spiel
- [x] Anleitung zum Selbsttesten; ein Test prüft alle Verweise und Befehle darin
- [ ] **Handtests an echtem iPad und iPhone** ([HANDTESTS.md](HANDTESTS.md)): nur mit deinen Geräten möglich
- [ ] **Treffsicherheit der Kamera am echten Board**: nur mit Board und Darts möglich
- [ ] **Eintrag-Hilfe mit den echten Apps DartCounter und Darts Scorer 180**

## Sicherheit, Leistung, Geräte

- [x] Sicherheitsprüfung, fremde Pakete, keine Geheimnisse in Dateien und Git-Geschichte
- [x] Leistung und Dauerbetrieb gemessen ([LEISTUNG.md](LEISTUNG.md)), auf einem Testrechner
- [x] Bedienhilfen geprüft ([BEDIENHILFEN.md](BEDIENHILFEN.md))
- [~] Browser: Chromium, Edge, Firefox und WebKit unter Linux geprüft; SAFARI_ZEILE

## Zwölf Schlussprüfungen

PRUEFUNGEN

## Urteil

URTEIL
