# Browser und Geräte

Stand 24.12.2026. „Geprüft“ heißt: automatisch gestartet und bedient. Ein echtes iPad oder iPhone war **nicht** dabei.

## Browser

| Browser | Version | Was lief | Ergebnis |
|---|---|---|---|
| Chromium (Technik von Chrome, Edge, Brave) | 158 | alle Tests | bestanden |
| Microsoft Edge | 155 | alle Tests (Stand v39), Spielerwechsel (v40) | bestanden |
| Firefox | 153 ESR | 16 Kernprüfungen (seit v40) | 16 von 16 |
| WebKitGTK (Technik von Safari, aber unter Linux) | 2.52.6 | 16 Kernprüfungen (seit v40) | 16 von 16 |
| Safari auf dem Mac (Rechner bei GitHub) | 27.2 | 13 Kernprüfungen (Stand v39, ohne Spielerwechsel) | 13 von 13 |
| Safari im iPad-Simulator (iPad Pro 11) | 18.5 | 7 der 13 Prüfungen, dann Abbruch | Start und Schnittstelle bestanden, 5 **nicht bestanden**: einzelne Tipps kamen nicht an. Ursache **offen** (App oder Fernsteuerung) |
| Safari im iPhone-Simulator (iPhone 16 Pro) | 18.5 | 7 der 13 Prüfungen, dann Abbruch | Start, erste Aufnahme und Schnittstelle bestanden, 4 **nicht bestanden**, gleiche Ursache **offen** |
| Safari auf echtem iPad und iPhone | – | – | **nicht geprüft**, dafür [HANDTESTS.md](HANDTESTS.md) |

**Die 13 Kernprüfungen:** Start, ein Spiel über 301 mit Überwerfen, Rückgängig, Neuladen und Checkout 121, Schnittstelle, 57 Ansichten
und Dialoge ohne seitliches Rollen, Kamerabild kommt an der Erkennung an, Start ohne Internet, keine Skriptfehler, kein Verstoß gegen
die Sicherheitsregel.

**Drei weitere seit v40:** Einblendung beim Spielerwechsel mit richtigem Namen, Tasten währenddessen gesperrt, Ausblenden mit Unschärfe
und danach der nächste Spieler.

**WebKitGTK ist nicht Safari.** Es benutzt dieselbe Technik für Seitenaufbau und Skripte, aber andere Kamera-, Ton- und Bedienteile.
Die Kamera war in allen Browsern ein künstliches Bild.

Die Safari-Prüfung läuft bei GitHub (`.github/workflows/safari.yml`) auf geliehenen Macs. Die sind oft ausgebucht; dann bricht GitHub nach
15 Minuten ab. Ob im Simulator schnelle Tipps verloren gehen, misst `test/e2e/tipp-probe.cjs`: in der App und zum Vergleich auf einer leeren
Seite. In Firefox und WebKitGTK kommt bis zu einem Tipp alle 100 ms jeder an. Man kann die Prüfung dort jederzeit neu starten: Actions → Safari → „Run workflow“.

## Bildschirme und Geräteprofile

Nachgestellt in Chromium mit Größe, Pixeldichte, Berührung und Browserkennung des Geräts (`geraeteprofile.cjs`): in jedem Profil ein Spiel
mit echten Fingertipps, alle Zahlentasten mindestens 44 Punkte groß, nichts seitlich verschiebbar, „Weiter“ nicht unter Netlifys Abzeichen.

| Gruppe | Profile | Ergebnis |
|---|---|---|
| iPad | Mini, 11. Generation, Pro 11, je hoch und quer | bestanden |
| iPhone | SE (hoch und quer), 15 (hoch und quer), 15 Pro Max | bestanden; SE und 15 quer nach Korrektur der Tastenbreite |
| Android | Pixel 7, Galaxy S24, Galaxy Tab S9 hoch und quer | bestanden |
| iPad quer mit Safari-Leiste | Mini, 11. Generation, Pro 11 | bestanden |
| Computer | 1280 × 720, Full HD, WQHD | bestanden |

Dazu prüft `darstellung.cjs` 13 Größen von 320 × 800 bis 1366 × 1024 in beiden Modi mit allen Spielen und Dialogen: nichts abgeschnitten,
nichts übereinander, auch mit Netlifys Abzeichen.

## Was je Browser fehlt

| Funktion | Safari (iPad, iPhone, Mac) | Chrome, Edge | Firefox |
|---|---|---|---|
| Zählen, Spiele, Statistik, ohne Internet | ja | ja | ja |
| Kamera | ja, nur über https | ja | ja |
| GoPro über Bluetooth steuern | nein, Vorgabe von Apple | ja | nein |
| Bildschirm bleibt an | ab iOS 16.4, vom Home-Bildschirm ab 18.4 | ja | ab Version 126 |
| Auf den Home-Bildschirm | ja (Teilen → Zum Home-Bildschirm) | ja | nur Android |
