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

## Empfehlung je Kameraanzahl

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
