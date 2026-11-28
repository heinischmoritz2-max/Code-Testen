# Testplan: Messung an der echten Scheibe

Bisher wurde DartKamm nur mit **synthetischen Bildern** getestet (gerenderte Scheibe, gezeichnete
Darts). Ob die Erkennung mit echten Steeldarts, echter Sisalscheibe und echtem Licht genau genug
ist, zeigt erst diese Messung. Sie entscheidet auch, ob die Kamera-Komponente nativ (Swift)
gebaut werden muss (siehe [MACHBARKEIT.md](MACHBARKEIT.md), Aufgabe 3).

## Vorbereitung

1. Aufbau wie in der README (Abschnitt 2), Kalibrierung prüfen: Ringe im Kamerabild müssen genau
   auf den Drähten liegen.
2. Optional: *Kameras → Belichtung sperren* tippen (bei leerer Scheibe). Meldet die App
   „nicht erlaubt“, ist das ein Ergebnis für das Protokoll.
3. Tab **Messung** → Bezeichnung eintragen (z. B. „1 Kamera iPad, LED-Ring“) → *Messmodus aktiv*.
4. Spiel starten (501, 1 Spieler genügt).

## Regeln während der Messung (wichtig für korrekte Zahlen)

* **Falsch erkannter Dart:** auf das Dart-Feld tippen → **genau auf die Stelle der Spitze** auf der
  Scheibe in der App tippen. Daraus wird der Spitzenfehler in mm berechnet.
* **Nicht erkannter Dart:** von Hand nachtragen (auf die Scheibe tippen). Zählt als „nicht erkannt“.
* **Dart erkannt, obwohl keiner geworfen wurde:** *Rückgängig*. Zählt als Fehlalarm.
* **„Punkte nicht erkannt“ (gelb):** das richtige Feld auswählen bzw. eintragen, *Daneben / abgeprallt (0)*
  wenn der Dart herausgefallen ist. Die Kennzahl „Vermutung wäre richtig gewesen“ zeigt, ob die
  Sicherheitsschwelle zu vorsichtig ist.
* Für die Messung ist es praktisch, die **Korrekturzeit** in den Einstellungen anzulassen.
* Darts, die die Scheibe verfehlen, nicht nachtragen.

## Messreihen

Jede Reihe mit **mindestens 100 Darts**, insgesamt ≥ 300 Darts pro Kamera-Konfiguration.

| Reihe | Inhalt | Ziel |
|---|---|---|
| A | Normale Würfe auf T20 | Grundgenauigkeit, Draht T20/S20/S1/S5 |
| B | D20, D16, D-Ring allgemein | Doppelring außen, Rand der Scheibe |
| C | Bull und 25 | kleine Felder in der Mitte |
| D | Gruppierungen: 3 Darts bewusst eng nebeneinander | Verdeckung, Überlappung |
| E | Darts direkt an Drähten (gezielt) | Rückfragequote vs. Fehlwertung |
| F | Licht ändern (Deckenlicht an/aus, Tageslicht) | Belichtung |
| G | Darts mit anderen Flights/Farben | Robustheit |
| H | Abpraller provozieren (alte Spitzen, Draht) | Abpraller-Erkennung |
| I | Kamera leicht anstoßen, dann weiterwerfen | Warnung „Kamera verschoben“ |
| J | Reihen A–E mit **zwei Kameras** wiederholen | Nutzen der zweiten Kamera |
| K | Ausbullen: 30 Paare, Abstand beider Darts zur Mitte mit Lineal/Messschieber nachmessen | Stimmt „wer beginnt“? Wie oft „zu knapp“? |

Für Reihe I: Es zählt, ob die Warnung erscheint – danach neu kalibrieren.

## Kennzahlen (zeigt der Tab „Messung“ automatisch)

| Kennzahl | Definition | MVP-Ziel (1 Kamera) | Ziel (2 Kameras) |
|---|---|---|---|
| Erkennungsrate | erkannte / (erkannte + nachgetragene) Darts | ≥ 97 % | ≥ 99 % |
| Feldgenauigkeit (sicher gewertet) | ohne Rückfrage gewertet und richtig | ≥ 97 % | ≥ 99,5 % |
| Falsch, obwohl sicher | Anzahl | so klein wie möglich | 0 pro 300 |
| Rückfragen | Anteil unsicherer Darts | ≤ 15 % | ≤ 5 % |
| … davon doch richtig | zeigt, ob die Schwelle zu vorsichtig ist | – | – |
| Fehlalarme | zurückgenommene Kamera-Darts | ≤ 1 pro 100 Aufnahmen | ≤ 0,5 |
| Median Spitzenfehler | angetippte vs. erkannte Spitze (nur korrigierte Darts) | ≤ 3 mm | ≤ 2 mm |
| Median Latenz | erste Bewegung bis Anzeige | ≤ 1,2 s | ≤ 1,2 s |
| Doppelzählungen | gleicher Dart zweimal | 0 | 0 |

Hinweis zum Spitzenfehler: Er wird nur aus korrigierten Darts berechnet und ist deshalb eher zu
hoch (es sind die schwierigen Fälle). Für eine genauere Messung einzelne Darts bewusst korrigieren
und genau tippen.

## Auswertung

*Messung → Export (JSON)* erzeugt eine Datei mit allen Einzelwerten (Vorhersage, Konfidenz,
Messunsicherheit, Ergebnis, Latenz, Gerät). Diese Datei bitte zurückgeben – daraus werden die
nächsten Verbesserungen abgeleitet (z. B. Schwellen anpassen, typische Fehlerursachen).

**Nicht turniertauglich**, solange diese Messungen nicht die Ziele erreichen – und auch dann nur
für Freizeit- und Privatspiele (siehe Fair-Play-Abschnitt in MACHBARKEIT.md).
