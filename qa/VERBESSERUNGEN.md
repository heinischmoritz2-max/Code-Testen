# Verbesserungen

Neue Funktionen wurden bei dieser Prüfung bewusst **nicht** eingebaut. Hier steht, was sinnvoll wäre.

## 1. Notwendig (vor dem Alltag am Board)

| Vorschlag | Nutzen | Aufwand |
|---|---|---|
| Handtests A und B an iPad und iPhone ([HANDTESTS.md](HANDTESTS.md)) | Safari am Gerät ist bisher ungeprüft | 15 Minuten, nur mit den Geräten |
| Messung mit mindestens 300 echten Darts ([docs/TESTPLAN.md](../docs/TESTPLAN.md)) | erst danach ist bekannt, wie oft die Kamera richtig liegt | 1–2 Abende |
| Sicherung auf beiden Geräten speichern | Daten liegen nur im Browser des Geräts | 1 Minute je Gerät |

## 2. Empfohlen

| Vorschlag | Nutzen | Risiko, wenn man es lässt |
|---|---|---|
| Erinnerung in der App: „Letzte Sicherung vor … Wochen“ | Daten liegen nur auf dem Gerät, Safari darf sie unter Umständen löschen ([B-16](BEKANNTE-PUNKTE.md)) | Statistik kann verloren gehen |
| Eigener Vermittlungsserver für iPad und iPhone | unabhängig vom öffentlichen Dienst PeerJS | fällt der Dienst aus, lassen sich Geräte nicht neu koppeln |
| `js/app.js` (rund 4.200 Zeilen) schrittweise aufteilen | spätere Änderungen werden einfacher und sicherer | keine Folge für Nutzer |
| Zwei-Faktor-Anmeldung bei Netlify und GitHub | wer in die Konten kommt, kann die App ändern | siehe [SICHERHEIT.md](SICHERHEIT.md) S-11 |
| Dieselbe Fehlermeldung bei unerwartetem Absturz („Bitte neu laden, Spielstand ist gespeichert“) | man weiß, was zu tun ist | Fehler stehen bisher nur im Protokoll des Browsers |

## 3. Wahlweise

| Vorschlag | Nutzen |
|---|---|
| Verbindungsprogramme (PeerJS, QR-Code) erst bei Bedarf laden | spart rund 38 KB beim ersten Start; die Seite lädt aber schon jetzt schnell |
| Programmdateien zu einer zusammenfassen und verkleinern | spart rund 50 KB, dafür ein Bauschritt mehr und der Dateivergleich wird schwerer |
| Netlify-Abzeichen ausblenden (Knopf „Hide this badge“ oder bezahlter Tarif) | danach kann die Inhaltsregel strenger werden (S-09) |

## 4. Nicht empfohlen

| Vorschlag | Warum nicht |
|---|---|
| Punkte ohne Zutun in DartCounter oder Darts Scorer 180 eintragen | von beiden Anbietern ohne Zustimmung untersagt ([docs/INTEGRATION.md](../docs/INTEGRATION.md)); die Eintrag-Hilfe ist der erlaubte Weg |
| Zugangsschutz lockern, damit Google die Seite findet | widerspricht dem Wunsch, dass nur freigegebene Geräte hineinkommen |
| Umstieg auf ein großes Programmiergerüst (React o. Ä.) | viel Umbau, neue Fehler, kein Vorteil beim Spielen |
