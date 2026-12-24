# 🎯 DartKamm

Automatisches Punktezählen beim Steeldart mit den Kameras von **iPad und iPhone** –
für Spiele zu Hause, gegen Freunde online und gegen Fremde im Schnellspiel.
Mit offener **Schnittstelle**, um andere Dart-Apps, Overlays oder eigene Programme live anzubinden.

DartKamm ist eine Web-App (PWA): keine Installation aus dem App Store nötig, sie läuft in Safari
und kann über *Teilen → Zum Home-Bildschirm* wie eine normale App gestartet werden.
**Am besten immer dort spielen:** Im Safari-Tab kann Safari gespeicherte Daten lange nicht besuchter Seiten löschen
([B-16](qa/BEKANNTE-PUNKTE.md)).

📄 **Analyse & Planung:** [Machbarkeit, Integrationen, Architektur, Risiken, MVP](docs/MACHBARKEIT.md) ·
[Testplan für die echte Scheibe](docs/TESTPLAN.md) · [Schnittstelle](docs/API.md)

> **Stand:** Alle Tests liefen bisher mit synthetischen Kamerabildern. Die Genauigkeit an einer
> echten Scheibe ist **noch nicht gemessen** – dafür gibt es den Messmodus (Tab *Messung*).

## Funktionen

### Zwei Modi: Manueller Dartmodus und Kameramodus
Auf dem Startbildschirm wählst du, wie gezählt wird. Beide Modi nutzen **dieselbe Spiel-Logik**
(Regeln, Statistik, Spielerprofile, Verlauf) – nur die Eingabe ist anders.

* **Manueller Dartmodus** (✍️): Punkte über ein großes Tastenfeld eingeben – **Single / Double / Triple**,
  1–20, **25**, **50** (Bull), **0** (Miss), *Rückgängig*, *Weiter* (Besuch bestätigen) und die Summen-Eingabe (*Σ Summe*).
  Es wird **keine Kamera** gestartet und **keine Kameraerlaubnis** angefragt; auch die Kopplung mit
  Zusatzgeräten bleibt aus. Darts antippen = **Korrigieren**. Ausbullen geht durch Antippen auf der Scheibe.
  Layout passt sich an: iPhone hoch (Tastenfeld unter dem Spielstand, auf kleinen iPhones 25/50/0 im
  Zahlenraster), iPhone quer und iPad quer (Spielstand links, Tastenfeld rechts mit Besuchs-Übersicht),
  iPad hoch (eine Spalte, große Tasten). Alle Tasten sind mindestens 44 × 44 Punkt groß.
* **Spielerwechsel** (manueller Modus, ab zwei Spielern): Nach dem letzten Dart steht knapp eine Sekunde (0,95 s) der Name des
  nächsten Spielers groß im Bild und verschwimmt dann leicht. Solange nimmt die App **keine Eingabe** an – kein vierter Dart, kein Dart beim falschen
  Spieler; danach ist der Nächste dran. „Weiter“ ist nicht mehr nötig. Vertippt? *Rückgängig* gilt auch während der
  Einblendung und danach. Steht nach *Rückgängig* wieder eine volle Aufnahme da, schaltet nichts von selbst: Dart antippen
  und korrigieren, dann „Weiter“. Ist Leg oder Spiel zu Ende, kommt keine Einblendung. „Bewegung reduzieren“ am Gerät
  zeigt den Namen kürzer (0,6 s) und ohne Verschwimmen. Allein bleibt es beim Korrekturfenster.
* **Kameramodus** (🎯): wie bisher – Kameras erkennen die Treffer, Tastenfeld und Scheibe zum Korrigieren.
* **Wechseln** über den Knopf oben (✍︎ Manuell / 📷 Kamera). Mitten im Spiel fragt die App nach; das Spiel
  bleibt erhalten. Beim Wechsel in den manuellen Modus werden die Kameras dieses Geräts angehalten (ihre
  Auswahl bleibt gespeichert) und Kamera-Treffer zählen nicht mehr; zurück im Kameramodus starten sie wieder.
* **Spiel fortsetzen:** Läuft ein Spiel, zeigt der Startbildschirm „▶ Spiel fortsetzen“ mit Modus und Spielern.
* **Letzte zwei Runden:** Neben dem Rest (z. B. 501) steht blass, was der Spieler in seinen letzten zwei Runden
  im laufenden Leg geworfen hat (neueste oben) – in beiden Modi und allen Spielarten (X01/121/Checkout: Punkte oder
  „Bust“, Cricket: Marks „M“, Around the Clock: Felder weiter, Bob's 27: +/−, Halve-It: ½ beim Halbieren).
* **Caller aus/an:** Oben im Spielbildschirm schaltet 🔊/🔇 die Ansagen mit einem Tipp aus oder wieder an
  (in beiden Modi; wird gemerkt; dieselbe Einstellung wie „Punkte ansagen“ unter ⚙︎). Beim Ausschalten
  verstummt auch eine gerade laufende Ansage sofort.

### Eigener Dart-Zähler
* **Spieler anlegen** (👥): Profile mit Gesamtstatistik – Spiele, Siege, Average, First 9, 180er, 140+,
  100+, höchstes Checkout, Checkout-Quote – und **Spielverlauf** der letzten Spiele.
* **Neues Spiel** mit bis zu 8 Teilnehmern: Profile, Gäste und **Bots** beliebig gemischt,
  Reihenfolge per ↑/↓. Spielmodi:
  * **X01:** 101–1001 (inkl. 701 und 901), Double/Master/Single Out, Double In, Legs und **Sätze**
    („Sätze zum Sieg“ 2–7; dann gilt „Legs je Satz“, im neuen Satz zählen die Legs wieder ab 0 und der
    Beginner des Satzes wechselt).
  * **Around the Clock:** Felder 1–20 der Reihe nach treffen, optional **Bull zum Abschluss**.
    Wählbar, was zählt (Single/Double/Triple, nur Doubles, nur Triples) und **Springen**
    (Double = 2, Triple = 3 Felder weiter; über Bull wird nie hinweggesprungen). Das aktuelle Ziel
    leuchtet auf der Scheibe, jede Aufnahme zeigt „✓ Treffer“ und „+N Felder weiter“, angesagt wird
    das nächste Ziel. Statistik: Trefferquote, Darts pro Feld, bestes Leg – auch im Spielerprofil.
    Bot, Ausbullen, Kamera, Korrekturzeit und Online-Spiel funktionieren wie bei X01.
  * **Cricket:** 15–20 und Bull je dreimal treffen (Single = 1, Double = 2, Triple = 3 Marks; 25 = 1,
    Bull = 2). **Standard:** Treffer auf eigene geschlossene Felder bringen Punkte, solange ein Gegner
    sie offen hat; es gewinnt, wer alles zu und nicht weniger Punkte hat. **Cut-Throat:** die Punkte
    bekommen die Gegner; es gewinnt, wer alles zu und nicht mehr Punkte hat. Cricket-Tafel mit
    ⁄ ✕ ⊗, MPR (Marks pro Aufnahme), Ansage der Marks, Bot spielt mit.
  * **Training & Party** (`js/training.js`):
    * **121 Checkout:** ein Ziel (Start 61–170, Standard 121) mit 9 Darts auschecken, Double Out, Überwerfen wie
      bei X01. Geschafft → Ziel +1 (höchstens 170); nicht geschafft → gleiches Ziel oder zurück aufs Startziel
      (wählbar). Anzahl Versuche und Darts je Versuch (6/9/12) wählbar. Checkout-Weg wird angezeigt.
    * **Checkout-Trainer:** zufällige Restwerte (Bereich 2–170, 2–40, 41–100 oder 101–170) mit Double Out
      auschecken, 3/6/9 Darts je Finish, 10–50 Finishes. Nur Werte, die mit 3 Darts gehen (also nicht 159, 162,
      163, 165, 166, 168, 169). Alle Spieler bekommen dieselben Finishes in derselben Reihenfolge (aus der
      Spiel-ID abgeleitet, also auch online gleich). Ergebnis: Erfolgsquote in %, dazu Ø Darts je Checkout und
      Quote je Bereich (2–40, 41–80, 81–120, 121–170).
    * **Bob's 27:** Doppel-Training. Start mit 27 Punkten, Runde für Runde D1 … D20 (und Bull). Jeder Treffer
      bringt den Wert des Doppels, ohne Treffer wird er abgezogen; unter 0 ist man raus (abschaltbar).
    * **Shanghai:** Runde 1 zählt nur die 1, Runde 2 nur die 2 … (1–7 oder 1–20). Single, Double und Triple
      derselben Zahl in einer Aufnahme = Shanghai, sofort gewonnen (abschaltbar).
    * **Halve-It:** 12, 13, 14, beliebiges Doppel, 15, 16, 17, beliebiges Triple, 18, 19, 20, Bull. Ohne Treffer
      in einer Runde wird der Punktestand halbiert.
    * **Highscore:** 5–20 Aufnahmen, alle Punkte zählen; Summen-Eingabe möglich.
    Das Ziel leuchtet auf der Scheibe (bei „beliebiges Doppel/Triple“ der ganze Ring), jeder Dart zeigt
    „✓ +Punkte“ oder „kein Treffer“. Bot, Ausbullen, Kamera, Korrekturzeit, Rückgängig, nicht erkannte Darts und
    Online-Spiel funktionieren wie bei X01. Spielerprofile zählen je Modus Spiele, Siege und Bestwert
    (wer allein spielt, sammelt Spiele und Bestwerte, aber keine Siege).
  * **Entwicklung über die Zeit** (Spieler → Spieler anklicken): Liniendiagramm je Kennzahl (X01-Average,
    First 9, Checkout-%, ATC-Trefferquote, Cricket-MPR, Checkout-Trainer-Quote, Trainingsergebnisse) mit
    Punkt je Spiel und gleitendem Schnitt über 5 Spiele, Vergleich der ersten mit den letzten 10 Spielen und
    Tabelle zum Aufklappen. Der Spielverlauf speichert dafür bis zu 1000 Spiele.
* **Ausbullen – wer beginnt?** Jeder wirft einen Dart auf die Mitte; die Kamera misst den Abstand zur
  Mitte in mm, der Nähere beginnt und steht danach auch vorne. Ohne Kamera: Stelle auf der Scheibe antippen (±3 mm).
  Gleiches Bull-Feld (beide 25 oder beide 50) oder ein Unterschied kleiner als die Messunsicherheit
  → **neu werfen** in umgekehrter Reihenfolge. Unsicher erkannte Würfe zählen nicht.
  Alternativ: Reihenfolge wie gewählt, zufällig oder Beginner von Hand wählen.
* **Bot-Gegner** in 6 Stärken von *Anfänger* (Ø ~30) bis *Profi* (Ø ~105). Der Bot zielt wie ein
  Spieler (Punkten auf T20, Stellen, Checkout-Wege) und streut normalverteilt; die Streuung jeder
  Stufe ist per Simulation auf ihren Average kalibriert. Er wirft auch beim Ausbullen mit.
* **Eingabe als Summe** (Tastenfeld → *Aufnahme (Summe)*) wie bei üblichen Zähler-Apps, inklusive
  Rückfrage „mit wie vielen Darts?“ beim Checkout; unmögliche Summen (z. B. 179) werden abgelehnt.
* **Statistik am Spielende** und automatische Übernahme in die Spielerprofile.
* **Treffer-Heatmap:** Jeder Dart mit Position (Kamera oder auf der Scheibe angetippt) wird im
  Spielerprofil gespeichert. Die Heatmap zeigt, wo die Darts landen, und wertet die **Streuung um
  Triple 20** aus („im Mittel 4.2 mm nach links und 6.0 mm nach unten“, Streuradius, Triple-20-Quote),
  dazu die Gruppierung ums Bull und die häufigsten Felder. Aufrufbar im Spiel (🎯 Heatmap, nur dieses
  Spiel) und im Spielerprofil (alle bzw. letzte 100/300 Darts). Korrekturen und Rückgängig werden
  berücksichtigt.
* **Datensicherung** (⚙︎ oder 👥): Alle DartKamm-Daten – Spieler, Statistik, Heatmaps, Verlauf,
  Kalibrierungen, Einstellungen, Messprotokoll – als Datei speichern und wieder laden. Beim Laden:
  **Zusammenführen** (Vorhandenes bleibt, Neues kommt dazu; Namensdoppel werden als „… (Import)“
  übernommen) oder **Ersetzen**. Die Geräte-ID und der Kopplungscode werden nie überschrieben.
* **Schnitt-Rechner** live während des Spiels (für den Spieler am Wurf): 3-Dart-Schnitt im Spiel und
  im Leg, First 9, Schnitt der letzten 5 Aufnahmen, Punkte pro Dart, Darts im Leg/Spiel und eine
  Prognose „bei diesem Schnitt noch ≈ N Aufnahmen“. Die laufende Aufnahme zählt sofort mit, nicht
  erkannte Darts nicht. Der Knopf **🧮 Rechner** rechnet frei (z. B. „501 in 18 Darts = 83.5“ oder
  „Wie viele Darts brauche ich bei Schnitt 75?“) und zeigt die Schnitte aller Spieler.
  Ansage des Schnitts einstellbar: aus, nach jedem Leg (Standard) oder nach jeder Aufnahme.
  Alle Schnitte werden mit einer Nachkommastelle und Punkt angezeigt (z. B. 60.6); die deutsche Ansage spricht sie mit Komma („60,6“).

### Kamera und Verbindung

* **Kamera-Erkennung** auf jedem Gerät: erkennt neue Darts per Vorher/Nachher-Vergleich, findet die
  **Spitze** (nicht Barrel oder Flight) und rechnet sie über eine Kalibrierung (Homographie) auf die Scheibe um.
  Zweistufig: grob in kleiner Auflösung, dann fein in voller Kameraauflösung – bis **4K**, gelesen wird nur
  der Ausschnitt um die Scheibe (Full HD als Akku-Sparmodus). Die Kameraliste zeigt die tatsächliche Auflösung.
* **Nichts raten:** Ist sich das System nicht sicher (Spitze zu nah am Draht im Verhältnis zur
  Messunsicherheit – Regel *streng*, *mittel* oder *locker*, siehe Messmodus –, Kameras uneinig,
  Dart herausgefallen, Kamera verschoben), wird **kein Wert**
  genommen. Der Dart erscheint als „?“, die Ansage lautet „Punkte nicht erkannt“ / „Score not
  identified“, und es werden mögliche Felder zur Auswahl angeboten. Bis der Spieler eingetragen hat,
  wird nichts gewertet und es geht nicht weiter – auch nicht beim Ziehen.
* **Ansagen auf Deutsch oder Englisch:** jeder Dart („Triple 20“, „Doppel 16“ / „Double 16“), die
  Aufnahme („100“, „Überworfen“ / „Bust“, „Leg gewonnen“ / „Game shot“) und Hinweise.
* **Korrekturzeit vor dem Werten** (Standard 5 s, einstellbar 1–30 s, abschaltbar): Die Punkte werden
  sofort angesagt, aber erst danach gewertet – also an andere Apps gemeldet und zur nächsten Aufnahme
  geschaltet. Jede Korrektur startet die Zeit neu. Angezeigt als grüner Streifen am rechten Rand, der
  jede Sekunde ein Stück kürzer wird und nach dem Werten wieder voll stehen bleibt. Im manuellen Modus mit
  mehreren Spielern wertet schon der Spielerwechsel nach dem letzten Dart. *Weiter* wertet
  sofort; Bluetooth-Tasten können weiter „Jetzt werten“ auslösen.
* **Robust gegen Belichtungsänderungen** der iOS-Kamera (Helligkeitsausgleich) und Warnung, wenn eine
  **Kamera verrutscht** ist.
* **Messmodus** mit Kennzahlen (Erkennungsrate, Feldgenauigkeit, Spitzenfehler in mm, Fehlalarme,
  Latenz) und JSON-Export – für den Test an der echten Scheibe. Er speichert für jeden Dart den Abstand
  zum Draht und spielt damit die Drahtregeln *streng* (2 × Fehler + 1 mm, Standard), *mittel*
  (1,5 × + 0,5 mm) und *locker* (1 × + 0,5 mm) durch: Lockerer wird nur empfohlen, wenn mindestens
  150 geprüfte Darts vorliegen und kein einziger falsch gezählt worden wäre.
* **Bluetooth (Kameraverwaltung → „Bluetooth-Geräte“):** Steuerung und Zubehör – **nie das Videobild**.
  GoPro über die offizielle Open-GoPro-BLE-Schnittstelle (Aufnahme starten/stoppen, Highlight, Schlafen,
  Akku, Aufnahme-Status, Modell/Firmware, „Aufnahme mit dem Spiel“), andere BLE-Geräte über die
  Standarddienste (Akku, Geräteinfo), Bluetooth-Tasten/Fußpedale (Weiter, Rückgängig, Jetzt werten,
  Kamera-Aufnahme). **Safari auf dem iPad hat kein Web Bluetooth** – dort gehen nur Tasten/Fußpedale
  (Systemkopplung als Tastatur); Kamerasteuerung per Bluetooth braucht Chrome/Edge oder später eine native
  App (Brücke vorbereitet). Details, Grenzen und Testplan: [docs/BLUETOOTH.md](docs/BLUETOOTH.md).
* **Alle Kameras zentral am iPad (Kameraverwaltung → „Alle Kameras“):** jede Kamera als Karte –
  Kamera dieses Geräts (als Hauptkamera gekennzeichnet), USB-Kameras am Hub und gekoppelte Zusatzgeräte,
  auch gerade nicht erreichbare. Je Kamera: echter Status (verbunden, Video kommt an, Bild steht,
  Kalibrierung, wertet mit oder nicht), Livebild (pausierbar, groß), **Aktiv**-Schalter (deaktiviert =
  Aufnahme wird wirklich beendet bzw. am Zusatzgerät angehalten und von dort bestätigt; Treffer werden
  sofort verworfen), Einstellungen (Name, Rolle Wertungs-/Kontroll-/Übersichtskamera, Livebild für
  Zuschauer, Auflösung, Belichtung sperren, Kalibrieren, von Alle-Aktionen ausnehmen) und die Aktionen
  „Alle Kameras aktivieren / Zusatzkameras deaktivieren / verbinden / Verbindungen trennen / neu suchen“.
  Fällt eine Wertungskamera aus, warnt die App deutlich – sie schaltet nie still auf eine andere
  Kalibrierung um. Akku und Signalstärke werden nicht angezeigt, weil der Browser sie nicht liefert.
  Details: [docs/KAMERAVERWALTUNG.md](docs/KAMERAVERWALTUNG.md).
* **Mehrere Kameras an einem Gerät (USB-Hub):** Kameraverwaltung → „Weitere Kameras an diesem Gerät“.
  USB-Webcams oder Actioncams (Webcam-Modus/HDMI-Capture) am Hub – jede mit eigener Erkennung und
  Kalibrierung, alle Treffer in derselben Auswertung, Live-Bild je Kamera. Hub ab → Kameras warten, wieder
  an → sie laufen von selbst weiter (auch mit neuen Kennungen). In Chromium mit 3 Kameras getestet;
  **ob Safari auf dem iPad mehrere USB-Kameras gleichzeitig freigibt, ist ungeprüft** – die App erkennt
  und meldet es, wenn nur eine geht. Details: [docs/USB-KAMERAS.md](docs/USB-KAMERAS.md).
* **Mehrere Kameras kombiniert (2–4, getestet bis 4):** iPad (Hauptgerät) plus beliebig viele
  Zusatzkameras (iPhone, altes Handy, zweites iPad) schauen aus verschiedenen Winkeln.
  * Sind sich die Kameras einig, wird gemittelt.
  * Weicht eine ab (verdeckt, Reflexion, verrutscht), wird sie **nur von einer klaren Mehrheit**
    überstimmt (2 von 3, 3 von 4) – das steht dann im Protokoll („überstimmt: …“).
  * Liegen die Spitzen auseinander, zählt der Schnittpunkt der Dart-Achsen (verdeckte Spitzen werden so
    trotzdem gefunden); unpassende Achsen fallen heraus.
  * Ist nicht entscheidbar, welche Kamera recht hat (z. B. 2:2), gibt es **keinen Wert**, sondern die Rückfrage.
  * Eine verschobene Kamera macht den Dart immer unsicher, auch wenn sie überstimmt wurde.
* **Automatischer Spielerwechsel**, sobald die Darts aus der Scheibe gezogen werden.
* **X01** (101–1001), Double/Master/Single Out, Double In, mehrere Legs, bis zu 8 Spieler,
  3-Dart-Average, Checkout-Vorschläge, Sprachansage der Punkte.
* **Korrektur & manuelle Eingabe:** auf ein Dart-Feld tippen, dann auf die Scheibe oder das Tastenfeld.
* **Weiter spielen nach dem Match:** Unter der Statistik die Anzahl Legs zum Sieg einstellen (− / +),
  dann *Weiter*. Gleiche Spieler und Regeln, der Beginner wechselt, ein Gesamtstand zählt die
  gewonnenen Matches. Es geht erst mit *Weiter* los, nie von selbst; *Neues Spiel* setzt alles zurück.
* **Tastenfeld im Spielbildschirm:** *Double* oder *Triple* antippen (gilt für den nächsten Dart),
  dann die Zahl; *25* = Single-Bull, *Bull* = 50 (Double + 25 ergibt ebenfalls Bull), *0* = daneben.
  Über „Tastenfeld“ ein-/ausklappbar, die Wahl bleibt gespeichert.
* **Online spielen**
  * *Privat:* Spiel erstellen → 5-stelligen Code an Freund schicken → der tritt bei.
  * *Schnellspiel gegen Fremde:* Lobby mit automatischer Gegnersuche (gleicher Spielmodus).
  * Live-Videobild der eigenen Scheibe für den Gegner, Chat, synchroner Spielstand.
  * Verbindung direkt zwischen den Geräten (WebRTC/PeerJS), kein eigener Server nötig.
* **Schnittstelle** für eigene Programme: WebSocket, Webhook, postMessage, dazu eine **Bridge**
  (REST, Server-Sent Events). Ereignisse mit eindeutiger ID (keine Doppelzählung), Nachsenden nach
  Verbindungsabbruch. Modus *Nur Erkennung* leitet Würfe nur weiter. → [API-Dokumentation](docs/API.md)
* **DartCounter / Darts Scorer 180 – Eintrag-Hilfe:** DartKamm zählt und zeigt nach jeder Aufnahme groß, was du dort
  eintippst und welcher Rest danach dort stehen muss. Stimmt er nicht, hält sie an und hilft zurück auf gleichen
  Stand. Einschalten: ⚙ Einstellungen oder Tab *Dart-Apps*. Auch für Online-Spiele dort („+ Gegner in der anderen
  App“). **Automatisch** eintragen darf DartKamm nicht: Beide Anbieter untersagen das ohne schriftliche Zustimmung.
  Für den Gegner gibt es zusätzlich den **Zuschauer-Link**. Belege: [INTEGRATION.md](docs/INTEGRATION.md),
  Anschreiben an die Anbieter: [PARTNERANFRAGE.md](docs/PARTNERANFRAGE.md).
* **Hintergrundbetrieb:** Auf dem iPad hält Safari die Kamera an, sobald DartKamm nicht sichtbar ist.
  DartKamm zeigt dann „Hintergrundbetrieb eingeschränkt“ und meldet die Lücke an angeschlossene Programme.
* **Live-Video:** Im Online-Spiel bekommt der Gegner automatisch **alle Perspektiven** (iPad + iPhone);
  der **Zuschauer-Link** zeigt sie im Browser – mit Spielstand passend zum Bild, Warnung bei schwacher
  Verbindung oder eingefrorenem Bild.
* **Statusanzeigen:** fünf getrennte Anzeigen (Kamera-Erkennung, Punkteberechnung, Dart-App/Ziel,
  Live-Video, Gegner) zeigen jederzeit, was wirklich aktiv ist.

## 1. App bereitstellen (HTTPS ist Pflicht)

**Live-Version: https://dartkamm-app.netlify.app** – auf iPad und iPhone in Safari öffnen, dann
*Teilen → Zum Home-Bildschirm*. Neu veröffentlichen: `npm run build:web` erstellt den Ordner `dist/`,
`netlify.toml` enthält die Hosting-Einstellungen.

**Privat:** Die Live-Version ist nur für freigegebene Geräte erreichbar. Wer nur die Adresse kennt (oder sie in Google eingibt),
sieht nur „Seite nicht gefunden“ (Status 404) – ohne App-Namen, ohne Schloss, ohne Eingabefeld.
- Geräte freigeben: auf einem Hauptgerät unter *Einstellungen → 🔒 Zugang & Freigaben* ein Freigabe-Passwort erstellen
  und auf dem neuen Gerät unter `dartkamm-app.netlify.app/freigabe` eingeben. Von außen geht es mit `scripts/zugang.mjs`.
- Passwörter und Geräte-Links gelten einmal. Zuschauer-Links gelten 24 Stunden.
- Technik: Netlify Edge Function `netlify/edge-functions/zugang.js` mit der Logik in `netlify/zugang/core.js`.
  Sie braucht die Umgebungsvariable `DARTKAMM_ZUGANG_SECRET`, einen langen Zufallswert.
- Anleitung und Grenzen: [docs/ZUGANG.md](docs/ZUGANG.md). Lokale Versionen (`npm start`) und Kopien bei anderen Anbietern haben keinen Zugangsschutz.

Safari gibt die Kamera nur auf `https://`-Seiten frei. Möglichkeiten:

**A) Netlify (so läuft die Live-Version)** – die einzige Möglichkeit mit Zugangsschutz. `netlify.toml` enthält alle Einstellungen.

**B) Anderer Webspace (z. B. Cloudflare Pages, GitHub Pages)** – `npm run build:web` ausführen und den Inhalt von `dist/` hochladen.
**Achtung:** Dort gibt es keinen Zugangsschutz – jeder mit der Adresse kann die App öffnen. Der GitHub-Workflow
`.github/workflows/tests.yml` führt deshalb nur die Tests aus und veröffentlicht nichts.

**C) Im eigenen WLAN über die Bridge** – siehe Abschnitt *Bridge mit HTTPS* unten (`--serve-app`).

## 2. Aufbau an der Scheibe

```
              Scheibe
           ┌───────────┐
           │     20    │
   iPad ◣  │ 11  ◎   6 │  ◢ iPhone
           │     3     │
           └───────────┘
   links und rechts auf Bullhöhe, je ≈ 37 cm neben dem Bull, ≈ 53 cm vor der Scheibe
```

* iPad und iPhone **links und rechts** der Scheibe auf Bullhöhe befestigen (Stativ/Halterung), schräg auf das
  Bull gerichtet. Viele Anfänger am Board? Dann beide **unten links und unten rechts** – dort treffen Fehlwürfe
  seltener.
* **Keine Kamera über der Scheibe:** Darts fliegen im Bogen, dort treffen Fehlwürfe am häufigsten. Auch nicht von
  vorne: Dort steht der Werfer im Bild.
* **Mit 3 oder mehr Kameras** (weitere Geräte über *Zusatzkamera* mit demselben Code koppeln) die Kameras auf den
  **unteren Halbkreis** verteilen – bei 3: unten links, direkt unter der Scheibe, unten rechts; bei 4: links und rechts
  etwas tiefer als das Bull, dazu zwei darunter. Die App zeigt die Empfehlung für 1–6 Kameras mit Zentimeter-Angaben
  unter **Kameraverwaltung → „Wo stelle ich die Kameras hin?“**.
* **Ergebnis des Kamera-Simulators** (virtuelle Spiele, [Details](docs/KAMERA-PLATZIERUNG.md)):
  mindestens **2** Kameras (mit einer bleibt ≈ 1 Fehlwertung pro 1000 Darts durch unbemerkt verdeckte
  Spitzen), **3–4** sind der beste Kompromiss, ab 5 kaum noch Gewinn. Blickwinkel **35–45°** zur Senkrechten
  der Scheibe, ≈ 65 cm Abstand. Simulation, keine Messung – an der echten Scheibe zählt der Messmodus.
* **Aufstellungs-Check:** Nach dem Kalibrieren steht in der Kameraliste für jede Kamera der tatsächliche
  Blickwinkel, die Auflösung und ob die ganze Scheibe im Bild ist – mit konkretem Tipp, wenn etwas nicht
  passt. Beim Kalibrieren warnt die App, wenn Punkte vertauscht oder gespiegelt gesetzt wurden.
  Jede Zusatzkamera schickt ein Live-Bild ans iPad – bei 3 Zusatzkameras braucht das iPad etwas
  mehr Leistung und WLAN.
* Die ganze Scheibe muss im Bild sein. Die Geräte dürfen sich danach **nicht mehr bewegen**.
* Gleichmäßiges Licht (z. B. LED-Ring um die Scheibe) verbessert die Erkennung deutlich;
  harte Schatten und wechselndes Tageslicht stören.

## 3. Einrichten

1. **iPad:** App öffnen → *Hauptgerät* → Tab *Kameras* → *Kamera starten* → *Kalibrieren*.
2. **Kalibrieren:** Die vier farbigen Punkte genau auf die Mitte der Doppelfelder **20 (oben),
   6 (rechts), 3 (unten), 11 (links)** ziehen. Die eingeblendeten Ringe und Linien müssen danach
   exakt auf der echten Scheibe liegen. Eine Lupe hilft beim Feinjustieren. Danach **Feinabgleich**:
   Die App sucht die Kanten der Doppel-/Triple-Ringe und Segmentgrenzen (bis zu 800 Stellen) und richtet
   die Kalibrierung daran aus (≈ 0,5 Bildpunkte genau; passiert beim Speichern auch automatisch).
   Übernommen wird das nur, wenn die Kanten sauber passen und kein Punkt mehr als 4 mm wandert.
   **Weitwinkel/Fischauge** (z. B. günstige Actioncams): Der Feinabgleich misst die Verzeichnung an den
   Ringen selbst und rechnet sie heraus („Fischauge-Korrektur“) – siehe [docs/USB-KAMERAS.md](docs/USB-KAMERAS.md).
3. **iPhone:** Den QR-Code auf dem iPad mit der iPhone-Kamera scannen (oder App öffnen →
   *Zusatzkamera* → Code eintippen). Die Kamera startet automatisch → ebenfalls *Kalibrieren*.
4. Scheibe leeren, ggf. *Referenz neu* tippen – fertig. Oben rechts zeigt z. B. `📷 2/2` (kalibrierte /
   verbundene Kameras). Weitere Kameras genauso koppeln; gleiche Geräte heißen „iPhone“, „iPhone 2“ …

Die Kalibrierung wird pro Gerät gespeichert. Nur wenn ein Gerät verschoben wurde, muss neu kalibriert werden.

## 4. Spielen

* Einfach werfen – jeder Dart erscheint nach ca. einer halben Sekunde.
* Nach drei Darts die Darts ziehen → automatisch ist der nächste Spieler dran.
  (Wurden weniger Darts erkannt, zählen die fehlenden als 0 – in den Einstellungen abschaltbar.)
* **Falsch erkannt?** Auf das Dart-Feld (1–3) tippen und dann auf die richtige Stelle der Scheibe
  oder ins Tastenfeld. **Rückgängig** nimmt den letzten Dart zurück, **Weiter** beendet die Aufnahme.
* **Weiter gedrückt, bevor gezogen wurde?** Kein Problem: Bis die Scheibe leer ist (höchstens ca. 8 s,
  jedes erkannte Ziehen verlängert um 4 s) zählen Kamera-Treffer nicht für den nächsten Spieler –
  eine beim Ziehen kurz ruhende Hand wird so nicht zum „Dart“.
* **Ohne Kamera** (nur Antippen/Tastenfeld): Im manuellen Dartmodus mit mehreren Spielern folgt auf den dritten Dart
  gleich der Name des nächsten Spielers (siehe *Spielerwechsel*). Allein und im Kameramodus ohne laufende Kamera schaltet
  DartKamm nach dem Korrekturfenster selbst weiter; *Weiter* bestätigt den Besuch sofort, ohne Korrekturfenster
  (Einstellungen) geht es sofort weiter. Am Leg-Ende wartet die App auf *Weiter*.
* **Neu geladen?** Safari lädt Seiten im Hintergrund gern neu. Ein laufendes lokales Spiel wird
  ständig auf dem Gerät gesichert und beim nächsten Öffnen fortgesetzt (bis 12 Stunden).
* Startet die Kamera mit Darts in der Scheibe, erkennt DartKamm das Ziehen anhand des Kalibrierbilds
  und zählt es nicht als Wurf.
* Vom iPhone aus gehen *Weiter* und *Rückgängig* ebenfalls; es zeigt außerdem den Spielstand.

### Online

Tab **Online**: Namen eintragen, dann

* *Privates Spiel erstellen* → Code an den Gegner schicken, er gibt ihn bei *Beitreten* ein, oder
* *Schnellspiel gegen Fremde* → DartKamm sucht automatisch einen wartenden Spieler mit gleichem Modus.

Jede Seite zählt ihre eigenen Würfe mit der eigenen Kamera; der Spielstand wird synchronisiert,
und das Kamerabild wird live zum Gegner übertragen, damit beide die Würfe sehen. Gespielt wird
immer abwechselnd – Würfe außerhalb des eigenen Zugs werden ignoriert. Das Schnellspiel bringt nur
Spieler mit denselben Regeln zusammen (Modus, Startpunktzahl, In/Out bzw. Variante). Antwortet der
Gegner 15 s lang nicht (App geschlossen, Netz weg), gilt die Verbindung als getrennt und das lokale
Spiel kommt zurück.

### Einstellungen (⚙︎)

| Einstellung | Standard | Wirkung |
|---|---|---|
| Punkte ansagen | an | Sprachausgabe für jeden Dart und jede Aufnahme |
| Sprache der Ansagen | English | English oder Deutsch – betrifft nur die Ansagen (Oberfläche bleibt deutsch) |
| Korrekturzeit vor dem Werten | an, 5 s | Wartezeit bis zur Wertung; aus = sofort werten. Manueller Modus mit mehreren Spielern: gewertet wird beim Spielerwechsel |
| Schnitt ansagen | nach jedem Leg | aus / nach jedem Leg / nach jeder Aufnahme |
| Beim Ziehen fehlende Darts als 0 werten | an | weniger als 3 erkannte Darts beim Ziehen = Rest daneben |

**Sprache der Oberfläche:** Die Oberfläche ist deutsch. Englisch bleiben bewusst: übliche Dart-Begriffe
(Bull, Checkout, Double/Master/Single Out, Straight In, Leg, Bust), die Feldkürzel (S20, D16, T20, Miss)
sowie alle Namen der Schnittstelle (Ereignisse wie `turn_completed`, Felder, Befehle) – eine Übersetzung
würde die Anbindung anderer Programme brechen.

## 5. Schnittstelle & Bridge

Die Bridge ist ein kleiner Node.js-Server für PC, Mac oder Raspberry Pi im selben Netz:

```bash
cd bridge
npm install
npm start                      # http/ws auf Port 8787
```

In DartKamm im Tab *Dart-Apps* die „DartKamm-Schnittstelle“ einschalten und bei *WebSocket-URL* die Adresse der
Bridge eintragen. „Verbindung testen“ zeigt, ob sie antwortet und ein Programm angemeldet ist.
Andere Programme bekommen die Würfe dann über `ws://<pc>:8787/ws?role=client`,
`http://<pc>:8787/api/events` (SSE) oder `GET /api/state` – Details in der [API-Dokumentation](docs/API.md).

**Sicherheit:** Ohne `DARTCAM_TOKEN` nimmt die Bridge Befehle von jedem Gerät im Netz und von jeder Webseite an, die im
Browser auf diesem PC offen ist, und jeder kann die Würfe mitlesen. Für den Dauerbetrieb deshalb immer einen Token setzen
(`DARTCAM_TOKEN=… npm start`) und ihn in der App und in eigenen Programmen eintragen.
Chrome und Edge fragen beim ersten Verbinden nach dem Zugriff auf das lokale Netzwerk – das muss erlaubt werden.

Für **eigene Web-Seiten** gibt es das Userscript `http://<pc>:8787/userscript.user.js`
(Tampermonkey/Violentmonkey). Es trägt jede bestätigte Aufnahme in ein Score-Eingabefeld ein.
**Nur auf Seiten verwenden, deren Nutzungsbedingungen automatisierte Eingaben erlauben** – es ist
keine offizielle Integration irgendeiner Dart-App.

### Bridge mit HTTPS

Weil die App auf dem iPad über HTTPS läuft, akzeptiert Safari nur `wss://`. Zertifikat erzeugen,
z. B. mit [mkcert](https://github.com/FiloSottile/mkcert):

```bash
mkcert -install
mkcert 192.168.1.50 mein-pc.local       # IP/Name des PCs
TLS_CERT=192.168.1.50+1.pem TLS_KEY=192.168.1.50+1-key.pem DARTCAM_TOKEN=geheim npm start -- --serve-app
```

Das mkcert-Stammzertifikat (`mkcert -CAROOT`) per AirDrop auf iPad/iPhone installieren und unter
*Einstellungen → Allgemein → Info → Zertifikatsvertrauenseinstellungen* aktivieren.
Mit `--serve-app` liefert die Bridge auch die App selbst aus: `https://192.168.1.50:8787/app/` – nur die Dateien der App,
nicht den Zertifikatsschlüssel oder andere Dateien im Ordner. Diese Kopie hat keinen Zugangsschutz (jeder im selben WLAN kann sie öffnen).
In der App dann `wss://192.168.1.50:8787/ws` und den Token eintragen.

Alternativ ohne Zertifikat: einen Tunnel nutzen (z. B. `cloudflared tunnel --url http://localhost:8787`)
und die dort angezeigte `https://…`-Adresse (als `wss://…/ws`) verwenden.

## Eigener Verbindungsserver (optional)

Kopplung und Online-Spiele nutzen standardmäßig den kostenlosen öffentlichen PeerJS-Server
nur zum Verbindungsaufbau; die Daten laufen danach direkt zwischen den Geräten.
Für mehr Zuverlässigkeit kann ein eigener Server betrieben werden (`npx peerjs --port 9000`)
und in den *Einstellungen → Eigener Verbindungsserver* eingetragen werden. Alle Mitspieler
müssen dann denselben Server verwenden.

## Hinweise & Grenzen

* **Nicht turniertauglich.** Die Erkennung wurde noch nicht an einer echten Scheibe vermessen.
* Die Erkennung ist bildbasiert und hängt stark von Licht, Kamerawinkel und Kalibrierung ab.
  Mit mehreren Kameras und gutem Licht ist sie zuverlässiger als mit einer [Annahme – am echten Board
  noch nicht gemessen; mit 3–4 Kameras nur mit simulierten Videos getestet]. Trefferkorrektur
  ist jederzeit per Tippen möglich.
* Darts, die sehr dicht an oder hinter einem anderen Dart landen, können verdeckt sein.
* Bei Online-Spielen gegen Fremde zählt jede Seite selbst – das Live-Video dient der Kontrolle.
* Das Schnellspiel nutzt eine einfache Lobby mit 10 Plätzen pro Spielmodus.
* Die Kamera-Erkennung läuft komplett auf dem Gerät; es werden keine Bilder hochgeladen
  (außer dem Live-Video direkt an den Online-Gegner).

## Stand der Umsetzung

**Fertig und automatisch getestet** (mit synthetischen Bildern bzw. im Browser mit simuliertem Kamerabild):
Erkennung inkl. Feinstufe, Helligkeitsausgleich, Abpraller- und Bewegungserkennung, Unsicherheits-
bewertung und Rückfrage, Fusion zweier Kameras, X01-Spiel, Online privat/Schnellspiel mit Video und
Chat, Gerätekopplung iPhone↔iPad mit Uhrabgleich, Schnittstelle v2 mit Deduplizierung und Nachsenden,
Bridge, Messmodus.

**Zwei Modi (23.12.2026):** Manueller Dartmodus und Kameramodus, großes Tastenfeld, Layout für iPhone/iPad
hoch und quer, Sätze im X01. Im Browser geprüft mit `test/e2e/manueller-modus.cjs` (ganzes 501-Spiel mit
Single/Double/Triple/Bull/Miss, Rückgängig, Korrigieren, Bust, Checkout, Fortsetzen und Neuladen; keine
Kamera-Anfrage und keine Verbindung nach außen; Moduswechsel mitten im Spiel; sechs Bildschirmgrößen ohne
seitliches Scrollen, Tasten ≥ 44 px). **Nicht** auf einem echten iPhone/iPad getestet – siehe
[docs/SPIELTEST.md](docs/SPIELTEST.md), Teil M.

**Spielerwechsel (24.12.2026):** Einblendung und Eingabesperre im manuellen Modus, geprüft mit `test/turnchange.test.js` und
`test/e2e/spielerwechsel.cjs` (alle Eingabewege, schnelles Tippen, Leg- und Spielende, Rückgängig, Korrektur, neues Spiel,
Verlassen, Neuladen, Bot, alle Spielarten, sieben Bildschirmgrößen) und `test/e2e/spielerwechsel-zufall.cjs` (wahllose
Eingaben gegen eine zweite, unabhängige Rechnung). Dabei behoben: Ohne Kamera wurde eine Aufnahme mit zwei
Darts gewertet, wenn der dritte in der Korrekturzeit zurückgenommen wurde; ein langer Name ohne Leerzeichen machte die Seite
breiter als den Bildschirm. **Nicht** auf einem echten iPhone/iPad getestet.

**Zweite Prüfung (28.11.2026)** – gefunden, im Test nachgestellt und behoben:

| Fehler | Behebung | Test |
|---|---|---|
| Darts einzeln gezogen, nachdem *Weiter* gedrückt war → bis zu 3 „nicht erkannte“ Phantom-Darts beim nächsten Spieler | keine neue Referenz mehr bei Spielerwechsel; Kamera-Treffer zählen nicht, solange gezogen wird | Browser: `weiter-vor-ziehen.cjs` mit Video „einzeln“ (vorher 3 Phantom-Darts, jetzt 0) |
| Kamera startet mit Darts in der Scheibe → Ziehen wurde als Dart gewertet | Vergleich mit dem Kalibrierbild | Unit (schlug vorher fehl) |
| Langsamer Lichtwechsel konnte einen Dart verschlucken | Vergleichsbild wird bei ruhiger, leerer Scheibe nachgeführt | Unit (schlug vorher fehl) |
| Online-Gegner verschwindet ohne Abmelden → Gastgeber wartete endlos (> 60 s gemessen) | Lebenszeichen alle 3 s, nach 15 s getrennt | Browser: Trennung nach 15,5 s erkannt |
| Neues Online-Spiel überschrieb die Spielerliste der lokalen Spiele | nur Regeln übernehmen | Browser |
| Nach Verbindungsabbruch passten Spieler und Teilnehmer (Bot/Profil) nicht zusammen | lokales Spiel wird sauber wiederhergestellt | Browser |
| Neuladen der Seite → laufendes Spiel verloren | Spielstand wird laufend gesichert und fortgesetzt | Browser (auch während der Bot wirft) |
| Schnellspiel brachte z. B. Cricket- und 501-Spieler zusammen | Lobby je Regelwerk | – |
| „Weiter“-Wunsch konnte in die nächste Aufnahme rutschen; Rückgängig über die Aufnahmegrenze meldete eine falsche Wertung | an die Aufnahme gebunden; nur vorwärts werten | Unit |
| Summen-Aufnahme ließ sich als Einzeldart „korrigieren“ | gesperrt, Hinweis „Rückgängig“ | Unit |
| Online-Gast: Tipp bei voller Aufnahme ging verloren bzw. hätte den Gegner getroffen | Hinweis statt Weiterschalten | Browser |
| Stechen beim Ausbullen nur zwischen Bots blieb hängen | Bots werfen selbst neu | Browser |
| Kamera: zwei Analyse-Schleifen nach Neustart, ungültige gespeicherte Kamera, Drehen des Geräts, von iOS beendete Kamera | eine Schleife; Standardkamera; Hinweis „neu kalibrieren“; automatischer Neustart | nur Code-Prüfung – braucht ein echtes iPhone/iPad |
| iOS: Ansagen der Kamera blieben stumm, bis einmal per Tippen gesprochen wurde | Sprachausgabe beim ersten Antippen freigeschaltet | nur Code-Prüfung – braucht ein echtes iPhone/iPad |
| Sicherung/Messdaten auf iPhone/iPad (Home-Bildschirm-App) | Teilen-Menü („In Dateien sichern“), sonst Download | Download im Browser getestet; Teilen-Menü braucht ein echtes Gerät |
| Speicher voll wurde still ignoriert | einmalige Warnung | – |
| Ohne Kamera musste nach jeder Aufnahme *Weiter* gedrückt werden | automatisch nach dem Korrekturfenster (seit 24.12.2026 im manuellen Modus: mit Einblendung gleich nach dem letzten Dart) | Browser |

**Nachtprüfung (29.11.2026)** – Code Zeile für Zeile durchgesehen, jeder Fehler vorher im Test nachgestellt:

| Fehler | Behebung | Test |
|---|---|---|
| „Weiter“ mit 2 Darts: der fehlende Dart zählte nicht (T20, T20 → Schnitt 180 statt 120), ebenso Trefferquote/MPR | fehlende Darts zählen als Darts mit 0 | Unit (X01, ATC, Cricket) |
| Ein kleiner Störfleck (4 × 4 px) verschob die erkannte Spitze in 83 % der Fälle um > 5 px | nur Teile auf der Dart-Achse gehören zum Dart (jetzt 5,7 %); alle Testvideos unverändert | Unit + 2000 Zufallsdarts + 7 Videos |
| Mehr Kameras → mehr Rückfragen (6 Kameras: 46 % statt 58 % automatisch) | Standardfehler des Mittelwerts statt größtem Abstand | Simulator: jetzt 67 %, 0 % falsch |
| Bridge stürzte bei einer ungültigen Anfrage ab (z. B. `GET //`) | Anfragen abgesichert | gegen laufende Bridge |
| Ausgefallene Zusatzkamera blieb minutenlang „verbunden“ | nach 15 s ohne Lebenszeichen abgemeldet | Unit |
| Ringe und letzter Treffer fehlten im Live-Bild der Zusatzkameras (Kalibrierung kam nicht an) | vollständige Kamera-Info weitergeben | Browser (vorher 0, jetzt ≈ 1600 gezeichnete Pixel) |
| Beschädigte Sicherungsdatei: technische Fehlermeldung bzw. Spieler ohne Namen gespeichert | ungültige Einträge werden übersprungen und gezählt | Unit |
| Bei 8 Spielern wurde die Seite auf dem iPhone 1207 px breit (Cricket-Tafel, Endstatistik) | eigener Scrollbereich | Browser (jetzt 390 px) |
| Gespiegelt gesetzte Kalibrierpunkte wurden ohne Warnung gespeichert (Zahlen falsch, Ringe passen trotzdem) | Warnung beim Kalibrieren, Speichern nur nach Bestätigung | Unit + Browser |
| Feinstufe verglich nach Lichtnachführung mit veraltetem Bild; Service Worker speicherte Fehlerseiten; Bridge behielt zurückgenommene Darts | behoben | Unit/Code |

**Prüfung Zählen & mehrere Kameras (13.12.2026)** – jeder Fehler im Test nachgestellt; der Test schlug mit
dem alten Code fehl. Details: [AUDIT-ZAEHLEN-KAMERAS.md](docs/AUDIT-ZAEHLEN-KAMERAS.md). Ablauf für den Test
am echten Board: [SPIELTEST.md](docs/SPIELTEST.md).

| Fehler | Behebung | Test |
|---|---|---|
| iPhone-Meldung kam > 0,9 s nach der iPad-Meldung an → derselbe Dart zählte doppelt | späte Meldungen werden dem schon gewerteten Dart zugeordnet (Zeit + Ort); bei Abweichung Hinweis | Unit + Browser (vorher 3 × T20 = 180, jetzt 60) |
| Doppelt zugestellte Kamera-Meldung zählte erneut; das Spiel nahm dieselbe Dart-Kennung zweimal an | Kennung je Meldung; Spiel lehnt bekannte Kennung ab (X01, ATC, Cricket) | Unit |
| Doppeltes „Weiter“ (automatisch + Knopf, iPhone, Fußpedal) übersprang den nächsten Spieler mit 0 | zweites „Weiter“ binnen 1,5 s bei leerer Aufnahme wird ignoriert (Hinweis) | Browser + Unit |
| Treffer vor „Weiter“ erkannt, danach ausgewertet → zählte für den nächsten Spieler | Erkennungszeit wird mit „Weiter“ verglichen; Hinweis statt Wertung | Browser |
| Befehl an entfernte/unbekannte Kamera legte still einen Eintrag an | klare Meldung, nichts angelegt | Browser |
| Gerät mit nur einer freien Kamera: Umschalten A → B ging nicht mehr | B wartet und startet, sobald A aus ist | Unit |
| Schnelles Umschalten / „Alle trennen“ wurde als „nur eine Kamera“ gedeutet → Mehrkamera-Betrieb gesperrt | selbst gestoppte Kameras zählen nicht als Grenze | Browser + Unit |
| Kamerakarte: Knöpfe sprangen beim Umschalten (bis 45 px) → schneller zweiter Tipp traf „Einstellungen“ | Knopfzeile oben, Knöpfe mit fester Breite, gleich viele Faktenzeilen | Browser (Lage gemessen) |

**Neu:** Kamera-Simulator (1–6 Kameras, virtuelle Spiele, echte Wertungslogik), Aufstellungs-Empfehlung in
der App, Aufstellungs-Check nach dem Kalibrieren, Messmodus getrennt nach Anzahl aufgestellter Kameras.

**Mehrere Kameras (28.11.2026):** Die Auswertung nutzte bisher nur die zwei sichersten Kameras. Jetzt
fließen alle ein (Mehrheit, Ausreißer, robuster Achsenschnitt). Getestet: 11 Unit-Tests für 3–4 Kameras,
Browser mit 2, 3 und 4 simulierten Kameras (gleiches Ergebnis wie vorher bei 2; bei 4 Kameras wurde eine
absichtlich um ≈ 9 mm falsch kalibrierte Kamera bei jedem Dart überstimmt). Am echten Board nicht gemessen.

**Noch nicht umgesetzt / offen:**

| Thema | Status |
|---|---|
| Messung an echter Scheibe | **offen – nur vor Ort möglich** ([Testplan](docs/TESTPLAN.md)) |
| Automatische Scheibenerkennung (ohne 4 Punkte setzen) | teilweise – 4 Punkte grob von Hand, dann automatischer Feinabgleich an den Ringen |
| 4K im Safari auf dem iPhone | angefordert; ob das Gerät im Browser 4K liefert, zeigt die Kameraliste – am Gerät nicht geprüft |
| Belichtung sperren in Safari/iOS | Knopf vorhanden; ob iOS es erlaubt, ist nicht verifiziert |
| Sets; Killer und weitere Partyspiele | nicht umgesetzt (umgesetzt: X01, Around the Clock, Cricket, 121, Checkout-Trainer, Bob's 27, Shanghai, Halve-It, Highscore) |
| Heatmap bei Eingabe über das Tastenfeld | nicht möglich – ohne Position (nur Kamera oder Antippen liefern Positionen) |
| Automatische Sicherung (z. B. in die Cloud) | nicht umgesetzt – Sicherung ist eine Datei, die man selbst speichert |
| Checkout-% bei Eingabe als Summe | nur grob (1 Dart aufs Finish je Checkout); genau nur bei Eingabe einzelner Darts |
| Online-Konten, Ranglisten, unveränderliches Ereignisprotokoll (Hash-Kette) | nicht umgesetzt – Spielerprofile liegen lokal auf dem Gerät |
| Bot im Online-Modus | nicht vorgesehen – Bots spielen nur lokal |
| Lernen aus Korrekturen | nur Datensammlung (Messexport); kein Training |
| Native iOS-App (Swift) | nicht begonnen; Entscheidung nach der Messung, braucht Mac + Xcode |
| Automatische Punkteübertragung an DartCounter / Darts Scorer 180 | **nicht möglich** – von beiden Anbietern ohne Zustimmung untersagt; Ersatz: Eintrag-Hilfe, an den echten Apps noch nicht geprüft ([INTEGRATION.md](docs/INTEGRATION.md)) |
| Kamera im Hintergrund (iPad) | **nicht möglich** mit Safari; Hinweis in der App; Split View am echten iPad ungeprüft |
| Video über das Internet (TURN), echte Geräte | **nicht getestet** – nur lokal mit simulierten Kameras |

## Entwicklung

```bash
npm test             # Rechen- und Logik-Tests, etwa 10 Sekunden
npm run test:alles   # alle Tests mit Browser, Kamerabildern und Netz, etwa 7 Minuten
npm start            # lokaler Server auf http://localhost:8080 (localhost gilt als sicher → Kamera geht)
```

Bei jedem Hochladen auf GitHub laufen die Logik-Tests von selbst, bei Änderungen an der App auch eine Prüfung in Safari.
Anleitung, Testplan, Sicherheit, Veröffentlichen und Wiederherstellen: [`qa/`](qa/README.md).

Aufbau:

| Datei | Inhalt |
|---|---|
| `js/detector.js` | Dart-Erkennung (Differenzbild, Blob-Analyse, Spitze, Herausziehen) |
| `js/camera.js` | Kamera, Vorverarbeitung, Umrechnung Bild → Scheibe |
| `js/calibration.js` | Kalibrier-Dialog |
| `js/calibrefine.js` | Feinabgleich der Kalibrierung an Ringen und Segmentgrenzen |
| `js/bt/` | Bluetooth: Geräteverwaltung, Open GoPro BLE, Standard-GATT, Tasten/Fußpedale, Oberfläche (getrennt von Video und Erkennung) |
| `js/fusion.js` | Zusammenführen mehrerer Kameras, Bewertung „sicher/unsicher“ |
| `js/game.js` | X01-Logik (Legs und Sätze), Statistik, Checkout-Wege, unsichere/bestätigte Darts |
| `js/measure.js` | Messmodus: Protokoll und Kennzahlen |
| `js/commit.js` | Wertung mit Korrekturzeit (nie mit nicht erkanntem Dart) |
| `js/turnchange.js` | Spielerwechsel im manuellen Modus: Zustand und Zeitgeber der Einblendung (die Eingabesperre hängt daran) |
| `js/speech.js` | Ansagen Deutsch/Englisch |
| `js/bot.js` | Bot-Gegner (Zielwahl, Streuung, Stärkestufen) |
| `js/bulloff.js` | Ausbullen: wer beginnt |
| `js/players.js` | Spielerprofile, Gesamtstatistik, Spielverlauf |
| `js/average.js` | Schnitt-Rechner (Live-Schnitt, Rechenhilfen) |
| `js/atc.js` | Spielmodus Around the Clock, Auswahl des Spielmodus |
| `js/cricket.js` | Spielmodus Cricket (Standard, Cut-Throat) |
| `js/training.js` | 121 Checkout, Checkout-Trainer, Bob's 27, Shanghai, Halve-It, Highscore |
| `js/progress.js` | Entwicklung über die Zeit: Kennzahlen je Spiel aus dem Verlauf, gleitender Schnitt, Diagramm (SVG) |
| `js/heatmap.js` | Treffer-Heatmap: Dichtekarte, Streuung um T20/Bull |
| `js/backup.js` | Datensicherung: Export, Prüfung, Zusammenführen/Ersetzen |
| `js/net.js` | Gerätekopplung und Online-Spiele (WebRTC) |
| `js/api.js` | Schnittstelle (WebSocket, Webhook, postMessage) |
| `js/integration/` | Punkteübertragung: Warteschlange, eigene Schnittstelle, Eintrag-Hilfe für DartCounter und Darts Scorer 180, Verlauf, Oberfläche |
| `bridge/` | Bridge-Server und Userscript |
