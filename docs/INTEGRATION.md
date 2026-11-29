# Externe Dart-Apps, Hintergrundbetrieb und Live-Video (Stand 29.11.2026)

Antwort auf den Änderungsauftrag „Background Dart Scoring and Live Multi-Camera Streaming“.
Grundsatz: Nichts wird als fertig bezeichnet, was nicht mit der echten Ziel-App getestet wurde.

## Kurzfassung

1. **Eine automatische Übertragung an DartCounter oder Darts Scorer 180 gibt es nicht – und kann es
   derzeit legal nicht geben.** Für beide Apps ist keine offizielle Schnittstelle bekannt. DartKamm sendet
   dorthin nichts; die Adapter melden das ehrlich („keine offizielle Schnittstelle“) statt Erfolg vorzutäuschen.
2. **Kamera im Hintergrund auf dem iPad ist mit der Web-App unmöglich.** Safari hält die Kamera an, sobald
   die Seite nicht sichtbar ist. Eine native App dürfte die Kamera nur *sichtbar* im Multitasking (Split View,
   Stage Manager) nutzen – nicht unsichtbar im Hintergrund. DartKamm erkennt das und zeigt
   „Hintergrundbetrieb eingeschränkt“.
3. **Was funktioniert (lokal getestet):** eigene Schnittstelle mit Bestätigung, Wiederholung, Schutz vor
   Doppelzählung, Spiel-Verknüpfung und Abgleich; Live-Video mit **beiden Perspektiven** an den
   Online-Gegner; **Zuschauer-Link** für einen Gegner, der in einer anderen App spielt; Video und Spielstand
   zeitlich abgestimmt; fünf getrennte Statusanzeigen.
4. **Nicht getestet (keine Möglichkeit in der Entwicklungsumgebung):** echte iPads/iPhones, echte Scheibe,
   Verbindungen über das Internet (TURN), die Apps DartCounter und Darts Scorer 180 selbst.

## 1. Bestandsaufnahme (Aufgabe A)

| Funktion | Status | Ursache / Voraussetzung | Nächster Schritt |
|---|---|---|---|
| Dart-Erkennung per Kamera | **teilweise** – funktioniert mit simulierten Kamerabildern | an echter Scheibe nicht gemessen | Messmodus an der echten Scheibe (docs/TESTPLAN.md) |
| Punkteberechnung (X01, Cricket, Around the Clock) | **funktioniert** | Unit- und Browser-Tests | – |
| Übertragung an **DartCounter** | **nicht umgesetzt** | keine offizielle Schnittstelle bekannt; Auto-Scoring nur für Partner-Hardware (Target Omni) laut Suchergebnissen | schriftliche Partner-/Entwickleranfrage an DartCounter |
| Übertragung an **Darts Scorer 180** | **nicht umgesetzt** | keine öffentliche API gefunden; Nutzungsbedingungen erwähnen *mögliche* Integrationen für Auto-Scoring und verbieten unbefugten Zugriff (laut Suchergebnissen) | Anfrage an den Anbieter (Appitized GmbH) |
| Wo genau scheitert die Übertragung? | – | Es gibt **keinen** Übertragungsweg zu diesen Apps: kein Adapter, keine Verbindung. Die vorhandene Schnittstelle sendet nur an eigene Empfänger (WebSocket, Webhook, Bridge). Bisher ohne Bestätigung – das ist jetzt behoben. | – |
| Simulierte Werte / Testdaten im Produktcode? | **keine** | Testdoppel gibt es nur in `test/` und sind dort benannt („TESTDOUBLE“, „TESTEMPFÄNGER“) | – |
| Eigene Schnittstelle mit Bestätigung | **funktioniert (lokal)** | mit Testempfänger an der Bridge getestet, nicht mit einem fremden Programm | eigenes Scoreboard/Plattform anbinden (docs/API.md) |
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

Selbst wenn die Kamera liefe: iOS erlaubt keiner App, in eine andere App zu tippen. Ohne offizielle
Schnittstelle der Ziel-App gibt es keinen legalen Weg (keine Bedienungsautomatisierung, kein
Reverse-Engineering).

### Umsetzbare Alternativen (bewertet)

| Variante | Funktioniert? | Bewertung |
|---|---|---|
| **A. In DartKamm spielen** (lokal, gegen Bot oder online gegen DartKamm-Spieler) | **ja** – vollautomatisch | **Empfehlung**, wenn vollautomatisches Zählen das Ziel ist |
| **B. Gegner spielt in DartCounter, sieht dich per Zuschauer-Link** | ja (Video + DartKamm-Spielstand im Browser); die Punkte trägst du in DartCounter selbst ein | **Empfehlung für Spiele gegen DartCounter-Nutzer** |
| C. Zwei Geräte: DartCounter auf dem iPad, DartKamm auf iPhone(s) im Vordergrund | Erkennung läuft (iPhone ist im Vordergrund), DartKamm sagt jede Aufnahme an – **Eintragen in DartCounter bleibt manuell** | praktisch: ein Tipp pro Aufnahme |
| D. Split View / Stage Manager: DartKamm (Safari) neben DartCounter | **ungeprüft** (siehe a) | am iPad testen: Kamera starten, DartCounter daneben öffnen, ob das Live-Bild weiterläuft |
| E. Native iPad-App mit Multitasking-Kamera | technisch möglich, solange DartKamm sichtbar bleibt; braucht Mac/Xcode und App-Store-Prüfung | großer Aufwand; löst Teil b) nicht |
| F. Bild-im-Bild (PiP) | PiP zeigt Video an, hält aber keine Kamera-Auswertung in Safari am Laufen | ungeeignet |
| G. Offizielle Integration (Partnerschaft) | nur mit Zustimmung von DartCounter bzw. Darts Scorer 180 | einziger Weg zu echtem automatischen Eintragen; Adapter-Schicht ist dafür vorbereitet |

## 3. DartCounter und Darts Scorer 180 (Aufgabe C)

**Wichtige Einschränkung:** `dartcounter.net` und `dartsscorer.app` sind aus der Entwicklungsumgebung
nicht erreichbar (DNS-Sperre, nicht umgangen). Die Angaben stammen aus Suchergebnissen vom 29.11.2026
und sind **nicht direkt an der Quelle geprüft**.

| Frage | DartCounter | Darts Scorer 180 |
|---|---|---|
| Offizielle API / SDK / Doku | keine gefunden | keine gefunden |
| Externe Punkteübermittlung | nur integrierte Partner-Hardware (Target Omni, laut Händler-/Testberichten); für Dritte kein Weg bekannt | Nutzungsbedingungen: Anbieter *kann* Integrationen für Auto-Scoring-Systeme anbieten; konkrete Integration nicht gefunden |
| In laufendes Spiel / live | für Dritte unbekannt | unbekannt |
| Private / Online-Spiele | für Dritte unbekannt | Store-Text beschreibt v. a. Offline-Spiele; „Live-Modus“ zeigt ein Spiel per 6-stelligem Code im Browser an (Ausgabe, keine Eingabe) |
| Gegner nutzt seine normale App weiter? | ja (DartKamm greift nicht ein) | ja |
| Gegner muss etwas installieren? | nein (Zuschauer-Link läuft im Browser) | nein |
| Freigabe durch Anbieter nötig? | **ja** – Partnerschaft | **ja** – Bedingungen verbieten unbefugten Zugriff auf Schnittstellen/Server |
| Authentifizierung | unbekannt (keine Schnittstelle) | unbekannt |
| Eigene Video-Funktion | „Externe Kamera“: zweites Gerät streamt die Scheibe, Kopplung per Code und Passwort (laut Suchergebnis zur Hilfeseite) – zum **Streamen**, nicht zum Zählen; DartKamm kann diese Funktion nicht beliefern | „Live-Modus“ zeigt den Spielstand im Browser |
| Sprach-Eingabe | eigene App „DartSense“ von DartCounter mit Spracheingabe (Store-Eintrag) – nicht weiter geprüft | Spracheingabe laut Store-Text |

**Folgerung:** Beide Adapter (`DartCounterAdapter`, `DartsScorer180Adapter` in `js/integrations.js`)
übertragen nichts und melden „keine offizielle Schnittstelle“. Sobald ein Anbieter eine Schnittstelle
freigibt, wird dort ein echter Adapter eingesetzt – Erkennung und Wertung bleiben unverändert.

## 4. Vier verschiedene Fähigkeiten

| Fähigkeit | Stand |
|---|---|
| 1. Punkte **an** die Dart-App senden | DartCounter/Darts Scorer 180: **nicht möglich**; eigene Schnittstelle: **ja**, mit Bestätigung |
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
    CM --> AD{Ziel-Adapter}
    AD --> AI[InternalScoringAdapter]
    AD --> AA[DartKammApiAdapter<br/>Bestätigung · Wiederholung · Abgleich]
    AD -.-> ADC[DartCounterAdapter<br/>keine Schnittstelle]
    AD -.-> ADS[DartsScorer180Adapter<br/>keine Schnittstelle]
    CAM1 --> ENC[Video-Encoder<br/>≤ 1280 px, ≤ 1,5 Mbit/s]
    ST[Statusanzeigen ×5] --- ENG
  end
  subgraph IPHONE[iPhone – Zusatzkamera]
    CAM2[Kamera iPhone] --> DET2[Dart-Erkennung auf dem iPhone]
    CAM2 --> ENC2[Live-Bild]
  end
  DET2 -- Treffer (Datenkanal) --> FUS
  ENC2 -- Video (WebRTC) --> IPAD
  AA -- WebSocket --> BR[Bridge / eigener Server]
  BR -- Ereignisse / ack, state --> EXT[Eigenes Programm<br/>Scoreboard, Plattform]
  ENC -- WebRTC Video ×2 --> OPP[Online-Gegner<br/>DartKamm]
  ENC -- WebRTC Video ×2 + Spielstand --> VIEW[Zuschauer-Link<br/>Browser des Gegners]
  SIG[(Verbindungsserver PeerJS<br/>+ STUN/TURN)] -. Verbindungsaufbau .- IPAD
  SIG -.- OPP
  SIG -.- VIEW
```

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

## 7. Spiel-Zuordnung und Abgleich (Abschnitt 6 des Auftrags)

Umgesetzt für die eigene Schnittstelle (docs/API.md):

1. Ziel wählen (Tab „Schnittstelle“ → „Ziel für die Punkte“).
2. Das empfangende Programm verknüpft sich mit dem laufenden Spiel (`linkMatch` mit der `matchId`) –
   bis dahin zeigt DartKamm „Bitte Spiel verbinden“.
3. Jede Aufnahme trägt `matchId`, `eventId`, Spieler und Leg.
4. Als übertragen gilt sie erst nach `ack` mit `status: "accepted"`. `entered` = eingetragen, aber vom Ziel
   nicht bestätigt. Kommt keine Bestätigung: bis zu 3 Wiederholungen mit derselben `eventId` (nach 4 s, dann
   3 s und 8 s), 15 s nach der letzten „Punkteübertragung fehlgeschlagen“. Doppelte Bestätigungen ändern nichts.
5. Bestätigung für ein anderes Spiel → abgelehnt.
6. Meldet der Empfänger seinen Spielstand (`state`) und er weicht ab (Punkte, Spielerzahl, Namen/
   Reihenfolge), hält DartKamm die Übertragung an und zeigt den Konflikt. Auflösung nur durch den Spieler:
   „DartKamm-Stand erneut senden“ (`score_resync`) oder „Geprüft – DartKamm stimmt“. Beides wird protokolliert.

Für DartCounter/Darts Scorer 180 entfällt das – es gibt keine Schnittstelle, über die ein Spiel verknüpft
werden könnte.

## 8. Statusanzeigen (Abschnitt 7)

Fünf getrennte Anzeigen über dem Spielstand: **Kamera-Erkennung** („Kamerasystem bereit · Dart-Erkennung
aktiv · iPhone verbunden“, „Hintergrundbetrieb eingeschränkt“), **Punkteberechnung**, **Dart-App / Ziel**
(„Punkteübertragung erfolgreich/fehlgeschlagen“, „Bitte Spiel verbinden“, „DartCounter: keine offizielle
Schnittstelle …“), **Live-Video** („Live-Übertragung aktiv · Zweite Perspektive verfügbar“) und **Gegner**
(„Verbunden mit …“, „Verbindung zum Gegner unterbrochen“). „Mit DartCounter verbunden“ bzw. „Mit Darts
Scorer 180 verbunden“ erscheint **nie**, weil es diese Verbindung nicht gibt.

## 9. Netzwerk für den Betrieb (Abschnitt 8)

| Dienst | Host | Zweck | getestet? |
|---|---|---|---|
| App | dartkamm.netlify.app | Web-App (HTTPS) | ja (Aufruf) |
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
| Doppelte Ereignisse | `test/integrations.test.js` (doppelte Bestätigung), Bridge-Duplikatfilter, Userscript trägt Wiederholungen nicht doppelt ein | bestanden |
| Bestätigung, Wiederholung, Abgleich | `test/integrations.test.js`, Browser `uebertragung-bestaetigung.cjs` (Testempfänger) | bestanden |
| Vordergrund/Hintergrund | Browser `hintergrund.cjs` (Sichtbarkeit nachgestellt): Hinweis, Ereignisse `detection_paused/resumed` beim Empfänger, Knopf „Kamera wieder starten“, wenn der Neustart verweigert wird | bestanden – **am echten iPad nicht getestet** |
| Verbindungsabbrüche | Gegner weg (Lebenszeichen), Zusatzkamera weg, Bridge-Ausfall | bestanden (lokal) |
| Video-Verzögerung | Zuschauer misst ≈ 70 ms (lokal) | gemessen lokal – **über das Internet nicht** |
| Video ↔ Spielstand | `test/videosync.test.js`, Browser: Spielstand erscheint nach ≈ 140 ms bei ≈ 70 ms Zurückhalten | bestanden (lokal) |
| Beide Perspektiven | Browser: Gegner und Zuschauer erhalten 2 Videos | bestanden (lokal, simulierte Kameras) |
| DartCounter / Darts Scorer 180 | – | **nicht testbar** (keine Schnittstelle, Seiten nicht erreichbar) |

## Quellen (Suche am 29.11.2026; Originalseiten der Anbieter nicht erreichbar)

* [DartCounter – External Camera Setup](https://dartcounter.net/camera)
* [DartCounter Feedback – Auto scoring with cameras (Target OMNI)](https://requests.dartcounter.net/74)
* [OfflineDarts (Drittanbieter, virtuelle Webcam)](https://offlinedarts.com/)
* [Darts Scorer 180 – App Store](https://apps.apple.com/us/app/darts-scorer-180/id1438279364)
* [Darts Scorer 180 – Nutzungsbedingungen](https://dartsscorer.app/de/terms)
* [DartSense – App Store (Spracheingabe, DartCounter)](https://apps.apple.com/us/app/id6470947519)
* [Apple WWDC22 – Multitasking-Kamera](https://developer.apple.com/videos/play/wwdc2022/110429/)
* [Apple Developer Forum – Multitasking Camera Access](https://developer.apple.com/forums/thread/710193)
* [Stream – Background Modes (iOS 18, VoIP)](https://getstream.io/video/docs/ios/advanced/background-modes/)
* [Apple Developer Forum – Kamera stoppt (WebKit)](https://developer.apple.com/forums/thread/750254)
* [WebRTC auf Mobilgeräten (iOS-Hintergrund)](https://icetester.org/blog/14-webrtc-on-mobile-devices)
* [GitHub-Issue – Kamera-Neustart nach Hintergrund (NotAllowedError)](https://github.com/RethinkRealityAI/PhotoBoothAR/issues/151)
* [Apple Developer Forum – Richtlinie 2.5.4](https://developer.apple.com/forums/thread/118275)
