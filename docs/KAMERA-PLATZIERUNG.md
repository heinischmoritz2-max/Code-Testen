# Kamera-Platzierung: Wie viele Kameras, wo aufstellen? (Simulation, Stand 29.11.2026)

Ergebnis des Kamera-Simulators `sim/kamera-simulator.mjs`. **Das ist eine Simulation, keine Messung an einer
echten Scheibe.** Sie zeigt, welche Aufstellung *geometrisch* besser ist. Licht, Schatten, Spiegelungen und
die echte Bildverarbeitung sind nicht enthalten – die echte Erkennungsrate misst der **Messmodus** der App
(jetzt getrennt nach Anzahl aufgestellter Kameras).

## Kurzfassung

| Kameras | Empfehlung | automatisch gewertet | Rückfrage | **falsch gewertet** | nicht gesehen |
|---|---|---|---|---|---|
| 1 | seitlich auf Bullhöhe, ≈ 35° (Alternative bei vielen Anfängern: direkt unter der Scheibe)¹ | 60 % | 37 % | **0,08 %** | 3,6 % |
| 2 | links + rechts auf Bullhöhe, ≈ 35° (Alternative bei vielen Anfängern: unten links + unten rechts)¹ | 60 % | 40 % | **0,02 %** | 0 % |
| 3 | unterer Halbkreis: unten links, direkt unten, unten rechts, ≈ 35°¹ | 63 % | 37 % | **0 %** | 0 % |
| 4 | unterer Halbkreis: links etwas tiefer, 2 × unten, rechts etwas tiefer, ≈ 35°¹ | 66 % | 34 % | **0 %** | 0 % |
| 5 | unterer Halbkreis, alle unter Bullhöhe, ≈ 35°¹ | 68 % | 32 % | **0 %** | 0 % |
| 6 | unterer Halbkreis von links bis rechts, ≈ 45°¹ | 68 % | 32 % | **0 %** | 0 % |

¹ Alle Zeilen aus der Simulation mit Werfer und Fehlwürfen (Abschnitt „2, 3 und 4 Kameras mit Fehlwürfen“ unten). Die früheren
  Empfehlungen für 3 und 4 Kameras hatten eine Kamera **über** der Scheibe – dort treffen Fehlwürfe am häufigsten
  (3 Kameras oben/unten links/unten rechts: ≈ 13 Treffer je 10.000 Darts, Anfänger ≈ 35).

* **Mindestens 2 Kameras.** Mit einer Kamera bleibt ein Restrisiko von etwa 1 Fehlwertung pro 1000 Darts.
  Ursache (im Simulator nachgewiesen): eine verdeckte Spitze, die die Erkennung nicht als verdeckt bemerkt.
  Wird jede verdeckte Spitze bemerkt, sinkt der Wert auf 0,007 %. Eine zweite Kamera fängt genau diese Fälle ab.
* **3–4 Kameras sind der beste Kompromiss.** Ab 5 Kameras steigt der Anteil automatisch gewerteter Darts
  nur noch um 1–2 Prozentpunkte.
* **Blickwinkel 35–45° zur Senkrechten der Scheibe** (≈ 65 cm Abstand, ≈ 37–46 cm seitlich, ≈ 46–53 cm vor
  der Scheibe). Frontal (< 25°) verdecken die Darts ihre Spitze selbst – eine einzelne Kamera sieht dann
  jeden 4. Dart nicht. Flach (> 65°) ist die Scheibe zu stark gestaucht → mehr Rückfragen.
* Die App zeigt die Empfehlung im Tab **Kameras → „Wo stelle ich die Kameras hin?“** und nach dem
  Kalibrieren den **tatsächlichen Blickwinkel** jeder Kamera (Aufstellungs-Check).

## Was simuliert wird

* **Scheibe** in Standardmaßen, **Darts** als Zylinder: Spitze (0–30 mm, Ø 2,2 mm), Barrel (30–78 mm, Ø 7,2 mm),
  Schaft (78–112 mm), Flight (112–150 mm, als Ø 22 mm). Steckwinkel zufällig: Flight im Mittel 10° höher als
  die Spitze (± 6°), seitlich ± 7°.
* **Würfe aus virtuellen Spielen** (501 gegen Bots „Hobby“, „Vereinsspieler“, „Profi“): Die Darts gruppieren
  sich wie bei echten Spielern um T20 usw. und bleiben bis zum Ziehen stecken – frühere Darts verdecken spätere.
* **Kameras** als Lochkamera, 1920 × 1080 px, 62° Bildwinkel (iPhone/iPad 1×), auf die Scheibenmitte
  gerichtet, so nah, dass die ganze Scheibe ins Bild passt, und seitlich mindestens 28 cm von der Mitte
  entfernt (außerhalb der Wurfbahn).
* **Erkennung pro Kamera:** Ist die Spitze verdeckt (eigener Barrel/Flight oder andere Darts)? Dann misst
  die Kamera das sichtbare Ende. Pixelrauschen 0,8 px. 80 % der verdeckten Spitzen werden als verdeckt
  gemeldet (Annahme). Unter 25 % sichtbarer Dartlänge meldet die Kamera nichts.
* **Kalibrierung wie von Hand:** Jeder der vier Kalibrierpunkte liegt zufällig ± 1,5 px daneben; die Messung
  läuft über die daraus berechnete Homographie – wie in der App. Alle 120 Darts neue Kalibrierung
  (= viele verschiedene Aufbauten).
* **Wertung mit dem echten Code der App** (`js/fusion.js`): Mehrheit, Achsenschnitt, Draht-Abstand,
  Rückfrage statt Raten.

## Was die Simulation an der App verbessert hat

1. **Mehr Kameras machten vorher mehr Rückfragen statt weniger.** Bei 1,5 px Kalibrierfehler: 6 Kameras
   46 % automatisch gewertet, 1 Kamera 58 %. Ursache: Die Unsicherheit wurde aus dem *größten* Abstand zweier
   Kameras bestimmt, und *jede* Kamera musste dasselbe Feld sehen – beides wird mit jeder zusätzlichen
   Kamera strenger. Jetzt: Standardfehler des Mittelwerts (sinkt mit der Zahl der Kameras); ab drei einigen
   Kameras entscheidet der Draht-Abstand des Mittelwerts. Bei genau 2 Kameras ist alles wie vorher.
   Ergebnis: 6 Kameras 67 % (statt 46 %), Fehlwertungen weiterhin 0 %.
2. **Richtwerte für den Aufstellungs-Check** (gut: 28–55°, schlecht: < 20° oder > 70°).
3. Geprüft und **nicht** geändert: Die Unsicherheit aus der ungünstigsten statt der mittleren Bildrichtung zu
   berechnen, senkt Fehlwertungen kaum (0,20 → 0,15 % bei 70°), kostet aber ≈ 10 % mehr Rückfragen.

## Tabelle: gleichmäßig verteilte Kameras, gemittelt über 4 Drehungen (6000 Darts, 1,5 px Kalibrierfehler)

| Kameras | 25° | 35° | 45° | 55° | 65° | 75° |
|---|---|---|---|---|---|---|
| 1 | 45,2 % (25,5 % nicht gesehen) | 52,0 % (14 % n. g.) | **57,2 %** | 56,5 % | 53,5 % | 44,6 % |
| 2 | 59,1 % | **59,0 %** | 58,0 % | 55,3 % | 50,3 % | 40,3 % |
| 3 | 60,4 % | **61,6 %** | 61,5 % | 59,0 % | 53,9 % | 43,7 % |
| 4 | 63,7 % | **64,7 %** | 64,0 % | 62,2 % | 57,7 % | 47,8 % |
| 5 | 65,7 % | **66,5 %** | 66,3 % | 64,2 % | 59,6 % | 51,2 % |
| 6 | 66,8 % | **67,5 %** | 67,0 % | 64,9 % | 60,8 % | 52,8 % |

(Werte = automatisch richtig gewertet; Fehlwertungen ab 2 Kameras ≤ 0,04 %, ab 3 Kameras ≤ 0,01 %.)

## Warum so viele Rückfragen (≈ 35 %)?

Die Bots zielen wie echte Spieler auf T20 – das Triple ist nur 8 mm breit. DartKamm wertet nur, wenn die
Spitze mindestens *2 × Messunsicherheit + 1 mm* vom nächsten Draht entfernt ist („nie raten“). Bei ≈ 2 px/mm
liegt diese Grenze bei rund 2,5 mm – ein großer Teil des Triples ist damit „zu nah am Draht“. Mehr Auflösung
(näher heran) und mehr Kameras senken die Unsicherheit und damit die Rückfragen. Die Sicherheitsgrenze selbst
wurde bewusst **nicht** gelockert: Wie groß die Messfehler an einer echten Scheibe sind, muss erst gemessen
werden.

## Mit Werfer an der Abwurflinie (sim/spieler-szene.mjs)

Wer von vorne wirft, steht immer zwischen Scheibe und einer Frontalkamera. Die Szene setzt deshalb einen Werfer
(ca. 1,76 m, Körper, Kopf, Wurfarm beim Abwurf) an die Oche (2,37 m) und prüft jede Kamera gegen:

* **Wurfbahn** – Kegel von der Hand bis 24 cm um das Bull, plus 8 cm Abstand → dort darf keine Kamera stehen,
* **Platz des Werfers** – bis 70 cm seitlich der Mitte, unter 2,1 m Höhe, zwischen 1,65 m und 2,8 m vor der Scheibe,
* **Verdeckung** – der Werfer darf höchstens 2 % der Scheibe verdecken, und zwar bei **allen 4 Werfern**
  (Rechtshänder mittig, 25 cm links, 25 cm rechts, Linkshänder),
* ganze Scheibe im Bild, Kamera unter der Decke (2,5 m).

Ergebnis (6000 Darts je Aufstellung, über alle 4 Werfer gemittelt, 1,5 px Kalibrierfehler):

| Aufstellung | möglich? | richtig | falsch |
|---|---|---|---|
| frontal hinter dem Werfer, Augenhöhe, 3 m | nein – Werfer verdeckt bis 40 % | (20 %) | (0,3 %) |
| frontal zwischen Werfer und Scheibe | nein – in der Wurfbahn | – | – |
| frontal über dem Kopf (2,3 m hoch) | ja | 16 % | 0,6 % |
| frontal an der Decke, 1,5 m vor der Scheibe | ja | 30 % | 0,1 % |
| 1 Kamera oben, sehr flach (≈ 70°, am Lichtring) | ja | 64 % | 0,2 % |
| 2 Kameras nah, 35° schräg, links + rechts | ja | 58 % | 0 % |
| 3 Kameras nah, 35° schräg | ja | 62 % | 0 % |
| 4 / 5 / 6 Kameras nah, 35° schräg | ja | 64 / 66 / 68 % | 0 % |
| 2 seitlich + 1 über dem Kopf | ja | 39 % | 0 % |

Folgerungen: Frontal ist entweder blockiert oder zu weit weg und zu flach. Nah (60–70 cm) und schräg (35–45°)
rund um die Scheibe stört der Werfer nie. Eine ungenaue Zusatzkamera (frontal, weit weg) **verschlechtert** das
Ergebnis, weil ihre Abweichung die Unsicherheit der Mittelung erhöht und mehr Darts nachgefragt werden.

```bash
node sim/spieler-szene.mjs --darts 6000 --map 600 --json ergebnis.json   # alle Aufstellungen + Positions-Karten
```

## 2, 3 und 4 Kameras mit Fehlwürfen (sim/fehlwurf.mjs)

Der Spieler trifft nicht immer. Würfe von 4 Spielstärken (Streuung wie die Bots: Anfänger 28 mm … Profi 6 mm)
plus **Ausrutscher** (Annahme, nicht gemessen: Anfänger 4 %, Hobby 1,5 %, Verein 0,5 %, Profi 0,1 % der Darts mit
20 cm Streuung). Darts neben dem Doppelring stecken im Zahlenring, im Auffangring (Ø 72 cm) oder im Schrank und
müssen als 0 zählen; der Auswertebereich der App (24 cm um das Bull) ist berücksichtigt. Zusätzlich: Wie oft trifft
ein Fehlwurf auf seiner Flugbahn (Bogen) eine Kamera (Telefon + Halter, 10 cm Radius)? Gerechnet mit 400.000 Würfen.

Getestet: 2 Kameras in 8 Anordnungen, 3 Kameras in 6, 4 Kameras in 6 Anordnungen, je 5 Winkel (25–65°) × 4 Abstände
(nah, 0,8 m, 1 m, 1,5 m), 4000 Darts je Aufstellung, die besten 8 je Anzahl mit 16.000 Darts nachgerechnet:

| Aufstellung | richtig (alle Darts) | falsch | Kamera-Treffer je 10.000 Darts (Anfänger / Profi) |
|---|---|---|---|
| 2 × links + rechts, 35°, nah | 62,3 % | 0,02 % | 3,1 (8,2 / 0,2) |
| 2 × unten links + unten rechts, 35°, nah | 60,4 % | 0,02 % | 0,8 (2,5 / 0) |
| 2 × rechts + oben, 45°, nah | 62,3 % | 0 % | 7,5 (20,1 / 0,8) |
| 3 × unterer Halbkreis (unten links, unten, unten rechts), 35°, nah | 65,3 % | 0 % | 1,8 (5,1 / 0) |
| 3 × dasselbe mit 45° | 63,6 % | 0 % | 0,7 (1,7 / 0) |
| 3 × links, rechts, unten, 35°, nah | 65,9 % | 0 % | 3,6 (9,7 / 0,2) |
| 3 × oben, unten links, unten rechts (alte Empfehlung), 35°, nah | 62,2 % | 0 % | 12,9 (35,1 / 1,2) |
| 4 × unterer Halbkreis, 35°, nah | 67,5 % | 0 % | 2,5 (6,6 / 0,1) |
| 4 × unterer Halbkreis, 45°, nah | 65,6 % | 0 % | 0,9 (2,8 / 0) |
| 4 × links, rechts, unten links, unten rechts, 35°, nah | 67,9 % | 0 % | 3,9 (10,7 / 0,2) |
| 4 × X (alle diagonal, alte Empfehlung), 35°, nah | 66,8 % | 0 % | 11,4 (29,7 / 0,7) |
| 4 × je 2 links und rechts, 45°, nah | 66,7 % | 0 % | 2,0 (5,4 / 0,1) |
| 4 × je 2 links und rechts, 35°, nah | 67,9 % | 0 % | 7,0 (17,3 / 0,2) |
| 4 × je 2 links und rechts, 45°, 0,8 m | 63,7 % | 0 % | 0,3 (0,7 / 0,1) |

Folgerungen: Fehlwürfe stören die Wertung kaum – 82–86 % werden automatisch als 0 gezählt, der Rest nachgefragt,
als Feld gewertet höchstens 0,02 %. Das eigentliche Risiko ist mechanisch: nahe, flache Kameras (25–35°) und
Kameras **über** der Scheibe (Darts fliegen im Bogen) werden von Fehlwürfen getroffen. Etwas steiler (45°) oder
etwas weiter weg (0,8 m) senkt das Risiko deutlich bei wenigen Prozent weniger automatischer Wertung.

### Alle Anordnungen im Vergleich (1–6 Kameras, beste Einstellung je Anordnung)

| Kameras | Anordnung | beste Einstellung | richtig | falsch | Treffer je 10.000 (Anfänger) |
|---|---|---|---|---|---|
| 1 | rechts | 35°, nah | 62,2 % | 0,07 % | 1,7 (4,7) |
| 1 | links | 45°, nah | 60,8 % | 0,09 % | 0,5 (1,1) |
| 1 | unten | 35°, nah | 60,7 % | 0,09 % | 0,5 (1,5) |
| 1 | unten rechts | 35°, nah | 58,3 % | 0,12 % | 0,5 (1,6) |
| 1 | oben | 55°, nah | 65,8 % | 0,12 % | 6,1 (16,4) |
| 5 | unterer Halbkreis (links bis rechts) | 45°, nah | 68,1 % | 0 % | 1,6 (4,3) |
| 5 | unterer Halbkreis, alle unter Bullhöhe | 35°, nah | 69,3 % | 0 % | 2,9 (8,0) |
| 5 | je 2 links und rechts + 1 unten | 45°, nah | 68,3 % | 0 % | 2,4 (6,3) |
| 5 | gleichmäßig, eine oben | 45°, 0,8 m | 64,0 % | 0 % | 1,2 (3,4) |
| 5 | gleichmäßig, eine unten | 45°, 0,8 m | 64,7 % | 0 % | 1,0 (2,3) |
| 6 | unterer Halbkreis (links bis rechts) | 45°, nah | 69,2 % | 0 % | 1,9 (5,4) |
| 6 | je 2 links und rechts + 2 unten | 45°, nah | 69,4 % | 0 % | 2,5 (7,1) |
| 6 | je 3 links und rechts | 45°, nah | 69,6 % | 0 % | 3,8 (9,8) |
| 6 | gleichmäßig, eine oben | 45°, 0,8 m | 65,5 % | 0 % | 1,4 (3,8) |
| 6 | gleichmäßig, links und rechts | 45°, 0,8 m | 65,6 % | 0 % | 1,2 (2,7) |

Für 2–4 Kameras stehen die Anordnungen in der Tabelle oben (2: 8 Anordnungen, 3 und 4: je 6).
Mit 1 Kamera bleibt immer ein Restrisiko falscher Wertung (0,07–0,12 %); Kameras über der Scheibe werden
in jeder Kameraanzahl am häufigsten von Fehlwürfen getroffen.

```bash
node sim/fehlwurf.mjs --darts 4000 --final 16000 --json ergebnis.json                 # 2, 3, 4 Kameras
node sim/fehlwurf.mjs --counts 1,5,6 --darts 4000 --final 16000 --json ergebnis156.json
```

## Nachrechnen

```bash
node sim/kamera-simulator.mjs --table --darts 6000 --seed 2 --calib 1.5   # Tabelle oben
node sim/kamera-simulator.mjs --darts 6000 --seed 1 --calib 1.5           # Suche nach der besten Aufstellung je Anzahl
```
