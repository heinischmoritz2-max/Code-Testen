# Prüfung: Zählen und mehrere Kameras (13.12.2026)

Auftrag: zwei Fehler, die eine Freigabe blockieren.
1. Das Zählen ist nicht verlässlich.
2. Das iPad steuert nur eine Kamera.

Gesucht waren die Ursachen, behoben und mit Tests abgesichert. Jeder neue Test wurde **zuerst gegen den alten
Code** (letzter Commit vor dieser Prüfung) ausgeführt und schlug dort fehl.

**Prüfumgebung:** Chromium (Playwright) im Container, Testkameras aus Videodateien, ein nachgebauter USB-Hub
und ein zweiter Browser als iPhone. **Kein echtes iPad, keine echte Kamera, keine echte Scheibe.** Was nur am
Gerät geprüft werden kann, steht unten als „offen“. Den Ablauf dafür beschreibt [SPIELTEST.md](SPIELTEST.md).

## Wo ein Dart entsteht und wo er gezählt wird

```
Kamera (CameraNode, js/camera.js)
  → Meldung {type:'dart', camId, id, tip, detectedAt, …}
     iPhone: über die Gerätekopplung (PeerJS-Datenkanal) → hub → master.onCameraEvent
  → FusionCollector.add (js/fusion.js)      Zeitfenster 0,9 s, eine Meldung je Kamera
  → fuseDetections → master.onFusedDart     Wertung sicher/unsicher, Rollen, „wird gezogen?“
  → master.addDart → master.action({kind:'dart'|'unknown', rid})
  → Spiel (X01Game / AtcGame / CricketGame)  ← EINZIGE Quelle der Wahrheit: game.actions
  → CommitManager (Korrekturfenster) → Schnittstelle/Ansage/Speicherung
```

**Einzige Quelle der Wahrheit** ist die Aktionsliste des Spiels (`game.actions`). Daraus werden Stand,
Aufnahme, Statistik, gespeicherter Spielstand und die Ereignisse der Schnittstelle abgeleitet. Die Liste wird
nur über `master.action()` geändert. Nur im reinen Erkennen-Modus gilt `detectTurn`.

Alle Wege, die `action()` aufrufen:
- Tastenfeld und Antippen
- Kamera (`onFusedDart` → `addDart`)
- Knopf „Weiter“
- automatisches Weiter nach dem Korrekturfenster bzw. nach dem Ziehen (`advanceTurn`)
- Befehl vom iPhone (`cmd:'next'|'undo'`)
- Bluetooth-Taste/Fußpedal
- Online-Gegner (`from:'remote'`)
- Bot

## Bestätigte Ursachen

„Bestätigt“ heißt: im Test nachgestellt, mit dem alten Code falsch, mit dem neuen richtig.

| # | Fehler | Ursache | Korrektur | Nachweis (alter Code → neuer Code) |
|---|---|---|---|---|
| 1 | **Ein Dart wurde doppelt gezählt**, wenn die Meldung des iPhones später als 0,9 s nach der des iPads ankam (WLAN-Verzögerung). | Der Sammler schloss das Zeitfenster und behandelte jede spätere Meldung als neuen Dart. | Der Sammler merkt sich die zuletzt gewerteten Darts. Eine spätere Meldung einer Kamera, die zu diesem Dart noch nichts gemeldet hat, wird ihm zugeordnet (Regel unten). Weicht sie im Ort ab, erscheint ein Hinweis zum Prüfen; es wird nichts geraten. | `test/fusion-sammler.test.js` „Nachweis Fehler“: 2 Darts → 1. Browser `zaehlen-integritaet.cjs`: 3 × T20 (501 → 321) → 1 × T20 |
| 2 | **Doppelt zugestellte Meldung zählte erneut.** | Meldungen hatten keine Kennung. | Jede Meldung trägt eine Kennung (`id`, zufälliger Teil je Seitenaufruf + Zähler). Bereits gesehene Kennungen werden verworfen und im Protokoll vermerkt. | Unit „Dieselbe Meldung doppelt zugestellt → einmal gezählt“, Browser (siehe #1) |
| 3 | **Das Spiel nahm denselben Dart zweimal an**, wenn er mit derselben Kennung (`rid`) erneut kam. | Keine Prüfung im Spiel. | `hasRid()`: `dart()`/`unknownDart()` lehnen eine bekannte `rid` ab – in X01, Around the Clock und Cricket, auch nach Wiederherstellen. | `test/idempotenz.test.js` (10 Tests) |
| 4 | **Doppeltes „Weiter“ übersprang den nächsten Spieler mit 0 Punkten.** Beispiel: Nach dem 3. Dart schaltet die App selbst weiter, der Spieler tippt aus Gewohnheit noch „Weiter“. Ebenso iPhone-Befehl, Fußpedal oder ein Doppeltipp. | Jedes „Weiter“ wurde ausgeführt, auch auf eine leere, gerade erst begonnene Aufnahme. | Ein „Weiter“ innerhalb von 1,5 s nach dem letzten, bei noch leerer Aufnahme, wird ignoriert, mit kurzem Hinweis. Später bleibt eine absichtlich leere Aufnahme möglich. Das automatische Weiter läuft jetzt über denselben Weg. | Browser: Spieler 2 übersprungen → nicht übersprungen; leere Aufnahme nach 1,7 s möglich. Unit `isRepeatedNext` |
| 5 | **Ein Treffer, der vor „Weiter“ erkannt, aber erst danach fertig ausgewertet wurde, zählte für den nächsten Spieler.** | Der Erkennungszeitpunkt wurde nicht mit „Weiter“ verglichen. | Das Ergebnis trägt den frühesten Erkennungszeitpunkt, beim iPhone über den Uhrabgleich umgerechnet. Liegt er vor dem letzten „Weiter“, wird nicht gezählt und ein Hinweis erscheint. | Browser Schritt 6: T20 bei Spieler 2 → nicht gezählt, Hinweis. Unit „Ergebnis trägt den frühesten Erkennungszeitpunkt …“ |
| 6 | **Befehl an eine entfernte oder unbekannte Kamera** legte still einen neuen Eintrag an bzw. wurde als Zusatzgerät behandelt. | `camAct` prüfte die Kennung nicht. | Unbekannte Kennung → klare Meldung „Diese Kamera gibt es nicht mehr – Liste wird neu geladen“, es wird nichts angelegt und keine andere Kamera angesprochen. | `kameraverwaltung.cjs` Teil 13 |
| 7 | **Gerät gibt nur eine Kamera frei: Umschalten A → B ging gar nicht mehr.** | Nach dem Erkennen der Grenze blockierte die Markierung `limit` jeden weiteren Start, auch wenn A schon aus war. | Blockiert wird nur, solange wirklich eine andere Kamera läuft. B wartet („in der Warteschlange“) und startet von selbst, sobald A gestoppt wird. Eine vom Nutzer gestoppte wartende Kamera startet nicht von selbst. | `test/localcams.test.js` (3 neue Tests) |
| 8 | **Falsche Ein-Kamera-Grenze sperrte Mehrkamera-Betrieb dauerhaft.** Schnelles Umschalten oder „Alle trennen“ stoppte A, während B startete. Das wurde als „Gerät gibt nur eine Kamera frei“ gedeutet. | Die Erkennung zählte auch selbst beendete Videospuren als „vom Browser angehalten“. | Spuren, die App oder Nutzer selbst beendet, werden gemerkt (`noteStopped`) und nicht als Grenze gewertet. Das gilt auch für die Kamera des Geräts. | `kameraverwaltung.cjs` Teil 13 (vorher hing A in „Grenze“), Unit „Gerät kann mehrere Kameras: A abschalten, während B gerade startet → KEINE falsche Ein-Kamera-Grenze“ |
| 9 | **Schneller Wurf ging verloren:** Kamera B hatte Dart 1 verpasst und meldete Dart 2 (1,2 s später, anderes Feld). Die Meldung wurde Dart 1 zugeordnet. | Erster Entwurf der Korrektur #1, nur nach Zeit (≤ 1,5 s). Bei der Selbstprüfung gefunden, nicht ausgeliefert. | Regel unten: ohne passenden Ort nur ≤ 0,7 s. | Unit „Schneller Wurf: Kamera A sieht nur Dart 1, Kamera B nur Dart 2 …“ |

**Nachtrag (Bedienung am iPad):**

| # | Fehler | Ursache | Korrektur | Nachweis (alter Code → neuer Code) |
|---|---|---|---|---|
| 10 | **Beim schnellen Tippen traf der zweite Tipp einen anderen Knopf.** Im Gesamtlauf öffnete schnelles A/B-Tippen einmal den Einstellungsdialog (Test brach ab). | Beim Umschalten änderte sich die Karte: Die Faktenliste verlor eine Zeile, „Kamera trennen“ wurde zum längeren „Kamera verbinden“ und brach die Knopfzeile anders um. Gemessen: „Einstellungen“ sprang in der Karte um 25–45 px, der Verbinden-Knopf von neben den Schalter darunter. | Knopfzeile direkt unter Bild und Namen (über Status und Fakten); Knöpfe mit wechselndem Text sind immer so breit wie ihr längster Text; Faktenliste hat in jedem Zustand dieselben Zeilen („–“ für fehlende Werte). | `kameraverwaltung.cjs`: „Schalter und Knöpfe bleiben beim Umschalten an ihrem Platz“ – Stand vor der Prüfung (`89b8072`): Knöpfe verschoben → jetzt identisch; „Schnelles Tippen öffnet keinen anderen Dialog“ |

Bleibt: Erscheint während der Bedienung **oberhalb** der Kameraliste etwas Neues, rutscht die ganze Liste. Das
kann z. B. die Rückfrage „Punkte nicht erkannt“ sein. Chromium gleicht das beim Scrollen aus, Safari
vermutlich nicht (am iPad ungeprüft). Gemessen bei 820 px Breite: +113 px durch die Rückfrage-Leiste.

**Regel „späte Meldung = derselbe Dart“** (`FusionCollector.lateMatch`):
- Die Kamera hat zu diesem Dart noch nichts gemeldet, **und**
  - sie hat ihn ≤ 0,7 s nach dem gewerteten Dart erkannt, **oder**
  - ≤ 1,5 s danach **und** an derselben Stelle (≤ 30 mm), **oder**
  - ihre Uhr ist noch nicht abgeglichen (dann zählt die Ankunftszeit) und die Meldung kam ≤ 1,5 s danach.

Meldungen, die mehr als 6 s vor ihrer Ankunft erkannt wurden (z. B. nach einem Verbindungsabbruch
nachgereicht), werden verworfen und im Protokoll vermerkt.

Begründung für 0,7 s: Eine Kamera wertet nach 3 ruhigen Bildern aus, also ~0,2 s bei 15 Bildern/s. Dieselbe
Landung erkennen zwei Kameras daher im Abstand weniger Bilder. Zwei Würfe eines Spielers liegen deutlich weiter
auseinander.

**Auch verbessert:** Bei den Alle-Aktionen nennt die Meldung jetzt, welche Kameras fehlgeschlagen sind, statt
nur deren Anzahl.

## Geprüft und in Ordnung (kein Fehler gefunden)

- **Doppelte Ereignis-Abonnements:** Alle Ansichten (`master.init`, Kamera- und Zuschauer-Ansicht) sind gegen
  zweimaliges Ausführen geschützt. Es gibt keine `hashchange`/`popstate`-Abonnements. Im Browser geprüft:
  Ansicht 3 × verlassen und wieder geöffnet, danach zählt ein Tipp genau einmal.
- **Neuladen mitten in der Aufnahme:** Stand und Aufnahme bleiben gleich, danach zählt ein Tipp einmal.
- **Befehle mit fester Kennung statt Listenposition:** Nach dem Umsortieren der Karten trifft der Schalter von
  Kamera A nur A. Auch 8 schnelle Tipps abwechselnd auf A und B ergeben je Kamera einen stimmigen Zustand:
  Schalter = Einstellung = tatsächlicher Lauf.
- **A aus → B läuft weiter**, A an / B aus.

## Vermutungen (nicht bestätigt – braucht echte Geräte)

| Vermutung | Warum offen | Wie prüfen |
|---|---|---|
| Safari auf dem iPad gibt mehrere USB-Kameras gleichzeitig frei | Nur am echten iPad prüfbar. Die App erkennt den Fall „nur eine“ und schaltet dann sauber um (#7). | SPIELTEST.md, Teil B2 |
| Wie oft iPhone-Meldungen in der Praxis > 0,9 s verspätet ankommen | Hängt vom WLAN ab und ist nicht gemessen. Die Logik ist bestätigt (#1). | Protokoll „späte Meldung dem letzten Dart zugeordnet“ zählen, SPIELTEST.md A4 |
| Ob doppelte Zustellung über den Datenkanal überhaupt vorkommt | Der Kanal ist „zuverlässig“; denkbar nach Neuverbindung. Der Schutz greift in jedem Fall (#2). | Protokoll „Meldung verworfen (doppelt zugestellt)“ |
| Trefferwerte am echten Board | Erkennungsgenauigkeit ist nur an der Scheibe messbar (Messmodus). | [TESTPLAN.md](TESTPLAN.md) |

## Bekannte Restgrenzen

- **Erste Sekunden nach dem Koppeln** (Uhr des iPhones noch nicht abgeglichen): Die Ankunftszeit zählt. Ein
  Treffer, der vor „Weiter“ erkannt wurde, aber nach „Weiter“ ankommt, wird dann nicht als „vor Weiter“
  erkannt. Der Abgleich läuft alle 4 s.
- **Sehr enge Gruppe, schnell geworfen:** Ein Dart wird übersehen, wenn alle drei Bedingungen zusammenkommen.
  1. Dart 2 landet ≤ 30 mm neben Dart 1 und weniger als 1,5 s danach.
  2. Kamera B hat Dart 1 verpasst.
  3. Nur Kamera B sieht Dart 2.

  Ausgleich: Die Aufnahme zeigt dann 2 statt 3 Darts. Antippen oder Tastenfeld trägt den fehlenden nach.
- **Absichtlich leere Aufnahme direkt nach „Weiter“:** Dafür 1,5 s warten. Ein Hinweis sagt das.

## Geänderte Dateien

- `js/fusion.js`: Sammler mit Kennungen, Uhrabgleich, späten Meldungen, veralteten Meldungen.
- `js/camera.js`: Kennung je Meldung.
- `js/game.js`: `hasRid`, `isRepeatedNext`.
- `js/app.js`: Schutz gegen doppeltes „Weiter“, „vor Weiter erkannt“, unbekannte Kamera-Kennung, Spur der
  Hauptkamera als selbst gestoppt melden.
- `js/localcams.js`: Warteschlange bei Ein-Kamera-Grenze, keine falsche Grenze.
- `js/camcenter.js`, `styles.css`: Fehlschläge mit Namen; Kartenaufbau, bei dem die Knöpfe nicht springen.

Tests:
- `test/fusion-sammler.test.js` (neu, 12)
- `test/idempotenz.test.js` (neu, 10)
- `test/localcams.test.js` (+3)
- `test/e2e/zaehlen-integritaet.cjs` (neu, 12 Prüfungen)
- `test/e2e/kameraverwaltung.cjs` (Teil 13)

## Nachtrag 23.12.2026 – Zwei Modi, Kamera-Kennungen, Zählintegrität

Geprüft beim Umbau auf „Manueller Dartmodus“ / „Kameramodus“:

* **Kameradienste im manuellen Modus:** Vorher startete der Spielbildschirm immer die Kopplung (PeerJS),
  belebte gemerkte USB-Kameras wieder und startete die Kamera dieses Geräts, sobald die Erlaubnis bestand.
  Jetzt bündelt `initCameraServices()` all das und läuft nur im Kameramodus (einmalig, auch nach einem
  späteren Wechsel). Browser-Test: im manuellen Modus 0 × `getUserMedia`, 0 × `enumerateDevices`,
  keine Verbindung nach außen.
* **Wechsel Kamera → manuell:** Kameras dieses Geräts werden angehalten, die Auswahl bleibt gespeichert
  (`LocalCamSet.suspend()`: auch Hub-Ereignisse, Rückkehr in die App und Wiederholungen starten nichts).
  Kamera-Meldungen (`onCameraEvent`, `onFusedDart`) werden im manuellen Modus verworfen – auch verspätete
  von vor dem Wechsel. Unit-Test `localcams.test.js`, Browser-Test `manueller-modus.cjs` (Teil B).
* **Doppelte Tipps:** Das Tastenfeld hört nur auf `click` (ein Tipp = ein Klick, kein zusätzliches
  `touchend`/`pointerup`), `touch-action: manipulation` verhindert Doppeltipp-Zoom. Wiederholtes „Weiter“
  bleibt durch die bestehende 1,5-s-Sperre geschützt. Am echten Gerät noch zu prüfen (SPIELTEST M12).
* **Gleiche Spiel-Logik:** Beide Modi benutzen dieselbe Spiel-Instanz; ein Moduswechsel ändert nur Eingabe
  und Darstellung. Sätze (Sets) sind in `X01Game.winLeg()` ergänzt und mit Rückgängig/Replay getestet.
* **Kamera-Kennungen** (feste IDs, ungültige/entfernte IDs, A/B-Umschalten) unverändert gegenüber dem
  Audit vom 13.12.; die Regression (`kameraverwaltung.cjs`, `usb-hub.cjs`, `mehrere-kameras.cjs`) lief erneut.
