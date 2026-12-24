# Externe Dart-Apps, Hintergrundbetrieb und Live-Video (Stand 23.12.2026)

Abschnitte 1, 3, 5, 7, 8 und 10 sind auf dem Stand der neuen Punkteübertragung (23.12.2026), der Rest stammt vom 29.11.2026.
Grundsatz: Nichts wird als fertig bezeichnet, was nicht mit der echten Ziel-App getestet wurde.

## Kurzfassung

1. **DartCounter und Darts Scorer 180 bekommen die Punkte nicht automatisch – beide Anbieter erlauben das
   ohne schriftliche Zustimmung nicht** (Bedingungen im Original gelesen am 23.12.2026, Abschnitt 3).
   Stattdessen gibt es die **Eintrag-Hilfe**: DartKamm zählt, zeigt groß die Zahl zum Eintippen und den Rest,
   der danach dort stehen muss. Weicht er ab, hält sie an, nennt die wahrscheinliche Ursache und führt zurück
   auf gleichen Stand. Das geht auch, wenn der Gegner in der anderen App spielt.
2. **Kamera im Hintergrund auf dem iPad ist mit der Web-App unmöglich.** Safari hält die Kamera an, sobald
   die Seite nicht sichtbar ist. Eine native App dürfte die Kamera nur *sichtbar* im Multitasking (Split View,
   Stage Manager) nutzen – nicht unsichtbar im Hintergrund. DartKamm erkennt das und zeigt
   „Hintergrundbetrieb eingeschränkt“.
3. **Was funktioniert (lokal getestet):** automatische Übertragung an eigene oder erlaubte Programme mit
   Bestätigung, fester Reihenfolge, Wiederholung, Schutz vor Doppelzählung, Korrekturen, Rücknahmen und Abgleich –
   auch über Verbindungsabbruch und Neustart hinweg; Live-Video mit **beiden Perspektiven** an den
   Online-Gegner; **Zuschauer-Link** für einen Gegner, der in einer anderen App spielt; Video und Spielstand
   zeitlich abgestimmt; fünf getrennte Statusanzeigen.
4. **Nicht getestet (keine Möglichkeit in der Entwicklungsumgebung):** echte iPads/iPhones, echte Scheibe,
   Verbindungen über das Internet (TURN), die Apps DartCounter und Darts Scorer 180 selbst.

## 1. Bestandsaufnahme (Aufgabe A)

| Funktion | Status | Ursache / Voraussetzung | Nächster Schritt |
|---|---|---|---|
| Dart-Erkennung per Kamera | **teilweise** – funktioniert mit simulierten Kamerabildern | an echter Scheibe nicht gemessen | Messmodus an der echten Scheibe (docs/TESTPLAN.md) |
| Punkteberechnung (X01, Cricket, Around the Clock) | **funktioniert** | Unit- und Browser-Tests | – |
| **DartCounter**, automatisch eintragen | **vom Anbieter ohne Zustimmung untersagt** | Nutzungsbedingungen „Data Usage“; Auto-Scoring nur mit Target Omni | Anfrage senden: [PARTNERANFRAGE.md](PARTNERANFRAGE.md) |
| **DartCounter**, Eintrag-Hilfe | **umgesetzt, nicht an der echten App geprüft** | braucht keinen Zugriff auf DartCounter | Spieltest Teil E ([SPIELTEST.md](SPIELTEST.md)) |
| **Darts Scorer 180**, automatisch eintragen | **vom Anbieter ohne Zustimmung untersagt** | Nutzungsbedingungen §§ 11, 14, 15; § 13 sieht Anbindungen für Auto-Scoring ausdrücklich vor | Anfrage senden (Appitized GmbH) |
| **Darts Scorer 180**, Eintrag-Hilfe | **umgesetzt, nicht an der echten App geprüft** | wie oben | Spieltest Teil E |
| Simulierte Werte / Testdaten im Produktcode? | **keine** | Testdoppel gibt es nur in `test/` und sind dort benannt („TESTDOUBLE“, „TESTEMPFÄNGER“) | – |
| Eigene Schnittstelle mit Bestätigung | **funktioniert (lokal)** | mit Testempfänger über die echte Bridge getestet, nicht mit einem fremden Programm | eigenes Scoreboard/Plattform anbinden (docs/API.md) |
| Userscript für eigene Web-Seiten | **funktioniert (lokal)** | nur eigene Seiten; auf DartCounter/Darts-Scorer-Seiten gesperrt | – |
| Kamera im Hintergrund (iPad, Safari) | **nicht möglich** | Safari/WebKit hält die Kamera bei unsichtbarer Seite an | Hinweis in der App (umgesetzt); native Split-View-Variante prüfen (siehe 2) |
| Live-Video an Online-Gegner, 2 Perspektiven | **funktioniert (lokal)** | lokaler Verbindungsserver, simulierte Kameras; Internet/TURN nicht getestet | Test über zwei Internetanschlüsse |
| Zuschauer-Link (Gegner ohne DartKamm) | **funktioniert (lokal)** | wie oben | wie oben |
| Video **in** DartCounter / Darts Scorer 180 | **nicht möglich** | keine Schnittstelle für fremde Videoquellen bekannt | – |

## 2. Gewünschter Ablauf und iPadOS (Aufgabe B)

**Gewünscht:** DartKamm starten → DartCounter öffnen → DartKamm erkennt im Hintergrund weiter und trägt
automatisch ein. **Das geht so nicht**, aus zwei voneinander unabhängigen Gründen:

### a) Kamera im Hintergrund

| Aussage | Beleg | Sicherheit |
|---|---|---|
| Safari auf iOS/iPadOS schaltet die Kamera einer Seite stumm, sobald sie nicht sichtbar ist; es gibt kein Web-API, das die Aufnahme im Hintergrund erhält | WebKit-Verhalten seit 2017, mehrere Entwicklerberichte (Quellen unten) | hoch (übereinstimmend) |
| Nach längerer Zeit im Hintergrund kann iOS einen automatischen Neustart der Kamera ohne Antippen verweigern (`NotAllowedError`) | Entwicklerbericht (2026), Hypothese des Autors | mittel – **in der App abgesichert**: dann erscheint „Kamera wieder starten“ |
| Native Apps: Kamera im Multitasking (Split View, Slide Over, Stage Manager) ab iPadOS 16 über `isMultitaskingCameraAccessEnabled`; Unterstützung hängt vom Gerät ab | Apple WWDC22, Entwicklerforum | hoch |
| Echter Hintergrund (App unsichtbar) nur für Videotelefonie-Apps (Hintergrundmodus `voip`); Missbrauch für andere Zwecke verstößt gegen App-Review-Richtlinie 2.5.4 | Stream-Dokumentation, Apple-Forum (Zitate der Richtlinie) | hoch |
| Ob **Safari** die Kamera in Split View/Stage Manager weiterlaufen lässt, während die andere App aktiv ist | **nicht gefunden** | **unbekannt – am iPad testen** |
| iPadOS 26 soll Split View/Slide Over zugunsten eines neuen Fenstersystems umgebaut haben | Drittquelle | ungeprüft |

### b) Eintragen in die andere App

Selbst wenn die Kamera liefe: iOS erlaubt keiner App, in eine andere App zu tippen. Ohne Zustimmung des
Anbieters gibt es keinen erlaubten Weg (keine Bedienungsautomatisierung, kein Reverse-Engineering) –
Belege in Abschnitt 3.

### Umsetzbare Alternativen (bewertet)

| Variante | Funktioniert? | Bewertung |
|---|---|---|
| **A. In DartKamm spielen** (lokal, gegen Bot oder online gegen DartKamm-Spieler) | **ja** – vollautomatisch | **Empfehlung**, wenn vollautomatisches Zählen das Ziel ist |
| **B. Gegner spielt in DartCounter, sieht dich per Zuschauer-Link** | ja (Video + DartKamm-Spielstand im Browser); die Punkte tippst du mit der **Eintrag-Hilfe** selbst ein | **Empfehlung für Spiele gegen DartCounter-Nutzer** |
| C. Zwei Geräte: DartCounter auf dem iPad, DartKamm auf iPhone(s) im Vordergrund | Erkennung läuft (iPhone ist im Vordergrund), DartKamm sagt jede Aufnahme an und zeigt sie als Eintrag-Hilfe – **Eintippen in DartCounter bleibt Handarbeit** | praktisch: eine Zahl und ein Tipp pro Aufnahme |
| D. Split View / Stage Manager: DartKamm (Safari) neben DartCounter | **ungeprüft** (siehe a) | am iPad testen: Kamera starten, DartCounter daneben öffnen, ob das Live-Bild weiterläuft |
| E. Native iPad-App mit Multitasking-Kamera | technisch möglich, solange DartKamm sichtbar bleibt; braucht Mac/Xcode und App-Store-Prüfung | großer Aufwand; löst Teil b) nicht |
| F. Bild-im-Bild (PiP) | PiP zeigt Video an, hält aber keine Kamera-Auswertung in Safari am Laufen | ungeeignet |
| G. Offizielle Integration (Partnerschaft) | nur mit Zustimmung von DartCounter bzw. Darts Scorer 180 | einziger Weg zu echtem automatischen Eintragen; Anschreiben: [PARTNERANFRAGE.md](PARTNERANFRAGE.md), Adapter-Schicht ist dafür vorbereitet |

## 3. DartCounter und Darts Scorer 180

**Am 23.12.2026 auf den Seiten der Anbieter selbst gelesen** (nicht nur in Suchergebnissen). Mit „DartScorer“
ist hier **Darts Scorer 180** (Appitized GmbH, dartsscorer.app) gemeint – es gibt mehrere ähnlich benannte Apps.

| Frage | DartCounter | Darts Scorer 180 |
|---|---|---|
| Öffentliche API, SDK, Entwicklerdoku | keine gefunden | keine gefunden |
| Zugriff durch andere Programme | ohne vorherige schriftliche Zustimmung untersagt: „access or collect Data on behalf of one or more users through account connections, login credentials, session information, authentication tokens, APIs, endpoints or other technical means“ und „use automated means, including bots, crawlers, scripts, browser automation“. **Die Erlaubnis des Nutzers reicht ausdrücklich nicht** | § 11: „use unauthorized bots or automation“ und „manipulate communication with servers, APIs or realtime systems“ verboten; § 14: kein Reverse Engineering, kein Auslesen interner Protokolle; § 15: kein Zugriff auf APIs oder Echtzeitverbindungen ohne Erlaubnis |
| Folge bei Verstoß | technische Anbindungen sperren, **Konto sperren oder kündigen** | Spiele ungültig, Online-Zugang eingeschränkt oder gesperrt |
| Vorgesehenes Auto-Scoring | nur **Target Omni** (in der App unter „Smart Devices“) | § 13: „may provide interfaces or integrations with third-party hardware or software, including automatic darts scoring systems“ – **Tür ist offen, braucht aber die Zustimmung** |
| Fehler berichtigen | Omni: Dart antippen → „Edit Score“. Online: Änderungsanfrage („score edit request“), der Gegner nimmt an | nicht dokumentiert gefunden |
| Eigene Video-Funktion | „External Camera“: zweites Gerät streamt die Scheibe – zum Zeigen, nicht zum Zählen | „Live Mode“: Spiel per Code im Browser ansehen – Ausgabe, keine Eingabe |

**Was DartKamm deshalb nicht tut:** keine Bedienung dieser Apps oder Webseiten per Skript, keine nachgebauten
Zugriffe, kein Auslesen des Spielstands, keine Abfrage von Zugangsdaten. Das Userscript ist auf den Seiten beider
Anbieter gesperrt. DartKamm behauptet auch nie, mit diesen Apps verbunden zu sein.

**Was stattdessen geht – die Eintrag-Hilfe** (`js/integration/companion.js`, je ein eigener Adapter):

1. Nach der Korrekturzeit zeigt eine Karte im Spiel: Zahl zum Eintippen, Spieler, Darts, und den Rest, der
   danach dort stehen muss. Bei einem Checkout zusätzlich die Zahl der Darts.
2. Du tippst die Zahl dort ein und bestätigst mit „✓ Eingetragen – zeigt 416“. Ein Tipp prüft Eintrag **und** Stand.
3. Steht dort etwas anderes: „Zeigt etwas anderes“ → Zahl eingeben. DartKamm **hält an**, nennt die Ursache, soweit
   sie sich aus den Zahlen ergibt (fehlt, doppelt, falscher Wert, falscher Spieler, überworfen, Checkout fehlt), und
   bietet an: dort berichtigt · noch nicht eingetragen · Stand der anderen App hier übernehmen.
4. „Rückgängig“ und Korrekturen: Ist die Aufnahme noch nicht eingetragen, ändert sich nur die Karte. Ist sie es
   schon, sagt die Karte, was dort zu ändern ist („statt 85 eintragen: 60“).
5. Mehrere Aufnahmen hintereinander gehen nicht verloren: Die Karte zählt sie der Reihe nach auf, auch nach einem
   Neustart der App.

**Laufendes Online-Spiel:** Unter „Neues Spiel“ „+ Gegner in der anderen App“ hinzufügen. DartKamm zählt dann nur
deine Aufnahmen; den Rest des Gegners kennt es nicht und zeigt „–“. Gewinnt er ein Leg, tippst du „… hat das Leg
gewonnen“. Nur bei X01.

**Genehmigt ein Anbieter eine Schnittstelle**, bekommt sein Adapter `transmit()` und `onAck()` wie
`js/integration/api-adapter.js`; Warteschlange, Korrekturen, Abgleich, Verlauf und Oberfläche bleiben.
Anschreiben an beide Anbieter: [PARTNERANFRAGE.md](PARTNERANFRAGE.md).

## 4. Vier verschiedene Fähigkeiten

| Fähigkeit | Stand |
|---|---|
| 1. Punkte **an** die Dart-App senden | DartCounter/Darts Scorer 180: **nicht automatisch**, nur Eintrag-Hilfe; eigene Schnittstelle: **ja**, mit Bestätigung |
| 2. Live-Video **an den Gegner** streamen | **ja** – DartKamm-Online-Spiel (beide Perspektiven) und Zuschauer-Link |
| 3. Video **in** der Dart-App anzeigen | **nein** – keine Schnittstelle für fremde Videoquellen bekannt |
| 4. Video **getrennt** per Link/Begleitseite | **ja** – Zuschauer-Link (Browser, ohne Installation) |

## 5. Architektur (Aufgabe E)

```mermaid
flowchart LR
  subgraph IPAD[iPad – DartKamm Hauptgerät]
    CAM1[Kamera iPad] --> DET1[Dart-Erkennung<br/>320 px + volle Auflösung]
    DET1 --> FUS[Fusion aller Kameras]
    FUS --> ENG[Spielkern / Wertung<br/>X01 · Cricket · ATC]
    ENG --> CM[Korrekturfenster<br/>CommitManager]
    CM --> AD[IntegrationManager<br/>Verteilen · Speichern · Verlauf]
    AD --> AA[DartKammApiAdapter<br/>Bestätigung · Wiederholung · Abgleich]
    AD --> ADC[DartCounterAdapter<br/>Eintrag-Hilfe]
    AD --> ADS[DartsScorer180Adapter<br/>Eintrag-Hilfe]
    CAM1 --> ENC[Video-Encoder<br/>≤ 1280 px, ≤ 1,5 Mbit/s]
    ST[Statusanzeigen ×5] --- ENG
  end
  subgraph IPHONE[iPhone – Zusatzkamera]
    CAM2[Kamera iPhone] --> DET2[Dart-Erkennung auf dem iPhone]
    CAM2 --> ENC2[Live-Bild]
  end
  DET2 -- Treffer (Datenkanal) --> FUS
  ENC2 -- Video (WebRTC) --> IPAD
  ADC -. du tippst ein .-> DC[DartCounter]
  ADS -. du tippst ein .-> DS[Darts Scorer 180]
  AA -- WebSocket --> BR[Bridge / eigener Server]
  BR -- Ereignisse / ack, state --> EXT[Eigenes Programm<br/>Scoreboard, Plattform]
  ENC -- WebRTC Video ×2 --> OPP[Online-Gegner<br/>DartKamm]
  ENC -- WebRTC Video ×2 + Spielstand --> VIEW[Zuschauer-Link<br/>Browser des Gegners]
  SIG[(Verbindungsserver PeerJS<br/>+ STUN/TURN)] -. Verbindungsaufbau .- IPAD
  SIG -.- OPP
  SIG -.- VIEW
```

* **Punkteübertragung (`js/integration/`):** Das Spiel kennt keine externe App. Es meldet jede gewertete Aufnahme
  (`turn_completed`) an den `IntegrationManager`; der verteilt sie an alle eingeschalteten Ziele. Ein Fehler in einem
  Ziel hält weder das Spiel noch die anderen Ziele an.

  | Datei | Aufgabe |
  |---|---|
  | `turn.js` | einheitliches Ereignis: Aufnahme mit allen Würfen, Spielstand für den Abgleich |
  | `adapter.js` | Grundlage aller Ziele: geordnete Warteschlange, Korrektur, Rücknahme, Neustart, Konflikt |
  | `api-adapter.js` | überträgt selbst: Bestätigung, Wiederholung, Freigabe, Abgleich, Probelauf |
  | `companion.js` | Eintrag-Hilfe und Fehlerdiagnose; je ein Adapter für DartCounter und Darts Scorer 180 |
  | `manager.js` | Ziele ein-/ausschalten, verteilen, speichern, wiederherstellen |
  | `log.js`, `retry.js`, `config.js` | Verlauf ohne Geheimnisse, Wartezeiten, Einstellungen und Adressprüfung |
  | `ui.js` | Karten im Spiel, Tab „Dart-Apps“, „Verbindung testen“, Live-Status, Verlauf |

* **Match-Backend:** Es gibt keinen eigenen Server mit Spielständen. Der Spielstand liegt auf dem iPad
  (Gastgeber); Online-Gegner und Zuschauer bekommen ihn direkt (Peer-to-Peer). Für den Verbindungsaufbau
  wird ein PeerJS-Server benutzt (öffentlich oder eigener).
* **Getrennte Verarbeitungswege:** Erkennung arbeitet auf dem Kamerabild (Analyse 320 px, Feinstufe bis
  1920 px). Für die Übertragung erzeugt der Encoder eine **verkleinerte Kopie** (`scaleResolutionDownBy`,
  Bitratengrenze) – die Erkennung bekommt davon nichts mit. Bei schwachem Netz senkt WebRTC die
  Videoqualität (Bildrate zuerst, Auflösung bleibt: `maintain-resolution`), die Erkennung läuft unverändert.

## 6. Live-Video im Detail (Aufgabe D)

* **Perspektiven:** Kamera des iPads (Hauptbild, ganze Scheibe) + Live-Bild jeder Zusatzkamera. Das iPad
  leitet die iPhone-Bilder an den Gegner weiter (eine Verbindung zum Gegner, keine zusätzliche Einrichtung
  am iPhone). Positionen: siehe docs/KAMERA-PLATZIERUNG.md; frontal sieht man die Scheibe am besten,
  schräg erkennt man Darts besser.
* **Anzeige:** großes Hauptbild + kleine Zusatzbilder (antippen = tauschen) oder „Nebeneinander“; Live-
  Spielstand, Spieler am Wurf, letzte drei Darts, Anzeige „Live · 2 Perspektiven“, Warnung bei schwacher
  Verbindung (Paketverlust, Bildrate) und bei eingefrorenem Bild (> 2,5 s kein neues Bild).
* **Synchronisation:** Spielstand und Ereignisse kommen über den Datenkanal schneller an als das Video.
  Der Zuschauer misst die Video-Verzögerung aus der WebRTC-Statistik (Jitter-Puffer + 60 ms für
  Kodieren/Dekodieren) und hält jedes Ereignis so lange zurück. Gemessen lokal: ≈ 70 ms.
* **Start/Stop:** Im Online-Spiel startet das Video automatisch mit der Verbindung und endet mit ihr. Der
  Zuschauer-Link wird bewusst per Knopf erstellt und beendet (Privatsphäre).
* **Netz:** WebRTC (Video, Datenkanal), PeerJS-Server für den Aufbau, STUN/TURN für Verbindungen hinter
  Routern. Standard: öffentliche Server von PeerJS (ohne Verfügbarkeitsgarantie); ein eigener TURN-Server
  lässt sich in den Einstellungen eintragen. Video ist Ende-zu-Ende verschlüsselt (DTLS-SRTP).
* **Datenschutz:** Zuschauer-Link mit 10-stelligem Zufallscode (≈ 50 Bit), höchstens 3 Zuschauer, endet
  mit „Link beenden“ oder beim Schließen. Es werden keine Bilder gespeichert.

### Ressourcen (Richtwerte, nicht an echten Geräten gemessen)

| Was | Bedarf |
|---|---|
| Erkennung je Kamera | 15 Analysebilder/s in 320 px; Feinstufe nur bei einem neuen Dart |
| Upload je Perspektive und Empfänger | Hauptbild ≤ 1,5 Mbit/s, Zusatzbild ≤ 0,6 Mbit/s |
| Upload gesamt (2 Perspektiven, 1 Gegner + 3 Zuschauer) | bis ≈ 8,4 Mbit/s – bei schwachem Upload weniger Zuschauer |
| Akku | Kamera + Video-Kodierung dauerhaft: Geräte ans Netzteil |
| Speicher | gering (keine Aufzeichnung) |

## 7. Reihenfolge, Korrekturen und Abgleich

Für **alle** Ziele gilt:

1. Übertragen wird nur, was gewertet ist – nach der Korrekturzeit und nie mit einem nicht erkannten Dart.
2. Es geht immer nur **eine** Aufnahme hinaus. Die nächste folgt erst, wenn diese erledigt ist.
3. Jede Aufnahme hat eine feste Kennung (`turnId`). Sie steht nie zweimal in der Schlange.
4. Offene Aufnahmen sind gespeichert und kommen nach einem Neustart wieder (höchstens 300 je Ziel).
5. Bei einer Abweichung wird nichts weiter übertragen, bis der Spieler entschieden hat.

Zusätzlich für die **eigene Schnittstelle** (Protokoll: [API.md](API.md)):

* Als übertragen gilt eine Aufnahme erst nach `ack` mit `status: "accepted"`. `entered` = eingetragen, aber vom Ziel
  nicht bestätigt.
* Kommt keine Bestätigung, wird dieselbe Nachricht mit derselben `eventId` wiederholt: nach 4 s, dann mit
  verdoppeltem Abstand (höchstens 30 s), bis zu dreimal. Wartezeit und Anzahl sind einstellbar. Danach bleibt die
  Aufnahme stehen: „Erneut senden“ oder „Dort von Hand erledigt – weiter“.
* Nach einem Verbindungsabbruch wartet sie und geht nach dem Verbinden von selbst hinaus. Ein Abbruch zählt nicht als
  Fehlversuch.
* Ging nur die Bestätigung verloren, erkennt DartKamm das am gemeldeten Spielstand (`state`) und hakt ab.
* Weicht der Stand ab (Punkte, Namen, Spielerzahl, Spieler am Wurf), hält die Übertragung an. Auflösung durch den Spieler:
  „DartKamm-Stand erneut senden“ (`score_resync`) oder „Geprüft – DartKamm stimmt, weiter“. Beides steht im Verlauf.
* Freigabe vor dem Senden: automatisch (Standard), nur bei unsicherer Erkennung nachfragen, oder jede Aufnahme selbst.
* Probelauf: Alles läuft und steht im Verlauf, gesendet wird keine Aufnahme.

## 8. Statusanzeigen (Abschnitt 7)

Fünf getrennte Anzeigen über dem Spielstand: **Kamera-Erkennung** („Kamerasystem bereit · Dart-Erkennung
aktiv · iPhone verbunden“, „Hintergrundbetrieb eingeschränkt“), **Punkteberechnung**, **Dart-App / Ziel**
(„Punkteübertragung erfolgreich/fehlgeschlagen“, „Bitte Spiel verbinden“, „DartCounter – bitte eintragen: Anna: 85“,
„DartCounter: Stand von dir bestätigt“), **Live-Video** („Live-Übertragung aktiv · Zweite Perspektive verfügbar“) und
**Gegner** („Verbunden mit …“, „Verbindung zum Gegner unterbrochen“). „Mit DartCounter verbunden“ bzw. „Mit Darts
Scorer 180 verbunden“ erscheint **nie**, weil es diese Verbindung nicht gibt.

Im Tab „Dart-Apps“: **Verbindung testen** (prüft nur, was prüfbar ist, und sendet nie Punkte), **Live-Status**
(App, Spiel, Leg, Spieler am Wurf, zuletzt übertragen, letzte Bestätigung, Abgleich) und **Verlauf** (letzte 200
Einträge, bleibt nach einem Neustart, ohne Token, als Datei speicherbar).

## 9. Netzwerk für den Betrieb (Abschnitt 8)

| Dienst | Host | Zweck | getestet? |
|---|---|---|---|
| App | dartkamm-app.netlify.app | Web-App (HTTPS) | ja (Aufruf) |
| PeerJS-Cloud | 0.peerjs.com | Verbindungsaufbau Kopplung/Online/Zuschauer | **nein** (Tests mit lokalem PeerServer) |
| STUN | stun.l.google.com:19302 | Adresse hinter dem Router ermitteln | **nein** |
| TURN (Standard) | eu-0.turn.peerjs.com, us-0.turn.peerjs.com | Weiterleitung, wenn keine Direktverbindung möglich | **nein** |
| Bridge (optional) | eigener Rechner im Heimnetz | Schnittstelle für eigene Programme | ja (lokal) |
| Eigener TURN (optional) | frei wählbar | zuverlässigere Verbindungen | **nein** |

## 10. Tests (Aufgabe G)

| Bereich | Test | Ergebnis |
|---|---|---|
| Dart-Erkennung | `test/detector.test.js`, Browser `normal`, `schwierig`, `mehrere-kameras` (simulierte Videos) | bestanden |
| Punkteberechnung | `test/core.test.js`, `atc`, `cricket` | bestanden |
| Punkteübertragung: Kern | `test/uebertragung.test.js`, `test/gegner-andere-app.test.js`, `test/commit.test.js` | bestanden |
| Zehn Fehlerszenarien und zufällige Matches | `test/uebertragung-szenarien.test.js`: Empfänger zählt mit, am Ende müssen beide Stände gleich sein – mit Abbrüchen, verlorenen Bestätigungen, doppelten Meldungen, Rücknahmen und Neustarts | bestanden |
| Übertragung im Browser | `uebertragung-bestaetigung.cjs` (App → echte Bridge mit Token → **Testempfänger**) | bestanden |
| Eintrag-Hilfe im Browser | `eintrag-hilfe.cjs` (**ohne** DartCounter/Darts Scorer 180, der „Spieler“ ist das Testprogramm) | bestanden |
| Doppelte Ereignisse | Bridge-Duplikatfilter, Userscript trägt Wiederholungen nicht doppelt ein | bestanden |
| Vordergrund/Hintergrund | Browser `hintergrund.cjs` (Sichtbarkeit nachgestellt): Hinweis, Ereignisse `detection_paused/resumed` beim Empfänger, Knopf „Kamera wieder starten“, wenn der Neustart verweigert wird | bestanden – **am echten iPad nicht getestet** |
| Verbindungsabbrüche | Gegner weg (Lebenszeichen), Zusatzkamera weg, Bridge-Ausfall | bestanden (lokal) |
| Video-Verzögerung | Zuschauer misst ≈ 70 ms (lokal) | gemessen lokal – **über das Internet nicht** |
| Video ↔ Spielstand | `test/videosync.test.js`, Browser: Spielstand erscheint nach ≈ 140 ms bei ≈ 70 ms Zurückhalten | bestanden (lokal) |
| Beide Perspektiven | Browser: Gegner und Zuschauer erhalten 2 Videos | bestanden (lokal, simulierte Kameras) |
| Mit den echten Apps DartCounter / Darts Scorer 180 | – | **nicht getestet** – hier gibt es weder die Apps noch Konten; Anleitung: [SPIELTEST.md](SPIELTEST.md), Teil E |

## Quellen

Im Original gelesen am 23.12.2026:

* [DartCounter – Terms of Service](https://dartcounter.net/terms-of-service), Abschnitt „Data Usage“
* DartCounter – Code of Conduct (Ranked, „score edit requests“)
* [DartCounter – Omni Auto Scoring](https://dartcounter.net/darts-manual/omni-auto-scoring) („Edit Score“)
* [DartCounter – External Camera](https://dartcounter.net/camera)
* [Darts Scorer 180 – Terms](https://dartsscorer.app/en/terms) (Stand laut Seite: August 2026)

Suche am 29.11.2026:

* [DartCounter Feedback – Auto scoring with cameras (Target OMNI)](https://requests.dartcounter.net/74)
* [OfflineDarts (Drittanbieter, virtuelle Webcam)](https://offlinedarts.com/)
* [Darts Scorer 180 – App Store](https://apps.apple.com/us/app/darts-scorer-180/id1438279364)
* [DartSense – App Store (Spracheingabe, DartCounter)](https://apps.apple.com/us/app/id6470947519)
* [Apple WWDC22 – Multitasking-Kamera](https://developer.apple.com/videos/play/wwdc2022/110429/)
* [Apple Developer Forum – Multitasking Camera Access](https://developer.apple.com/forums/thread/710193)
* [Stream – Background Modes (iOS 18, VoIP)](https://getstream.io/video/docs/ios/advanced/background-modes/)
* [Apple Developer Forum – Kamera stoppt (WebKit)](https://developer.apple.com/forums/thread/750254)
* [WebRTC auf Mobilgeräten (iOS-Hintergrund)](https://icetester.org/blog/14-webrtc-on-mobile-devices)
* [GitHub-Issue – Kamera-Neustart nach Hintergrund (NotAllowedError)](https://github.com/RethinkRealityAI/PhotoBoothAR/issues/151)
* [Apple Developer Forum – Richtlinie 2.5.4](https://developer.apple.com/forums/thread/118275)
