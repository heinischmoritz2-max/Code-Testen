# Mehrere Kameras an einem Gerät (USB-Hub)

Ziel: ein festes System an der Scheibe – Webcams/Actioncams hängen an einem USB-C-Hub, das iPad wird mit
**einem Kabel** angesteckt, alle Kamerabilder werden direkt in DartKamm auf dem iPad ausgewertet. iPad
abziehen → die Kameras warten; wieder anstecken → sie laufen von selbst weiter.

## So funktioniert es

* **Kameraverwaltung → „Weitere Kameras an diesem Gerät“ → „+ Kamera hinzufügen“.** Jede Kamera bekommt
  eine Kachel mit Live-Bild, Status, Auswahlfeld, *Kalibrieren* und *Fokus sperren*.
* **Jede Kamera erkennt selbst** (eigene Erkennung, eigene Kalibrierung, eigene Feinstufe) – genau wie die
  Hauptkamera. Alle Treffer laufen in **dieselbe Auswertung** wie Hauptkamera und gekoppelte Zusatzkameras
  (Mittelung, Mehrheitsentscheid, Achsenschnitt). Ein Dart wird einmal gezählt, nicht einmal pro Kamera.
* Die Live-Bilder gehen wie die anderen Perspektiven an Online-Gegner und Zuschauer-Link.
* Hauptkamera des iPads, USB-Kameras und WLAN-Zusatzkameras (alte iPhones) lassen sich beliebig mischen.

### Wiedererkennen nach Abstecken

Browser vergeben Kameras nach dem Abziehen oft **neue Kennungen**. DartKamm merkt sich deshalb je Platz:

1. die Kennung,
2. den Namen der Kamera und ihre Reihenfolge unter gleichnamigen (z. B. zwei „Logitech C920“).

Beim Wiederanstecken wird zuerst die Kennung gesucht, sonst Name + Reihenfolge. **Fehlt eine Kamera, wird
nicht auf eine andere ausgewichen** (schon gar nicht auf die eingebaute) – der Platz zeigt
„Nicht angeschlossen – wartet auf die Kamera“ und startet, sobald sie wieder da ist (Gerätewechsel-Meldung
des Browsers, zusätzlich alle 5 s nachsehen). Getrennte Kameras melden sich sofort aus der Auswertung ab.

> **Zwei gleiche Webcams:** Bei neuen Kennungen hängt die Zuordnung „links/rechts“ an der Reihenfolge, in
> der der Browser die Kameras meldet. Die ist meist stabil, solange jede Kamera am **selben Hub-Anschluss**
> bleibt – sicher ist sie nicht. Nach dem Wiederanstecken kurz prüfen, ob die Ringe im Bild passen; wenn
> nicht, im Auswahlfeld der Kachel tauschen (die Kalibrierung gehört zum Platz, nicht zur Kamera).

### Beim Öffnen der App

Ist die Kameraerlaubnis schon erteilt, starten alle gemerkten Kameras beim Öffnen von selbst. Sonst
einmal **„Alle Kameras starten“** tippen. Hält iOS die Kameras beim App-Wechsel an und verweigert den
Neustart ohne Tipp, erscheint der Hinweis mit *Kamera wieder starten* – ein Tipp startet Hauptkamera und
USB-Kameras.

## Grenzen – ehrlich

* **Nicht auf einem echten iPad getestet.** Getestet ist alles in Chromium (Desktop) – siehe unten.
  Ob **Safari auf dem iPad mehrere USB-Kameras gleichzeitig** freigibt, ist offen. iPadOS unterstützt
  externe USB-Kameras (UVC) seit iPadOS 17; Safari auf dem iPhone gibt aber traditionell nur **eine**
  Kamera gleichzeitig frei. DartKamm erkennt diesen Fall: Hält der Start einer weiteren Kamera eine
  laufende an, wird die neue wieder gestoppt, die alte neu gestartet und klar gemeldet
  („Dieses Gerät gibt im Browser nur eine Kamera gleichzeitig frei …“). **Umschalten geht trotzdem:**
  Die angetippte Kamera wartet und startet von selbst, sobald die laufende ausgeschaltet wird (A ↔ B).
  Eine wartende Kamera, die man selbst wieder ausschaltet, startet nicht von selbst. Für mehrere
  Kameras gleichzeitig bleibt dann als Weg: weitere Kameras als **Zusatzkamera per WLAN** (z. B. alte iPhones).
  Eine Kamera, die die App oder der Nutzer selbst stoppt (schnelles Umschalten, „Alle trennen“), wird
  **nicht** als Ein-Kamera-Grenze gedeutet. Vor dem 13.12.2026 konnte genau das den Mehrkamera-Betrieb
  fälschlich sperren (siehe [AUDIT-ZAEHLEN-KAMERAS.md](AUDIT-ZAEHLEN-KAMERAS.md)).
* **USB-Bandbreite und Strom:** Mehrere Kameras an einem Hub teilen sich die Bandbreite. Einen
  **USB-3-Hub mit eigenem Netzteil und Ladedurchreichung (PD)** nehmen, damit das iPad über dasselbe
  Kabel lädt. Meldet eine Kamera „belegt oder nicht lesbar“, kann die Bandbreite nicht reichen –
  Auflösung in ⚙︎ auf Full HD stellen oder eine Kamera an einen anderen Anschluss.
* **Autofokus:** Webcams wie die C920 stellen gern auf den Dart scharf und verschieben dadurch das Bild
  minimal. Nach dem Kalibrieren bei leerer Scheibe **„Fokus sperren“** tippen. Ob das klappt, hängt von
  Kamera und Browser ab; die App meldet, was gesperrt wurde.
* **Actioncams:** nur im Webcam-Modus (USB, oft „PC Camera“/„PCCAM“) oder über einen HDMI-Capture-Stick.
  WLAN der Kamera und Bluetooth liefern kein Bild für den Browser (siehe [BLUETOOTH.md](BLUETOOTH.md)).
  Im Webcam-Modus liefern günstige Actioncams oft weniger als die aufgedruckte Auflösung (720p oder
  640×480) – die Kameraliste zeigt die echte Auflösung.

## Weitwinkel/Fischauge (günstige Actioncams)

Ein Fischauge biegt die Scheibe: Ringe und Drähte sind im Bild gekrümmt. Ohne Korrektur liegen die Treffer
dann mehrere Millimeter daneben. **Der Feinabgleich beim Kalibrieren misst das Fischauge selbst** – an den
Kanten von Doppel-, Triple- und Bull-Ringen und den Drähten – und rechnet es danach überall heraus
(Erkennung, Feinstufe, Ringe im Live-Bild, Aufstellungs-Check). Angaben zur Kamera braucht es nicht.

So geht's: Kamera kalibrieren → die vier Punkte auf die Doppelfelder 20, 6, 3, 11 setzen (die Ringe
passen dabei noch nicht, das ist normal) → **Feinabgleich**. Erkennt die App ein Fischauge, steht dort
„Fischauge-Korrektur (stark/mittel/leicht)“ und die Ringe liegen danach auf der gebogenen Scheibe. Die
Korrektur wird mit der Kalibrierung gespeichert (je Kamera) und in der Kameraliste angezeigt.

* Übernommen wird die Korrektur nur, wenn sie die Kanten deutlich besser trifft als ohne – bei geraden
  Objektiven bleibt alles wie bisher.
* Modell: Divisionsmodell mit zwei Werten um die Bildmitte (`js/lens.js`). Bildet ein echtes 150°-Fischauge
  im Bereich der Scheibe auf Bruchteile eines Pixels nach. Bei extremen Objektiven (deutlich über 160°)
  oder schief eingebauter Linse kann es an Grenzen kommen – dann meldet der Feinabgleich „Kanten passen
  nicht sauber zusammen“.
* Scheibe möglichst groß und mittig ins Bild – am Bildrand ist ein Fischauge am ungenauesten und die
  Auflösung pro Millimeter am kleinsten.

| Test | Ergebnis |
|---|---|
| Synthetisches Bild, echtes 150°-Fischauge (Unit `test/lens.test.js`) | Verzeichnung gemessen (k1 −0,56, k2 −0,10), Ringe < 1 px genau, Treffer < 0,8 mm; ohne Korrektur > 6 px daneben |
| Gerades Objektiv | keine Korrektur erfunden |
| Browser, Actioncam-Video 640×480 mit 150°-Fischauge (`test/e2e/fischauge.cjs`) | Fischauge erkannt (k1 −0,55, k2 −0,11), Darts 0,2 / 0,7 / 1,6 mm neben der wahren Stelle, wahrscheinlichste Wertung T20, D12, 25. Ohne Korrektur: 4,5 / 2,8 / 2,4 mm, S20 statt T20 vermutet, Bull unsicher |
| Echte Actioncam | **offen** |

Bei 640×480 bleiben Darts nahe an einem Draht trotzdem oft „unsicher“ (≈ 1 px/mm) – das ist die
Auflösung, nicht das Objektiv. Mehr Kameras oder eine höhere Auflösung helfen dagegen.
* **Leistung:** Jede Kamera hat ihre eigene Erkennung. Auf dem Desktop liefen 3 × 4K gleichzeitig; wie
  viele ein iPad flüssig schafft, ist nicht gemessen. Die Kameraliste zeigt je Kamera die Bilder pro Sekunde.
* Höchstens 6 weitere Kameras.

## Tests

| Was | Wie | Ergebnis |
|---|---|---|
| Zuordnung (Kennung, Name + Reihenfolge, nie doppelt, extern vor eingebaut, Hauptkamera reserviert) | Unit `test/localcams.test.js` | bestanden |
| Hub ab/an mit neuen Kennungen, einzelne Kamera ab, Kalibrierung bleibt, Neuladen | Unit + Browser | bestanden |
| Ein-Kamera-Grenze (auch gegenüber der Hauptkamera, ohne Endlosschleife) | Unit + Browser (nachgestellt) | bestanden |
| 3 Kameras gleichzeitig, gemeinsame Auswertung: T20, D12, 25 = 109, jeder Dart einmal | Browser `test/e2e/usb-hub.cjs` (A: drei nachgebaute USB-Kameras mit demselben Testvideo) | 18/18 |
| 3 getrennte Testkameras gleichzeitig (je 3840×2160) | Browser `test/e2e/usb-hub.cjs` (B) | bestanden |
| iPad + echter USB-Hub + echte Webcams | – | **offen** |

Hinweis zu A: Alle drei nachgebauten Kameras zeigen dasselbe Testvideo. Das prüft die Kette
(drei Erkennungen → eine Wertung), aber keinen Genauigkeitsgewinn durch drei Blickwinkel – den zeigt der
Kamera-Simulator ([MEIN-AUFBAU.md](MEIN-AUFBAU.md)) und später der Messmodus an der echten Scheibe.

### Erster Test am iPad (5 Minuten)

1. Hub mit Netzteil, eine USB-Webcam, iPad anstecken. DartKamm → Hauptgerät → Kameraverwaltung →
   *+ Kamera hinzufügen*. Erscheint ein Bild? → USB-Kameras gehen in Safari.
2. Zweite Webcam anstecken → *+ Kamera hinzufügen*. Laufen **beide** Bilder weiter?
   * ja → mehrere Kameras an einem iPad gehen. Dritte dazu, alle kalibrieren, Messmodus.
   * nein (rote Meldung „nur eine Kamera gleichzeitig“) → USB-Weg auf diesem iPad nicht möglich;
     dann alte iPhones als Zusatzkameras.
3. Hub abziehen, 10 s warten, wieder anstecken: Kommen alle Kameras von selbst wieder, mit passenden Ringen?
