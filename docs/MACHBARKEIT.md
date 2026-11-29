# DartKamm – Machbarkeit, Integrationen, Architektur, Risiken, MVP und Plan

Stand: 28.11.2026. Grundlage ist der Master-Prompt („AI-powered automatic steel-dart scoring system“).
Fakten, Annahmen und Empfehlungen sind jeweils gekennzeichnet:
**[Fakt]** = geprüft (Quelle/Test genannt), **[Annahme]** = plausibel, aber nicht geprüft,
**[Empfehlung]** = meine Entscheidung.

---

## Aufgabe 1 – Technische Machbarkeit

### Kurzfazit

Ein iPad und ein iPhone **können** die Ruheposition von Steeldarts per Kamera bestimmen – das ist
kein Grundlagenproblem, kommerzielle Systeme mit 2–3 Kameras tun es bereits. Ob **unsere** Lösung
mit Apple-Geräten genau genug wird, ist **nicht bewiesen**, solange nicht an einer echten
Sisalscheibe gemessen wurde. Alle bisherigen Tests liefen mit synthetischen Bildern.
Die größte Unsicherheit ist **nicht** die Punkteberechnung, sondern die **Genauigkeit der Spitze
an Drähten** und die **Robustheit gegenüber Licht und automatischer Belichtung**.

### Wie die Erkennung funktioniert (bereits implementiert, `js/detector.js`)

1. **Vorher/Nachher-Vergleich:** Nach jedem Wurf wird gewartet, bis das Bild 3 Frames ruhig ist,
   dann mit dem Referenzbild verglichen. Was sich geändert hat, ist der **neue** Dart –
   Darts, die schon stecken, sind Teil der Referenz und werden nie doppelt gezählt.
2. **Blob-Analyse:** Hauptachse der veränderten Pixel (PCA). Der Dart ist ein langgezogenes Objekt.
3. **Spitze statt Schwerpunkt:** Die Spitze ist das **schmale Ende** der Achse (Flight und Barrel
   sind breit, die Spitze dünn). Bewertet wird der äußerste Punkt dieses Endes – nie der Schwerpunkt.
4. **Abbildung auf die Scheibe:** Homographie aus 4 Kalibrierpunkten → Millimeter auf der Scheibe → Feld.
5. **Herausziehen:** Stimmt das Bild wieder mit der leeren Scheibe überein → Aufnahme beendet.

### Warum die Spitze trotz dominantem Barrel/Flight gefunden werden kann

* Die Homographie bildet **nur die Scheibenebene** korrekt ab. Die Spitze liegt **in** dieser
  Ebene, Barrel und Flight ragen heraus. Deshalb ist nur der Spitzenpunkt geometrisch korrekt –
  jeder andere Punkt des Darts würde falsch abgebildet. Wir nutzen das bewusst.
* **Zwei Kameras:** Jede Kamera projiziert die Dart-Achse auf die Scheibenebene. Die projizierten
  Achsen sind unterschiedlich, gehen aber **beide durch die Spitze**. Ihr Schnittpunkt liefert die
  Spitze auch dann, wenn sie in einem Bild verdeckt ist (`js/fusion.js`).
* **Grenze:** Schaut eine Kamera frontal auf die Scheibe, verdeckt der Dart seine eigene Spitze.
  Deshalb müssen die Kameras **seitlich/schräg** stehen.

### Die schwierigsten Probleme – und Lösungsansatz

| # | Problem | Ansatz | Status |
|---|---|---|---|
| 1 | **Spitzengenauigkeit an Drähten.** Draht ≈ 1–1,5 mm. Bei 320 px Analysebreite und einer Scheibe von ca. 200 px Breite entspricht 1 px ≈ 1,7 mm – zu grob. | **Zweistufig:** grob in 320 px finden, dann in **voller Auflösung** in einem Ausschnitt um die Spitze verfeinern. Liegt die Spitze näher am Draht als die geschätzte Messunsicherheit → **unsicher**, nicht automatisch werten. | in dieser Runde implementiert |
| 2 | **Automatische Belichtung/Weißabgleich von iOS.** Die Hand im Bild ändert die Helligkeit, das Differenzbild „leuchtet“ überall. | Helligkeitsausgleich (Gain-Schätzung über unveränderte Pixel) vor dem Vergleich. Belichtung sperren geht in Safari auf iOS nach meiner Recherche **nicht verlässlich** [Annahme, s. Quellen] – in einer nativen App schon (`AVCaptureDevice.exposureMode = .locked`). | Ausgleich implementiert; Sperre nur nativ |
| 3 | **Darts direkt nebeneinander / überlappend.** Ein neuer Dart verdeckt einen alten → Differenzbild enthält auch den „verschwundenen“ Teil des alten. | Blob wird auf die Komponente beschränkt, die zum neuen Dart passt; zweite Kamera aus anderem Winkel; bei Uneinigkeit → unsicher. | teilweise; muss am echten Board gemessen werden |
| 4 | **Abpraller.** Dart steckt kurz und fällt heraus. | Wird ein Dart **an derselben Stelle** wieder „entfernt“, bevor gezogen wird → als möglicher Abpraller markiert und zur Bestätigung angezeigt. | in dieser Runde implementiert |
| 5 | **Hand vor der Scheibe / Darts ziehen.** | Große Änderung = Hand, wird nie als Dart gewertet; Herausziehen wird über den Vergleich mit der leeren Scheibe erkannt. | implementiert, getestet (synthetisch) |
| 6 | **Kamera verrutscht.** Kalibrierung stimmt nicht mehr → systematisch falsche Felder. | Bei leerer Scheibe wird das Bild mit dem Kalibrierbild verglichen (Verschiebungssuche). Verschiebung > Schwelle → Warnung „neu kalibrieren“, Erkennung pausiert. | in dieser Runde implementiert |
| 7 | **Nur eine Kamera sieht den Dart.** | Einzelkamera-Ergebnis mit reduzierter Konfidenz; nahe Draht → unsicher. | implementiert |
| 8 | **Schatten / Reflexionen.** | Gleichmäßiges Licht (LED-Ring) ist praktisch Pflicht. Kleine, nicht längliche Änderungen werden verworfen. | teilweise; Hardwarethema |

### Bringt die zweite Kamera etwas?

**[Annahme]** Ja, vor allem bei Verdeckung und für den Achsenschnitt. Wie viel genau, ist offen –
der **Messmodus** (siehe unten) protokolliert deshalb für jeden Dart, ob 1 oder 2 Kameras beteiligt
waren, damit wir es am echten Board **messen** statt behaupten.

### Unterschied der Kalibrierverfahren (gefordert in Abschnitt 5)

* **Unabhängige Homographie je Kamera (umgesetzt):** bildet nur die Scheibenebene ab. Reicht für die
  Spitze, weil sie in der Ebene liegt. Keine Kenntnis über Kameraposition nötig.
* **Homographie-basierte Fusion (umgesetzt):** Schnitt der beiden projizierten Achsen. Funktioniert
  ohne 3D-Modell, weil beide Projektionen die Spitze enthalten.
* **Volle intrinsische/extrinsische Kalibrierung (nicht umgesetzt):** Brennweite, Verzerrung und Pose
  jeder Kamera → echte 3D-Triangulation von Flight/Barrel. Aufwendig (Schachbrett-Kalibrierung),
  nur nötig, wenn der Achsenschnitt in Messungen nicht reicht. Zwei Kameraansichten liefern **nicht**
  automatisch verlässliches 3D.

---

## Aufgabe 2 – Kompatibilität mit DartCounter und Darts Scorer 180

> **Aktualisiert am 29.11.2026:** erneute Recherche, Hintergrundbetrieb auf iPadOS, Adapter-Schicht,
> Live-Video und Zuschauer-Link → [INTEGRATION.md](INTEGRATION.md). Ergebnis unverändert: keine
> offizielle Schnittstelle, keine automatische Übertragung an diese Apps.

**Methodik und Einschränkung:** Recherche am 28.11.2026 per Websuche. Die Originalseiten
(dartcounter.net, apps.apple.com, play.google.com, dartsscorer.app) konnten aus der
Entwicklungsumgebung **nicht direkt abgerufen** werden (Netzwerk gesperrt). Die Aussagen beruhen
auf Suchergebnissen und Händler-/Testberichten und sind deshalb als **„nicht direkt verifiziert“**
markiert. Vor einer Produktentscheidung sollte eine schriftliche Anfrage an beide Anbieter gehen.

### A. DartCounter

| Frage | Bewertung |
|---|---|
| Offizielle API verfügbar? | **Nicht verifiziert** – keine öffentliche API, keine Entwicklerdoku gefunden |
| SDK verfügbar? | **Nicht verifiziert** – nichts gefunden |
| Externe Punkteübermittlung? | **Ja, aber nur für offiziell integrierte Hardware** (Target Omni über „Smart Devices“, WLAN). Für Dritte: **Unbekannt/kein offizieller Weg gefunden** |
| Live-Übermittlung? | Ja für Target Omni (laut Hersteller-Handbuchseite in den Suchergebnissen); für Dritte: Unbekannt |
| Private Spiele? | Für Dritte: Unbekannt |
| Online-Spiele? | Omni: laut Berichten über die DartCounter-App; für Dritte: Unbekannt |
| Gegner braucht meine App? | Für eine DartCounter-Integration **nicht anwendbar**, solange es keine Schnittstelle gibt |
| Erlaubnis nötig? | Ja – eine Integration wäre nur über eine **Partnerschaft mit DartCounter** legitim |
| Technische Grenzen | Integration ist herstellerseitig in der App gebaut (Omni). Es gibt eine Funktion „Externe Kamera“ (darts.camera im Browser eines Zweitgeräts) – laut Beschreibung zum **Streamen** des Boards, nicht zum automatischen Zählen. Die Feedback-Seite enthält Nutzerwünsche zu Kamera-Autoscoring (Autodarts) – das ist **keine** Ankündigung. |
| Empfohlene Methode | **[Empfehlung]** Partnerschaftsanfrage an DartCounter stellen. Bis dahin **keine** Automatisierung (kein Reverse-Engineering, keine UI-Automatisierung). DartKamm nutzt den eigenen Online-Modus. |

### B. Darts Scorer 180

| Frage | Bewertung |
|---|---|
| Offizielle API verfügbar? | **Nicht verifiziert** – nichts gefunden |
| SDK verfügbar? | **Nicht verifiziert** – nichts gefunden |
| Externe Punkteübermittlung? | **Unbekannt** – keine Hinweise auf Hardware-/Kamera-Integration; Eingabe laut Store-Text per Touch und Sprache (X01, Elimination, 121) |
| Live-Übermittlung? | Unbekannt. Es gibt laut Store-Beschreibung einen **Live-Modus zum Anzeigen** eines Spiels in einem Browser auf anderen Geräten – das ist eine Ausgabe, keine Eingabe-Schnittstelle |
| Private Spiele? | Lokale Spiele ja (Scorekeeper); Fremd-Eingabe: Unbekannt |
| Online-Spiele? | **Nicht verifiziert** – die gefundenen Listings beschreiben vor allem Offline-Nutzung |
| Gegner braucht meine App? | Nicht anwendbar |
| Erlaubnis nötig? | Ja – Anfrage beim Anbieter (laut App-Store-Listing Appitized GmbH; im Play Store erscheint ein anderer Paketname/Entwickler – es könnte mehrere gleichnamige Apps geben) |
| Technische Grenzen | Keine bekannte Eingabeschnittstelle; iOS erlaubt anderen Apps keinen Eingriff in fremde Apps |
| Empfohlene Methode | **[Empfehlung]** Anfrage an den Entwickler. Bis dahin keine Integration. |

### Ergebnis für die Anforderung „Gegner installiert meine App nicht“

* Über DartCounter/Darts Scorer 180 ist das **derzeit nicht legitim erreichbar**, weil keine
  offizielle Schnittstelle gefunden wurde.
* **Erreichbar über die eigene Plattform:** Der Gegner öffnet einen **Link im Browser** – die
  DartKamm-Web-App läuft ohne Installation. Er braucht dort keine Kamera: Er kann manuell zählen
  (Tastenfeld) und sieht das Live-Video. Siehe Architektur.
* Das bisher mitgelieferte **Userscript** für Web-Dart-Seiten ist eine generische Hilfe für eigene
  oder ausdrücklich erlaubte Seiten. **Es darf nicht für Plattformen verwendet werden, deren
  Nutzungsbedingungen automatisierte Eingaben verbieten** – das ist ausdrücklich keine
  DartCounter-Integration.

### Quellen (Abruf/Suche am 28.11.2026)

* [DartCounter – External Camera Setup](https://dartcounter.net/camera)
* [DartCounter – Target Omni Auto Scoring](https://dartcounter.net/darts-manual/omni-auto-scoring)
* [DartCounter Feedback – Auto scoring with cameras](https://dartcounter.nolt.io/74)
* [Autodarts vs Omni vs Scolia (Händlerblog)](https://www.dartsonline.com.au/blogs/darts/autodarts-vs-omni)
* [SmartDart – DartCounter-Alternative (Wettbewerber, mit Vorsicht)](https://smartdart.app/en/dartcounter-alternative)
* [Darts Scorer 180 – App Store](https://apps.apple.com/by/app/darts-scorer-180/id1438279364)
* [Darts Scorer 180 – Google Play](https://play.google.com/store/apps/details?id=io.pawelsas.dartsscorer&hl=en_GB)
* [W3C Image Capture – Implementierungsstatus](https://github.com/w3c/mediacapture-image/blob/main/implementation-status.md)
* [Apple Developer Forum – Safari iOS Video-Track-Capabilities](https://developer.apple.com/forums/thread/724230)

---

## Aufgabe 3 – Architektur-Empfehlung

### Vergleich

| Kriterium | A: Nativ (Swift) | B: Web/PWA (heute) | C: Hybrid |
|---|---|---|---|
| CV-Leistung | sehr gut (Vision, Core ML, Metal, 4K) | ausreichend für Differenzbild; ML eingeschränkt | sehr gut |
| Kamerasteuerung | **Belichtung/Fokus/WB sperrbar** | auf iOS nach Recherche nicht verlässlich | sperrbar |
| iPad+iPhone | Multipeer Connectivity, offline im WLAN | WebRTC, braucht Signalisierungsserver | Multipeer lokal |
| Hintergrundbetrieb | eingeschränkt (iOS), Kamera nur im Vordergrund | nur Vordergrund | wie A |
| Gegner ohne Installation | nein (App nötig) | **ja, per Link** | **ja, Web-Oberfläche** |
| Entwicklungsaufwand | hoch, **Mac + Xcode + Apple-Developer-Konto (99 €/Jahr)** nötig | gering, läuft sofort | am höchsten |
| Wartung | ein Codebestand, aber Apple-only | ein Codebestand | zwei Codebestände |
| Kommerziell | App Store, In-App-Käufe | ohne Store schwer monetarisierbar | beste Basis |

### Entscheidung **[Empfehlung]**

* **Zielprodukt: Hybrid (C).** Native Kamera-App für iPad und iPhone (wegen gesperrter Belichtung
  und voller Auflösung – das ist der entscheidende technische Grund), Web-Oberfläche für Gegner
  und Zuschauer, kleiner Backend-Dienst für Online-Räume.
* **Jetzt (Machbarkeit + MVP): bei der Web-App bleiben.** Sie läuft heute auf deinen Geräten,
  ohne Mac, und lässt sich hier automatisch testen. Spiellogik, Homographie, Fusion und Ereignisformat
  sind plattformunabhängig und werden 1:1 nach Swift übertragen.
* **Entscheidungspunkt:** Zeigt der Messmodus am echten Board, dass Fehler überwiegend durch
  Belichtungssprünge oder zu geringe Auflösung entstehen, wird die Kamera-Komponente nativ gebaut.
  Voraussetzung dafür: ein Mac mit Xcode.

### Aufgabenverteilung

```mermaid
flowchart LR
  subgraph iPhone["iPhone – Zusatzkamera"]
    C2[Kamera] --> D2[Erkennung lokal<br/>Spitze, Achse, Konfidenz]
  end
  subgraph iPad["iPad – Hauptgerät"]
    C1[Kamera] --> D1[Erkennung lokal]
    D1 --> F[Fusion<br/>Achsenschnitt, Unsicherheit]
    F --> Q{sicher?}
    Q -- ja --> E[Spiel-Engine<br/>X01, Legs, Statistik]
    Q -- nein --> U[Bestätigung / Korrektur<br/>durch Spieler]
    U --> E
    E --> UI[Deutsche Oberfläche]
    E --> EV[Ereignisse v2<br/>eventId, matchId, Konfidenz]
  end
  D2 -- "nur Metadaten (~200 Byte/Dart)" --> F
  EV --> A1[InternalScoringAdapter<br/>eigene Online-Räume]
  EV --> A2[Schnittstelle<br/>WebSocket / Webhook / Bridge]
  EV -.-> A3[DartCounterAdapter<br/>nicht verfügbar – keine API]
  EV -.-> A4[DartsScorer180Adapter<br/>nicht verfügbar – keine API]
  A1 <--> G[Gegner im Browser<br/>Link, ohne Installation]
```

* **iPad:** Kamera 1, eigene Erkennung, Fusion, Spiel-Engine, Oberfläche, Online-Raum.
* **iPhone:** Kamera 2, eigene Erkennung; sendet **nur Metadaten** (Spitze, Achse, Konfidenz),
  **kein Video** – Video wäre für die Punktewertung unnötig.
* **WebRTC-Video** wird nur für den **Online-Gegner** genutzt (Fair-Play-Nachweis, Live-Bild).
* **Synchronisation:** Ereignisse werden nicht über Uhrzeiten gekoppelt, sondern über ein
  **Ruhefenster** (beide Kameras melden „neuer stabiler Zustand“ innerhalb von 900 ms).
  Für Protokoll und Latenzmessung schätzt der iPad die Uhrdifferenz zum iPhone per Ping.
* **Duplikate:** Jedes Ereignis trägt eine `eventId`; Empfänger verwerfen bereits gesehene IDs.
  Ein Dart entsteht nur aus einem Vorher/Nachher-Unterschied – ein bereits steckender Dart
  kann physikalisch kein zweites Ereignis erzeugen, solange die Referenz stimmt.
* **Verbindungsabbruch:** iPhone verbindet sich automatisch neu; währenddessen zählt das iPad mit
  seiner eigenen Kamera weiter (Fusion erwartet nur verbundene, kalibrierte Kameras).

### Integrationsadapter

Der Spielkern (`js/game.js`) kennt keine externe App. Adapter hängen nur am Ereignisstrom:
* `InternalScoringAdapter` – eigener Online-Modus (umgesetzt).
* `ExternalApi`/Bridge – offenes Protokoll für eigene/erlaubte Programme (umgesetzt).
* `DartCounterAdapter`, `DartsScorer180Adapter` – **nicht gebaut**, weil keine offizielle Schnittstelle
  existiert. Sie werden erst angelegt, wenn ein Anbieter eine dokumentierte Schnittstelle bereitstellt.

### Fair Play (Abschnitt 11)

* Umgesetzt: Live-Video zum Gegner, synchroner Spielstand, nur der Wurfberechtigte darf werten,
  Korrekturen sind als Ereignis sichtbar.
* Geplant: unveränderliches Ereignisprotokoll pro Spiel (Hash-Kette), Korrekturhistorie für beide
  Seiten sichtbar, Konfidenz im Protokoll.
* **Grenze:** Kamera-Erkennung **kann Betrug nicht verhindern** (Kamera umdrehen, Video manipulieren,
  manuelle Korrektur). Für **Freizeit- und Privatspiele** reicht das; für **Ranglisten** wären
  zusätzlich serverseitige Plausibilitätsprüfungen und Videoaufzeichnung nötig; für **Turniere**
  ein unabhängiges Kalibrier-/Messprotokoll und Aufsicht. DartKamm ist **nicht turniertauglich**.

### Datenschutz (Abschnitt 17)

* Bildverarbeitung komplett **lokal**; es werden keine Bilder hochgeladen.
* Video verlässt das Gerät **nur** im Online-Spiel direkt zum Gegner (sichtbar im Online-Tab).
* Messmodus-Daten liegen lokal und werden nur per manuellem Export geteilt; Löschen jederzeit möglich.
* **Rechtliche Prüfung nötig** vor einem kommerziellen Angebot: DSGVO-Informationspflichten,
  Verarbeitung von Video Dritter (Mitspieler im Bild), öffentlicher Signalisierungsserver
  (Drittanbieter, Server-Standort), Nutzungsbedingungen, Impressum.

---

## Aufgabe 4 – Risiken (priorisiert)

| # | Risiko | Wahrsch. | Auswirkung | Lösung | Projektgefährdend? |
|---|---|---|---|---|---|
| 1 | Spitzengenauigkeit an Drähten reicht nicht (Fehlwertung T20/S20, D/Out) | hoch | sehr hoch | Vollauflösungs-Verfeinerung, Draht-Sicherheitsabstand → unsicher, 2. Kamera, notfalls nativ mit 4K | **ja**, wenn nicht ≥ 95 % Feldgenauigkeit erreichbar |
| 2 | iOS-Auto-Belichtung erzeugt Fehl-/Nichterkennungen | hoch | hoch | Helligkeitsausgleich; LED-Ring; nativ: Belichtung sperren | teilweise (Ausweg nativ) |
| 3 | Keine offizielle Schnittstelle bei DartCounter/Darts Scorer 180 | **bestätigt** (keine gefunden) | hoch für Ziel 3/4 | eigene Online-Plattform; Partnerschaft anfragen | nein für das Produkt, ja für Ziel 3/4 |
| 4 | Überlappende Darts falsch | mittel | hoch | zweite Kamera, Unsicherheit, Bestätigung | nein |
| 5 | Kamera verrutscht unbemerkt | mittel | hoch | automatische Bewegungserkennung | nein |
| 6 | Öffentlicher PeerJS-Server fällt aus/ändert sich | mittel | mittel | eigenen Signalisierungsserver betreiben | nein |
| 7 | Safari beendet Kamera im Hintergrund / Display aus | hoch | mittel | Wake Lock, Hinweis; nativ | nein |
| 8 | Wärme/Akku bei Dauerbetrieb | mittel | mittel | 15 fps, kleine Analyseauflösung, Netzteil | nein |
| 9 | Gegner-Betrug online | mittel | mittel | Video, Protokoll, nur Freizeitspiele | nein (für Ranglisten ja) |
| 10 | Kein Mac für native Entwicklung | unbekannt | mittel | Web-MVP zuerst; Mac erst bei Bedarf | nein |
| 11 | DSGVO/Haftung bei kommerziellem Betrieb | mittel | hoch | rechtliche Prüfung vor Verkauf | nein, aber Pflicht |

---

## Aufgabe 5 – MVP-Definition

**Ziel:** beweisen, dass die Kerntechnik am **echten Board** genau genug ist – nicht Funktionsumfang.

* **Hardware:** Sisal-Steeldartscheibe, 3 Steeldarts, iPad (Rückkamera), optional iPhone,
  zwei Halterungen/Stative, gleichmäßiges Licht (LED-Ring empfohlen).
* **Software:** DartKamm-Web-App (diese), Safari, HTTPS-Hosting.
* **Funktionen:** 1 Kamera, Kalibrierung, Erkennung, Spitzenverfeinerung, Feldberechnung,
  Unsicherheitsmarkierung, manuelle Korrektur, 501, **Messmodus mit Export**.
* **Testszenarien** (Details in [TESTPLAN.md](TESTPLAN.md)): T20, D20, Bull, 25, Darts an Drähten,
  Darts nebeneinander, verdeckte Darts, Abpraller, Herausziehen, Lichtwechsel, angestoßene Kamera.
* **Erfolgskriterien** (300 Darts, je Kamera-Konfiguration):

| Kennzahl | MVP (1 Kamera) | Ziel (2 Kameras) |
|---|---|---|
| Erkennungsrate (erkannte / geworfene Darts im Board) | ≥ 97 % | ≥ 99 % |
| Feldgenauigkeit der als **sicher** gewerteten Darts | ≥ 97 % | ≥ 99,5 % |
| Anteil „unsicher“ (Rückfrage) | ≤ 15 % | ≤ 5 % |
| Median Spitzenfehler | ≤ 3 mm | ≤ 2 mm |
| Fehlalarme (Dart ohne Wurf) | ≤ 1 pro 100 Aufnahmen | ≤ 0,5 |
| Doppelzählungen | 0 | 0 |
| Latenz Einschlag → Anzeige | ≤ 1,2 s | ≤ 1,2 s |

Wichtig: Eine falsche **sichere** Wertung ist schlimmer als eine Rückfrage. Deshalb wird
„Feldgenauigkeit der sicheren Darts“ getrennt von der Rückfragequote gemessen.

---

## Aufgabe 6 – Entwicklungsplan

| Schritt | Inhalt | Warum jetzt |
|---|---|---|
| 1 | **Spitzenverfeinerung in voller Auflösung, Unsicherheit, Helligkeitsausgleich, Bewegungserkennung, Abpraller** | höchstes Risiko (Genauigkeit) |
| 2 | **Messmodus** + Testplan | ohne echte Messdaten ist jede weitere Arbeit Raten |
| 3 | Ereignismodell v2 mit IDs (Idempotenz) | Grundlage für Integrationen und Online-Integrität |
| 4 | **Du:** 300-Dart-Messung mit 1 Kamera, dann mit 2 Kameras; Export schicken | Entscheidung Web vs. nativ |
| 5 | Auswertung: Fehlerursachen → Erkennung gezielt verbessern; ggf. native Kamera-App | datengetrieben |
| 6 | Spielmodi ausbauen (Cricket, Around the Clock, Sets, First-9, Checkout-%, 180er, Historie) | erst nach bestandener Genauigkeit |
| 7 | Online-Plattform: Gegner-Webansicht ohne Kamera, Räume, Protokoll, Reconnect | Ziel 5/7 |
| 8 | Anfragen an DartCounter/Darts-Scorer-180-Anbieter | parallel möglich, Antwort abwarten |
| 9 | Produktisierung, Datenschutz, rechtliche Prüfung, Geschäftsmodell | erst nach nachgewiesener Machbarkeit |

Schritte 1–3 sind in dieser Runde umgesetzt (siehe unten). Schritt 4 kann nur am echten Board
erfolgen.

---

## Aufgabe 7 – Umgesetzter erster Implementierungsschritt

Begonnen wurde mit dem höchsten Risiko: **Genauigkeit der Spitze und ehrlicher Umgang mit Unsicherheit.**

| Baustein | Datei | Test |
|---|---|---|
| Feinstufe der Spitze in voller Auflösung | `js/detector.js` (`refineTip`), `js/camera.js` | Unit-Test: Fehler < 1,5 px bei 6 px Grobfehler; Browser-Test mit Testvideo: Abweichung 0,2–0,5 mm (synthetisch) |
| Helligkeitsausgleich (iOS-Autobelichtung) | `medianOffset` | Unit-Test: Helligkeitssprung +35 erzeugt keinen Dart, Dart trotz Sprung erkannt |
| Abpraller (verschwundener Dart mit Ort) | Detektor `removal.at`, App `onRemoval` | Unit-Test + Browser-Test |
| Kamera verschoben | `findShift`, Kalibrierbild wird gespeichert | Unit-Test (3/−2 px exakt gefunden) + Browser-Test (9 px) |
| Unsicherheit: Drahtabstand vs. Messunsicherheit, Kamera-Uneinigkeit | `wireDistance`, `fusion.assess` | Unit-Tests |
| Rückfrage-UI, keine automatische Weitergabe unsicherer Darts | `js/app.js` | Browser-Test: Dart 0,4 mm am Draht → Rückfrage; Ziehen schaltet nicht weiter |
| Ereignisse v2 mit `eventId`/`matchId`, Nachsenden, Deduplizierung | `js/api.js`, `bridge/server.js` | Browser-Test mit Bridge-Ausfall: jedes Ereignis genau einmal |
| Uhrabgleich iPhone↔iPad (für Latenzmessung) | Ping/Pong in `js/app.js` | indirekt (Latenz im Messmodus) |
| Messmodus mit Kennzahlen und Export | `js/measure.js` | Unit-Test |

**Nachtrag – Grundsatz „nichts raten“ (Anforderung des Nutzers):** Unsichere Darts werden nicht mehr
vorläufig mit dem wahrscheinlichsten Wert gezählt, sondern bekommen **keinen Wert** („Punkte nicht
erkannt“). Die Sicherheitsschwelle wurde verschärft: Abstand zum Draht ≥ 2 × Messunsicherheit + 1 mm,
Formsicherheit ≥ 0,4, beide Kameras müssen dasselbe Feld sehen. Gewertet wird erst nach einer
Korrekturzeit (Standard 5 s). „100 % sicher“ kann ein Kamerasystem physikalisch nicht garantieren –
die Schwelle macht Fehlwertungen aber deutlich unwahrscheinlicher, zum Preis von mehr Rückfragen.
Wie oft das am echten Board vorkommt, zeigt der Messmodus („Nicht erkannt (Rückfrage)“).

**Ergebnisse aus synthetischen Tests sagen nichts über echte Scheiben aus.** Der nächste Schritt ist
die Messung nach [TESTPLAN.md](TESTPLAN.md) – mit 1 Kamera, dann mit 2 Kameras.
