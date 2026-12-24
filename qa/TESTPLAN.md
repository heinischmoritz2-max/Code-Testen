# Testplan

## Ziel

Nachweisen, dass DartKamm nach dem Umzug vollständig ist, richtig zählt, geschützt ist und sich wieder herstellen lässt.

## Was wird womit geprüft

| Bereich | Automatisch | Von Hand |
|---|---|---|
| Regeln und Rechnen (alle 9 Spiele, Legs, Sätze, Checkout-Wege, Average) | `unit` mit zweiter Auswertung (`gegenrechner.test.js`), `manueller-modus`, `weitere-spiele`, `around-the-clock`, `cricket-heatmap-sicherung`, `checkout-trainer-verlauf` | H10–H19 |
| Eingabe, Rückgängig, Korrigieren, Neuladen | `tastenfeld`, `zaehlen-integritaet`, `timer-streifen`, `seite-bleibt-stehen` | H11, H14, H16 |
| Erkennung per Kamera | `normal`, `schwierig`, `bulloff`, `weiter-vor-ziehen`, `mehrere-kameras-*`, `fischauge` (gezeichnete Videos) | H30–H33, docs/TESTPLAN.md |
| Kameras verwalten, USB, Bluetooth | `kameraverwaltung`, `usb-hub`, `bluetooth-ui`, `hintergrund`, `live-video` | H33, H34, docs/SPIELTEST.md |
| Verbindung zwischen Geräten | `netz-ausfall`, `online-zufall`, `live-video`, `unit` | H33 |
| Schnittstelle, Eintrag-Hilfe | `uebertragung-bestaetigung`, `eintrag-hilfe`, `userscript` | H40, H41 |
| Zugang und Sicherheit | `zugang`, `sicherheit`, `scripts/pruefe-live.mjs` | H01–H03 |
| Beschädigte und alte Daten, Sicherung | `kaputte-daten`, `cricket-heatmap-sicherung`, `unit` | H05, H50 |
| Voller Speicher, zwei offene Fenster | `speicher` | – |
| Update auf eine neue Version und zurück, mitten im Spiel | `aktualisierung` | – |
| Wahllose Tipps auf alles | `zufallstippen` | – |
| Darstellung | `darstellung` (13 Größen, beide Modi), `geraeteprofile` (Fingertipps auf 22 nachgestellten Geräten, auch mit Safari-Leiste und Netlifys Abzeichen) | H15 |
| Bedienhilfen | `bedienhilfen` | H22, VoiceOver |
| Leistung und Dauerlast | `dauerlast`, Lighthouse | – |
| Andere Browser | `andere-browser.cjs`, `DARTKAMM_BROWSER=…` | H01–H22 in Safari |
| Früher gefundene Fehler | `kontrolle-fehler` | – |
| Dateien vollständig | `unit` (`dateien.test.js`), `scripts/pruefe-live.mjs`, `scripts/dateiabgleich.mjs` | – |

Einzelne Tests mit Erklärung: `npm run test:alles -- liste`. Anleitung: [TESTANLEITUNG.md](TESTANLEITUNG.md).

## Wann ist bestanden?

- Automatisch: alle Tests grün, kein Skriptfehler, jeder Test hat mindestens eine echte Prüfung ausgeführt.
- Sicherheit: kein offener Punkt der Stufe kritisch oder hoch.
- Veröffentlichung: jede Datei gleich, ohne Freigabe alles gesperrt.
- Von Hand: H01–H22 an iPad und iPhone ohne Fehler. **Das steht noch aus.**

## Taugen die Tests etwas?

Drei Gegenproben an einer Kopie des Projekts:

1. **13 grobe Fehler** absichtlich eingebaut (falsches Überwerfen, Punkte doppelt gezählt, Schutz abgeschaltet …): alle 13 erkannt.
   Beim ersten Durchgang waren es 12; der Test für Kameradaten wurde deshalb verbessert.
2. **328 Mini-Fehler** in den Rechen-Modulen, je einer (zum Beispiel „größer“ statt „größer oder gleich“): Die Rechen-Tests erkannten
   zuerst 203, nach 26 zusätzlichen Tests (`testluecken.test.js`) und dem Gegenrechner **279 (85 %)**. Die übrigen 49 wurden
   einzeln durchgesehen: gleichwertige Schreibweisen, Schutzabfragen gegen unmögliche Eingaben und Grenzwerte der
   Kamera-Auswertung, die sich um einen Hauch verschieben. Ein falsches Spielergebnis war nicht dabei.
   Beim Zugangsschutz: 50 von 60 erkannt, keiner der übrigen öffnet die App für Fremde.
3. **Gegenrechner** (`gegenrechner.test.js`): Eine zweite, unabhängig geschriebene Auswertung aller Spielregeln läuft mit zufälligen
   Spielen, Rückgängig und Korrekturen mit. 34 000 Spiele, keine Abweichung. Dazu alle Checkout-Wege von 1 bis 185, durch reines Ausprobieren nachgerechnet. Eingebaute Regelfehler schlagen dort an.

## Testdaten

Erfundene Namen, vom Computer gezeichnete Videos mit festen Startwerten (immer gleich), ein eigener Test-Schlüssel und ein leerer
Browser je Test. Echte Spielerdaten werden nicht verwendet.
