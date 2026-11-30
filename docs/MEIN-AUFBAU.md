# Kamera-Platzierung für den eigenen Aufbau (Simulation, Stand 29.11.2026)

Nachbau aus Fotos des Aufbaus (`sim/mein-raum.mjs`), getestet mit Werfer, Fehlwürfen von 4 Spielstärken und dem
Trefferrisiko für die Kameras. 730 Aufstellungen für 1–6 Kameras: alle Anordnungen rund um die Scheibe
(5 Winkel × 4 Abstände) und Plätze, die es nur in diesem Raum gibt (auf dem Regal, an der rechten Wand, am Balken,
an der Platte). Je 4000 Darts, die besten nochmals mit 16.000 Darts.

## Der Raum (aus den Fotos geschätzt, ±5–10 cm)

* Scheibe One80 Gladiator III, Bull 1,73 m; Auffangring Ø ≈ 70 cm; Scheibe ≈ 5 cm vor einer Holzplatte (≈ 97 × 91 cm).
* Die Platte hängt an einer Schiene **vor einer Tür** (vermutlich verschiebbar).
* Regal ≈ 43 cm unter dem Bull, ≈ 28 cm tief, ≈ 103 cm breit; Dart-Ständer links darauf.
* Rechte Wand ≈ 88 cm rechts vom Bull, mit Tür nahe der Ecke (geht laut Fotos vermutlich vom Dartraum weg auf).
* Balken über der Scheibe (Unterkante ≈ 2,45 m), Dachschräge fällt links ab.
* Großer Schrank links an der Scheibenwand (Angabe): rechte Seite 70–100 cm vom Bull, ≈ 40 cm tief, ≈ 1,5 m hoch.
  Gerechnet mit 85 cm; mit 70 und 100 cm geprüft: keine Empfehlung ändert sich, die empfohlenen linken Kameras
  bleiben mindestens ≈ 25 cm vom Schrank entfernt (bei 70 cm fällt nur „4 × je 2 links und rechts, 65°, 0,8 m“ weg).
* Nicht aus den Fotos ablesbar: Abstand zur Abwurflinie (angenommen 2,37 m).

## Empfehlung mit echten Halterungen (sim/halterungen.mjs)

Kameras nur dort, wo man sie befestigen kann: Holzplatte (Vorderseite, Kanten), Regal (Vorderkante, Oberseite),
Balken, Schrank (Seite, Oberseite, Vorderseite), Tür rechts (Türblatt, Rahmen), rechte Wand, Tür hinter der Platte.
1761 Stellen (Punkte im Raster × Halter direkt ≈ 5 cm / 15 cm / Arm 30 cm), jede mit Werfer (eigene Wurfbahn je
Position) und Fehlwürfen bewertet; Kombinationen für 2–6 Kameras per Strahlsuche aus den besten 30 Stellen, die besten
3 je Anzahl mit 16.000 Darts nachgerechnet.

| Kameras | Halterungen (Klemme an der Regal-Vorderkante, Lage vom Bull aus) | richtig | falsch | Treffer je 10.000 (Anfänger) |
|---|---|---|---|---|
| 1 | 20 cm rechts, Arm 30 cm | 61,7 % | 0,07 % | 0,6 (1,3) |
| 2 | 17 cm links + 20 cm rechts, je Arm 30 cm | 62,4 % | 0,01 % | 1,7 (4,3) |
| 3 | 40 cm links (Arm 30) + 20 cm rechts (Arm 30) + 28 cm rechts (Halter 15 cm) | 63,9 % | 0,01 % | 0,9 (1,9) |
| 4 | wie 3 + 5 cm rechts direkt an der Kante | 65,7 % | 0,01 % | 1,1 (2,4) |
| 5 | wie 4 + 17 cm links (Arm 30) | 68,0 % | 0 % | 2,1 (5,3) |
| 6 | 5 an der Regalkante + 1 an der Holzplatte oben links (37 cm links, 37 cm über dem Bull, Arm 30 cm) | 68,2 % | 0 % | 2,0 (4,5) |

Arm 30 cm = schräg nach vorn-oben: die Kamera sitzt ≈ 15 cm über der Regaloberkante (≈ 1,45 m hoch) und ≈ 49 cm vor
der Scheibe. Halter 15 cm: ≈ 1,37 m hoch, 36 cm vor. Direkt: ≈ 1,32 m hoch, 27 cm vor.

Beste Stelle je Fläche (eine Kamera allein): Regal-Vorderkante 61 %, Holzplatte vorn 63 % (aber nur über der Scheibe,
4,5 Treffer je 10.000), Tür rechts 54 % (bewegt sich beim Öffnen), Balken vorn 49 %, Türrahmen 47 %, rechte Wand 45 %,
Schrank 36–45 %, Plattenkanten 33–40 %, Regal-Oberseite 25 % (zu nah), unter dem Regal 0 von 147 möglich.

## Empfehlung je Kameraanzahl (frei im Raum, ohne Halterung – überholt)

Positionen vom Bull aus; „vor der Scheibe“ = Abstand von der Scheibenfläche. Alle Kameras auf die Scheibenmitte richten.

| Kameras | Anordnung | Positionen | richtig | falsch | Treffer je 10.000 Darts (Anfänger) |
|---|---|---|---|---|---|
| 1 | unten, 35° | 36 cm unter dem Bull, 52 cm vor der Scheibe (1,37 m hoch) | 60,7 % | 0,09 % | 0,5 (1,5) |
| 2 | unten links + unten rechts, 35° | je 27 cm links/rechts, 27 cm unter dem Bull, 54 cm vor (1,46 m) | 60,4 % | 0,02 % | 0,8 (2,5) |
| 3 | unterer Halbkreis, 35° | 33 cm links + 19 cm unter (1,54 m); 36 cm unter (1,37 m); 33 cm rechts + 19 cm unter (1,54 m); 52–55 cm vor | 65,3 % | 0 % | 1,8 (5,1) |
| 4 | unterer Halbkreis, 45° | 44 cm links/rechts + 16 cm unter (1,57 m); 15 cm links/rechts + 41 cm unter (1,32 m); 43–47 cm vor | 65,6 % | 0 % | 0,9 (2,8) |
| 5 | unterer Halbkreis (alle unter Bullhöhe), 45° | wie 4, plus eine direkt unten (41 cm unter dem Bull, 41 cm vor) | 67,6 % | 0 % | 1,0 (2,8) |
| 6 | unterer Halbkreis (links bis rechts), 35°, 0,8 m | auf Bullhöhe 46 cm links/rechts; 37 cm links/rechts + 27 cm unter; 14 cm links/rechts + 44 cm unter; alle 66 cm vor | 68,2 % | 0 % | 0,8 (2,3) |

Befestigung: jeweils mit einem Arm an der Regalkante (≈ 20–40 cm, bei 6 Kameras 43–60 cm). Kameras an Platte oder
Regal wandern mit, wenn die Platte verschoben wird, und bleiben kalibriert.

## Was in diesem Raum nicht geht

* **Handy auf dem Regal:** zu nah – die Scheibe passt nicht ganz ins Bild (1×-Kamera, 62°).
* **Unter dem Regal / tief und nah davor:** das Regal verdeckt die Scheibe.
* **Rechts weiter als ≈ 80 cm vom Bull:** dort ist die Wand. Nah (≈ 65 cm) passt jede Anordnung, ab 1 m Abstand nicht mehr.
* **Über der Scheibe / am Balken / an der Plattenoberkante:** möglich, aber dort treffen Fehlwürfe am häufigsten
  (z. B. 1 Kamera oben: ≈ 6 Treffer je 10.000 Darts, Anfänger ≈ 16).

## Rangfolge

richtig gezählt − 25 × falsch − 0,5 × nicht gesehen − **1 × Treffer je 10.000 Darts** − 1,5 je Kamera auf einem
Stativ. Liegt eine einfach zu montierende Aufstellung (alle Arme ≤ 40 cm) höchstens 1,5 Punkte hinter der besten,
wird sie empfohlen (betrifft 1 Kamera: „rechts, 35°“ wäre 1,4 % besser erkannt, braucht aber einen 52-cm-Arm und wird
3-mal so oft getroffen; und 4 Kameras: 35° statt 45° wäre 1,9 % besser, aber 3-mal so oft getroffen).

```bash
node sim/mein-raum.mjs --counts 1,2,3,4,5,6 --darts 4000 --final 16000 --json ergebnis.json
```

Modell, keine Messung am echten Board. Mit gemessenen Maßen (Abstand zur Wand rechts, Regaltiefe, Abwurflinie)
lässt sich das Ergebnis genauer rechnen.

## Stellen im Raum – welche eignen sich? (je 1 Kamera allein, 8000–16.000 Darts)

| Stelle | Eignung | Erkennung | Treffer je 10.000 (Anfänger) |
|---|---|---|---|
| Regalkante vorn, Klemmarm 20–40 cm (unten / unten links / unten rechts) | sehr gut | 60,7 % | 0,5 (1,5) |
| Plattenkante seitlich, Arm ≈ 36 cm (62°) | gut | 55,5 % | 0,1 (0,3) |
| Seitlich auf Bullhöhe, Arm ≈ 50 cm (35°) | gut, langer Arm | 62,2 % | 1,7 (4,7) |
| Über der Scheibe (Arm an der Plattenoberkante) | nicht empfohlen | 65,8 % | 6,1 (16,4) |
| Rechte Wand | wenig geeignet | 46–47 % | 0 |
| Schrank oben, Arm 30 cm nach vorn (Schrankseite 70 / 85 / 100 cm) | wenig geeignet | 49 / 43 / 39 % | 0 |
| Schrank oben, Handy steht oder Mini-Stativ | ungeeignet | 25–41 % | 0 |
| Schrank-Seite als Halter (Kamera ≈ 56 cm links, 30 cm vor) | möglich | 55,3 % | 0,1 (0,2) |
| Am Balken | ungeeignet | 41,7 % | 0,05 |
| Auf dem Regal (Handy steht) | ungeeignet | Scheibe nicht ganz im Bild | – |
| Stativ auf dem Boden (z. B. unten, 1 m vor) | möglich | 50,8 % | 0 |

Vom Schrank aus sieht die Kamera die Scheibe zu flach (53–76°). In Kombination verschlechtert er das Ergebnis
(2 Kameras mit einer auf dem Schrank: 45–54 % statt 60 % mit „unten links + unten rechts“).

```bash
node -e "import('./sim/mein-raum.mjs').then((m) => m.evaluateSets([['Schrank oben, Arm 30 cm nach vorn'], ['Arm unten 35°']]))"
```

## Strategien mit Halterungen (sim/halterungen.mjs, Phase 2)

Neue Flächen aus den Fotos: Holzleiste (Regalhöhe) und Alu-Schiene (oben) an der linken Wand. Halter: direkt, 15 cm, Arm 30 cm, langer Arm 45 cm – senkrecht oder schräg zur Scheibe. Halter, die durch Regal, Platte, Ständer, Balken oder Schrank gehen müssten, sind ausgeschlossen. 3811 Stellen einzeln geprüft (1200 Darts), je Strategie Kombinationen per Strahlsuche, die besten 2 mit 16.000 Darts nachgerechnet. Werte: automatisch richtig (Kamera-Treffer je 10.000 Darts).

| Strategie | 1 | 2 | 3 | 4 | 5 | 6 |
|---|---|---|---|---|---|---|
| Nur Regalkante | 61,7 % (0,3) | 61,4 % (1,1) | 65,1 % (1,6) | 67,0 % (1,7) | 68,7 % (2,3) | 69,4 % (1,9) |
| Regal + Holzplatte | 61,9 % (0,4) | 61,6 % (1,0) | 65,5 % (1,1) | 67,5 % (1,3) | 68,9 % (2,0) | 70,2 % (2,5) |
| Regal + Tür rechts | 62,2 % (0,7) | 61,3 % (0,9) | 65,0 % (1,4) | 67,2 % (1,7) | 69,0 % (2,2) | 70,1 % (2,3) |
| Regal + Schrank / Wand links | 59,0 % (0,5) | 60,2 % (0,8) | 65,4 % (1,6) | 67,3 % (2,1) | 68,1 % (2,1) | 69,0 % (1,9) |
| Regal + Balken | 65,0 % (4,3) | 62,1 % (4,6) | 63,4 % (1,7) | 66,6 % (2,6) | 66,5 % (1,2) | 68,1 % (1,6) |
| Ohne Platte und Regal (nur Schrank, Türen, Balken, Wand) | 62,2 % (0,7) | 59,6 % (2,7) | 63,7 % (4,2) | 65,5 % (3,2) | 68,1 % (3,6) | 69,2 % (3,8) |
| Freie Wahl aller Flächen | 61,9 % (0,4) | 61,6 % (1,0) | 65,3 % (1,0) | 67,5 % (1,3) | 69,0 % (2,1) | 70,0 % (3,1) |

Alle Strategien außer „nur Raum“ liegen je Kameraanzahl innerhalb von ≈ 1–3 Prozentpunkten – die Wahl der Halterung kann sich nach dem Aufbau richten. „Nur Raum“ (Schrank, Türen, Balken, Wand) erreicht ähnliche Erkennung, wird aber öfter getroffen, und Kameras am Türblatt müssen nach dem Öffnen neu kalibriert werden.

### Schrank + Decke (2 Kameras)

Decke (flach, ≈ 2,9 m – geschätzt) und Dachschräge links als Befestigung mit Deckenstange 30 / 60 / 100 cm.

| Variante | Kamera 1 | Kamera 2 | richtig | Treffer je 10.000 |
|---|---|---|---|---|
| A | Dachschräge links (≈ 1,4 m links vom Bull), Stange 100 cm schräg zur Scheibe → Kamera 43 cm links, 11 cm über dem Bull, 43 cm vor (1,84 m) | Schrank rechte Seite (≈ 1,40 m hoch), Arm 45 cm schräg zur Scheibe → Kamera 44 cm links, 17 cm unter dem Bull, 37 cm vor (1,56 m) | 60,1 % | 0,9 |
| B | Decke 50 cm rechts vom Bull, 55 cm vor der Wand, Stange 100 cm senkrecht → Kamera auf ≈ 1,90 m | wie A | 58,8 % | 0,8 |

Zum Vergleich mit 2 Kameras: Regal + Holzplatte 61,6 %, nur Regalkante 61,4 %, Regal + Schrank 60,2 %. Variante B sieht von beiden
Seiten (robuster, wenn sich Darts gegenseitig verdecken), Unterschied zu A im Rahmen des Zufalls. Nicht mittig über der Scheibe:
dort bis 1,3 Treffer je 10.000. Stangenlänge so wählen, dass die Kamera ≈ 1,85–1,90 m hoch hängt (Deckenhöhe messen). Beide
Kameras sind am Raum befestigt – die Platte sollte nicht schwingen, sonst meldet die App „Kamera verschoben“.

## Ohne Halter und Arme (direkt an Decke, Schrank, Wand, Tür)

Kamera klebt oder schraubt direkt an der Fläche (Handymitte ≈ 5 cm davor, an der Decke ≈ 8 cm darunter) oder steht
oben auf dem Schrank. Gleiche Simulation wie oben (`node sim/halterungen.mjs --phase strategy --strategy d-…`,
Strategien `DIRECT_STRATEGIES`), nachgerechnet mit 16.000 Darts. Anteil automatisch richtig gezählt:

| Kameras | nur Schrank | nur Decke | nur Wand / Türrahmen rechts | Schrank + Decke | Decke + Türrahmen |
|---|---|---|---|---|---|
| 1 | 37,5 % | 40,4 % | 45,8 % | – | – |
| 2 | 33,8 % | 41,6 % | 44,9 % | 40,6 % | 43,8 % |
| 3 | 40,0 % | 47,7 % | 51,0 % | 45,9 % | 49,7 % |
| 4 | 42,7 % | 51,2 % | 55,0 % | 50,2 % | 54,4 % |
| 6 | 46,1 % | 57,3 % | 60,3 % | 56,3 % | 58,7 % |

Falsch gezählt überall ≤ 0,1 %, Kamera-Treffer praktisch 0.

- **Schrank direkt** sieht die Scheibe unter ≈ 70° (fast von der Seite) – schlechteste Fläche.
- **Decke direkt** (2,82 m hoch, 85–100 cm vor der Scheibe, Blick ≈ 48–52° von oben) geht gut und ist aus dem Weg.
- **Türrahmen rechts** (83 cm rechts vom Bull, 90 cm vor der Scheibe, 1,6–1,8 m hoch, ≈ 43°) ist die beste Einzelstelle.
- Mit Halter/Arm sind es bei 2 Kameras 59–62 % – ohne Halter verliert man ≈ 15 Prozentpunkte.
- Bei manchen Flächen sind 2 Kameras nicht besser als 1 – vermutlich, weil sich zwei fast gleich blickende Kameras bei knappen
  Darts öfter widersprechen und die App dann nachfragt statt zu raten (nicht einzeln nachgeprüft).

## Einzeltest: 1 iPhone an der Decke, hochkant, 1× oder Weitwinkel

Ein iPhone hängt mit Halter 12,5 cm unter der Decke (≈ 2,77 m), 494 Stellen der Decke im Raster abgetastet, die besten
mit 16.000 Darts nachgerechnet (Werfer, Wurfbahnen, Fehlwürfe wie oben).

| Variante | richtig | falsch | beste Stelle |
|---|---|---|---|
| Querformat, 1× | 41,8 % | 0,05 % | 5 cm rechts vom Bull, 93 cm vor der Scheibe, Blick 49° |
| Hochkant, 1× | 41,8 % | 0,05 % | gleich |
| Hochkant, Weitwinkel 0,5× | 23,6 % | 0,09 % | 25 cm links, 85 cm vor der Scheibe, Blick 52° |
| Hochkant, Weitwinkel, Bild weicher (Annahme) | 21,2 % | 0,77 % | 50 cm rechts, 108 cm vor der Scheibe |
| Querformat, Weitwinkel 0,5× | 23,6 % | 0,09 % | wie hochkant |

- Hoch- oder Querformat ist egal: gleiche Bildpunkte je mm auf der Scheibe, nur der Ausschnitt ist gedreht. Auf dem Kopf
  ebenso – bei der Kalibrierung die Punkte dorthin ziehen, wo D20/6/3/11 im Bild liegen („Punkte drehen ⟳“).
- Weitwinkel halbiert die Auflösung auf der Scheibe (≈ 0,4 statt 0,9 im Modell) und bringt an der Decke nichts:
  Mit 1× passt die Scheibe dort schon fast überall ganz ins Bild (475 von 494 Stellen).

## Wie kommt man auf 85 % und mehr?

„Richtig“ heißt hier: ohne Rückfrage automatisch richtig gezählt. Falsch gezählt wird schon heute fast nichts
(≤ 0,03 %) – der Rest sind Rückfragen. Die stammen vor allem von der Sicherheitsregel der App (`js/fusion.js`):
ein Dart zählt nur automatisch, wenn er mindestens 2 × Messfehler + 1 mm vom nächsten Draht entfernt ist.

Beste gefundene Aufbauten, nachgerechnet mit 6.000 Darts (Werfer, Fehlwürfe wie oben):

| Änderung | Schrank + Decke (2) | bestes mit 4 (Regal + Platte) |
|---|---|---|
| heute (Full HD, Kalibrierung von Hand) | 58,7 % | 67,3 % |
| Kalibrierung genauer (0,5 px statt 1,5 px) | 63,3 % | 70,8 % |
| Dartspitze schärfer erkannt (0,4 px, App-Mindestfehler 0,8 px) | 63,7 % | 69,8 % |
| 4K-Bild für die Feinstufe | 70,9 % | 75,2 % |
| 4K + genaue Kalibrierung + schärfere Spitze | 77,1 % | 79,5 % |
| … und Drahtregel 1,5 × Fehler + 0,5 mm | **85,8 %** | **88,1 %** |
| heutige Technik, nur Drahtregel 1 × Fehler + 0,5 mm | 77,6 % | 83,3 % |

Mit 6 Kameras an den besten Stellen sind es heute 70 % – die Platzierung allein reicht nicht für 85 %.
Im Modell bleibt „falsch“ auch mit lockerer Regel bei ≈ 0,02 %. Das Modell kennt aber Licht, Schatten,
Linsenverzeichnung und eine wackelnde Platte nicht. Die Regel darf deshalb nur so weit gelockert werden, wie
Messungen am echten Board (Messmodus) es erlauben.

## Umgesetzt: 4K, Feinabgleich, einstellbare Drahtregel – und 3 Kameras

Die drei Hebel aus dem Abschnitt oben sind jetzt in der App:

* **4K-Feinstufe** (`js/camera.js`): Kamera mit bis zu 3840×2160, die Feinstufe liest nur das Rechteck um die Scheibe.
* **Feinabgleich der Kalibrierung** (`js/calibrefine.js`): richtet die 4 Punkte an bis zu 800 Ring- und
  Segmentkanten aus. Synthetische Tests: Startfehler 2–4 mm → Rest ≈ 0,5 px (4K-Browser-Test: 8,1 px → 0,8 px).
* **Drahtregel streng/mittel/locker** (`js/fusion.js`, Auswertung im Messmodus `js/measure.js`).

**Empfohlener Aufbau mit 3 Kameras** – die 2-Kamera-Anleitung (Decke rechts + Schrank) plus:

* Kamera 3 an der **Holzplatte rechts**: Halter 45 cm rechts vom Bull auf Bullhöhe, Arm 45 cm gerade nach vorn
  → Kamera 45 cm rechts, 1,73 m hoch, 40 cm vor der Scheibe (Blick 48°). Bewegt sich mit der Platte mit.

Nachgerechnet mit 12.000 Darts (4K, Kalibrierung mit Feinabgleich ≈ 0,5 px):

| Drahtregel | 2 Kameras (Anleitung) | 3 Kameras (Anleitung + Platte) |
|---|---|---|
| streng | 72,8 % | 75,5 % |
| mittel | 82,1 % | 84,5 % |
| locker | 84,7 % | 86,6 % |

Falsch gezählt im Modell ≤ 0,01 %, Kamera-Treffer ≈ 0,7 je 10.000 Darts. Alle anderen 3-Kamera-Aufbauten im Raum
(Regal, Tür, Balken, Schrank, Decke) liegen mit den neuen Einstellungen innerhalb von ±1 Punkt.
**85 % gibt es also mit 3 Kameras nur mit „locker“ (bzw. knapp mit „mittel“)** – und nur, wenn der Messmodus am
echten Board bestätigt, dass dabei nichts falsch gezählt wird. Den größten Teil des Gewinns bringen die
App-Änderungen, die dritte Kamera ≈ 2–3 Punkte (und Reserve, wenn eine Kamera verdeckt ist).
