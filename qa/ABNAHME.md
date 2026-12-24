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
- [x] Kurztest auf der veröffentlichten Seite, vollständiger Testlauf lokal mit denselben Dateien
- [x] Fehlerbehandlung geprüft: kaputte Daten, voller Speicher, Netzausfall, zwei Fenster, Update mitten im Spiel
- [x] Anleitung zum Selbsttesten; ein Test prüft alle Verweise und Befehle darin
- [ ] **Handtests an echtem iPad und iPhone** ([HANDTESTS.md](HANDTESTS.md)): nur mit deinen Geräten möglich
- [ ] **Treffsicherheit der Kamera am echten Board**: nur mit Board und Darts möglich
- [ ] **Eintrag-Hilfe mit den echten Apps DartCounter und Darts Scorer 180**

## Sicherheit, Leistung, Geräte

- [x] Sicherheitsprüfung, fremde Pakete, keine Geheimnisse in Dateien und Git-Geschichte
- [x] Leistung und Dauerbetrieb gemessen ([LEISTUNG.md](LEISTUNG.md)), auf einem Testrechner
- [x] Bedienhilfen geprüft ([BEDIENHILFEN.md](BEDIENHILFEN.md))
- [~] Browser: Chromium, Edge, Firefox und WebKit unter Linux geprüft; Safari auf dem Mac 13 von 13; in den Simulatoren für iPad und iPhone gehen Tipps verloren, Ursache offen, siehe [B-17](BEKANNTE-PUNKTE.md) (Einzelheiten: [BROWSER-GERAETE.md](BROWSER-GERAETE.md))

## Zwölf Schlussprüfungen

Jede Prüfung wurde auf dem veröffentlichten Stand v39 durchgeführt (24.12.2026, 03:30 bis 04:10 UTC), soweit nicht anders vermerkt.

| Nr | Prüfung | Was gemacht wurde | Ergebnis |
|---|---|---|---|
| 1 | Quelltext vollständig | Dateiliste neu erzeugt, Pflichtdateien und Offline-Liste per Test verglichen (`dateien.test.js`), alle Programmänderungen seit Beginn noch einmal gelesen | in Ordnung |
| 2 | Sicherung | Archiv ausgepackt und mit den Prüfsummen vom Beginn verglichen, Git-Sicherung geöffnet | 176 von 176 Dateien gleich |
| 3 | Übertragung | nach jeder der drei Veröffentlichungen alle Dateien heruntergeladen, SHA-256 verglichen | jedes Mal 77 von 77 gleich |
| 4 | Einstellungen | Bau-Befehl, Ausgabeordner, Kopfzeilen, Edge Function, einzige Umgebungsvariable `DARTKAMM_ZUGANG_SECRET` geprüft | in Ordnung |
| 5 | Bau | zweimal hintereinander und einmal aus einem frischen Klon gebaut | dreimal dieselbe Prüfsumme |
| 6 | Veröffentlichung | Zustand bei Netlify „ready“, 3 Kopfzeilen-Regeln, 1 Edge Function; 81 von 81 Adressen ohne Freigabe gesperrt; Bilder in iPhone- und iPad-Größe angesehen | in Ordnung |
| 7 | Funktionen | Rauchtest auf der echten Seite: Start, 501, Rückgängig, Neuladen, Offline-Start; echte Sicherung lokal geladen | 9 von 9, Sicherung vollständig |
| 8 | Automatische Tests | vollständiges Paket in Chromium und in Edge | je 42 von 42 Tests, 1156 Einzelprüfungen |
| 9 | Sicherheit und Leistung | `npm audit` dreimal 0 Lücken, kein Schlüssel in Dateien oder Git-Geschichte, Lighthouse wiederholt | in Ordnung, Werte unverändert gut |
| 10 | Rückschritte | 411 alte Rechen-Tests (Stand vor der Prüfung) gegen die neue App; Zwillings-Vergleich alt gegen neu ([TESTPLAN.md](TESTPLAN.md)) | 411 bestanden; 51 von 51 vergleichbaren Läufen gleich |
| 11 | Unterlagen | Test für alle Verweise, Dateinamen und Befehle; Zahlen gegen die Protokolle verglichen | in Ordnung |
| 12 | Letzte Freigabe | noch einmal gezielt gesucht: Datenverlust, Absturz, falsche Wertung, offene Seite, unvollständige Übertragung, langsamer als vorher | zwei Fehler gefunden und behoben (Abzeichen über „Weiter“, abgewiesener Online-Gegner), danach nichts mehr |

**Eine Person, zwölf Durchgänge:** Alle Prüfungen hat Claude gemacht, nacheinander und mit jeweils anderer Methode. Ein zweites, unabhängiges
Team war nicht beteiligt.

## Zweite vollständige Prüfung (24.12.2026, 08:40–09:00 Uhr UTC)

Gleicher Stand der App (v39), alles noch einmal von vorn:

| Prüfung | Ergebnis |
|---|---|
| Veröffentlichte Seite: Dateien, Zugangsschutz, Rauchtest | 77 von 77 gleich, 81 von 81 Adressen zu, 9 von 9 |
| Alle Tests in Chromium | 42 von 42 (1156 Einzelprüfungen) |
| Alle Tests in Edge | 41 von 42 im ersten Lauf, der letzte nach Korrektur des Tests bestanden (siehe unten) |
| Firefox und WebKitGTK: Kernprüfungen, Tipp-Probe | je 13 von 13, je 5 von 5 |
| Schnelles Tippen (21 Tipps alle 400 bis 60 ms) auf nachgestelltem iPhone 15 und iPad Pro 11 in Chromium | 24 von 24 Läufen, kein Tipp verloren |
| Zufallstippen mit neuen Startzahlen, allein und online | 10 und 5 Läufe ohne Fehler |
| Pakete mit bekannten Lücken, Geheimnisse im Projekt | 0 und 0 |
| Frischer Bau aus einer neuen Kopie | gleiche Prüfsumme |
| Safari im iPad- und iPhone-Simulator, Vergleichsprobe zu B-17 | **nicht gelaufen:** bis 10:12 Uhr UTC sechsmal angefragt, kein Mac frei |

**Gefunden:** Der Bedienhilfen-Test hielt die gewünschte blasse Anzeige der letzten zwei Runden bei bestimmten Einträgen für einen Fehler. Das
lag am Test, nicht an der App. Er entscheidet jetzt am Element selbst. Gegenprobe: gleiche Lage nachgestellt (alt: Fehler, neu: bestanden),
ein absichtlich eingebauter Kontrastfehler wird weiter gefunden.

## Spielerwechsel im manuellen Modus (v41, 24.12.2026)

Neu: Nach dem letzten Dart steht 0,95 s der Name des nächsten Spielers im Bild, solange nimmt die App keine Eingabe an.

| Prüfung | Ergebnis |
|---|---|
| Vollständiges Paket in Chromium | 44 von 44 (1262 Einzelprüfungen) |
| Eigener Test `spielerwechsel` in Chromium und Edge | je 81 von 81 |
| Wahllose Eingaben gegen eine zweite, unabhängige Rechnung (`spielerwechsel-zufall`), Chromium und Edge | je 13 von 13; vorab mit 120 weiteren Zufallsspielen (rund 30 000 Ereignisse) keine Abweichung |
| Unit-Tests | 477 von 477 |
| Firefox und WebKitGTK: Kernprüfungen mit Spielerwechsel | je 16 von 16 |
| Absichtlich eingebaute Fehler | 27 von 27 bemerkt, einer davon erst nach einem zusätzlichen Test |
| Bilder in sieben Bildschirmgrößen angesehen | Name mittig und vollständig |
| Echtes iPad und iPhone | **nicht geprüft**, dafür Handtest H23 in [HANDTESTS.md](HANDTESTS.md) |

**Nachtrag v42 (gleicher Tag):** Der Name bleibt länger voll stehen und verschwimmt dabei schon, statt gleich auszublenden. Dauer und Sperre
unverändert. Vollständiges Paket 44 von 44 (1263 Einzelprüfungen), Firefox und WebKitGTK je 16 von 16, Ablauf Bild für Bild angesehen.

## Ausbullen: Der Gewinner steht vorne (v43, 24.12.2026)

Nach dem Ausbullen rückt der Gewinner auf den ersten Platz, die übrigen Spieler folgen in der gewohnten Wurffolge. Die Aufstellung unter
„Neues Spiel“, „Reihenfolge wie oben“ und „Zufällig“ bleiben unverändert. Neuer Browser-Test `ausbullen-reihenfolge` (36 Prüfungen); ohne
die Änderung schlagen 19 davon an. Vollständiges Paket 45 von 45 (1299 Einzelprüfungen). Echtes iPad und iPhone: **nicht geprüft**.

## Hauptgeräte und Freigabe-Passwörter (v44, 24.12.2026)

Ein Hauptgerät erstellt in der App kurze Passwörter, mit denen sich andere Geräte unter `/freigabe` selbst freischalten. Die Hauptadresse
allein zeigt weiter nur „Seite nicht gefunden“. Geprüft: vollständiges Paket 45 von 45 (1321 Einzelprüfungen), davon 48 allein
zum Zugang; Eingabeseite zusätzlich in WebKitGTK (6 von 6); Skript gegen die nachgebaute Seite. Nach dem
Veröffentlichen einmal ganz an der echten Seite durchgespielt (14 von 14): erstellen, eingeben, zweites Mal abgelehnt, abmelden.
Echtes iPad und iPhone: **nicht geprüft**, dafür Handtest H24 in [HANDTESTS.md](HANDTESTS.md).

## Urteil

| Teil | Stand |
|---|---|
| Umzug zu Netlify, Dateien, Zugangsschutz | **abgeschlossen und geprüft** |
| Automatische Tests, Sicherheit, Leistung am Rechner, Unterlagen, Rückfallweg | **abgeschlossen und geprüft** |
| Zurückgehen auf eine frühere Veröffentlichung | vorbereitet, an der echten Seite bewusst nicht ausprobiert |
| Verhalten auf echtem iPad und iPhone | **nicht geprüft**, braucht deine Geräte: [HANDTESTS.md](HANDTESTS.md) |
| Treffsicherheit am echten Board | **nicht geprüft**, braucht Board und Darts |

Damit gilt insgesamt: **abgeschlossen, aber nicht vollständig geprüft.** Kritische Fehler sind keine bekannt. Zwei Punkte, die hoch sein
können, sind offen: B-01 (wie genau die Kamera am echten Board trifft) und B-17 (verlorene Tipps im iPad- und iPhone-Simulator).
