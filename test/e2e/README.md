# Browser-Tests mit simuliertem Kamerabild

Chromium bekommt ein erzeugtes Video (Y4M) als „Kamera“. Das prüft die komplette Kette
Kamera → Erkennung → Feinstufe → Fusion → Spiel → Schnittstelle. **Ersetzt keine Messung an einer
echten Scheibe** (siehe docs/TESTPLAN.md).

```bash
npm start &                                   # App auf http://localhost:8080
(cd bridge && npm install && npm start) &     # Bridge auf Port 8787
mkdir -p /tmp/dartcam-e2e
node test/e2e/gen-video-normal.cjs /tmp/dartcam-e2e/board.y4m       # T20, D12, 25, Ziehen
node test/e2e/gen-video-schwierig.cjs /tmp/dartcam-e2e/board2.y4m   # Draht, Abpraller, Kamera verschoben
node test/e2e/normal.cjs /tmp/dartcam-e2e
node test/e2e/schwierig.cjs /tmp/dartcam-e2e
node test/e2e/gen-video-bulloff.cjs /tmp/dartcam-e2e/board3.y4m
node test/e2e/bulloff.cjs /tmp/dartcam-e2e          # Ausbullen per Kamera
node test/e2e/zaehler-bot.cjs /tmp/dartcam-e2e      # Spieler anlegen, Ausbullen per Tippen, Spiel gegen Profi-Bot
node test/e2e/around-the-clock.cjs                  # Around the Clock gegen den Bot, Statistik, Profil
node test/e2e/cricket-heatmap-sicherung.cjs /tmp/dartcam-e2e   # Cricket gegen Bot, Heatmap, Sicherung speichern/laden
node test/e2e/weitere-spiele.cjs /tmp/dartcam-e2e    # 121 (Dialog, gegen Bot), Shanghai, Halve-It, Bob's 27, Highscore
node test/e2e/checkout-trainer-verlauf.cjs          # Checkout-Trainer (gleiche Aufgaben für alle), „Entwicklung“ mit Diagramm
node test/e2e/manueller-modus.cjs                   # Manueller Dartmodus: ohne Kameradienste, großes Tastenfeld, Sets, Bildschirmgrößen
node test/e2e/darstellung.cjs                       # Darstellung: 13 Bildschirmgrößen, beide Modi, alle Spiele und Dialoge – nichts ragt heraus oder ist abgeschnitten, auch mit Netlifys Abzeichen
node test/e2e/gen-video-normal.cjs /tmp/dartcam-e2e/board-einzeln.y4m einzeln   # Darts einzeln ziehen (kleine Hand)
node test/e2e/weiter-vor-ziehen.cjs /tmp/dartcam-e2e board-einzeln.y4m           # „Weiter“ vor dem Ziehen → kein Phantom-Dart
node test/e2e/weiter-vor-ziehen.cjs /tmp/dartcam-e2e                             # dasselbe mit dem normalen Video

# Mehrere Kameras (2–4): braucht einen lokalen Verbindungsserver (PeerJS) auf 127.0.0.1:9000,
# z. B. node -e "require('peer').PeerServer({port:9000,path:'/',host:'127.0.0.1'})"
node test/e2e/gen-video-ansicht.cjs /tmp/dartcam-e2e/boardB.y4m '[1.05,0.28,0.12,0.82]' '[[-60,-55],[55,-65],[-60,-45]]'
node test/e2e/gen-video-ansicht.cjs /tmp/dartcam-e2e/boardC.y4m '[0.95,-0.25,-0.15,0.85]' '[[55,-60],[-50,-70],[60,-40]]'
node test/e2e/gen-video-ansicht.cjs /tmp/dartcam-e2e/boardD.y4m '[0.85,0,0,1.05]' '[[12,-70],[18,-68],[-14,-66]]'
# Alle Kameras beginnen auf ein gemeinsames Startsignal, damit sie denselben Einschlag auch gleichzeitig sehen
node test/e2e/mehrere-kameras.cjs /tmp/dartcam-e2e 3              # iPad + 2 Zusatzkameras
node test/e2e/mehrere-kameras.cjs /tmp/dartcam-e2e 4              # iPad + 3 Zusatzkameras
BADCAM=1 node test/e2e/mehrere-kameras.cjs /tmp/dartcam-e2e 4     # eine Kamera falsch kalibriert → wird überstimmt

# Übertragung, Live-Video, Hintergrund (Bridge auf :8787, PeerServer auf 127.0.0.1:9000). Die Tests mit Bridge
# (userscript, hintergrund) nacheinander starten: Sie hören sonst die Ereignisse des anderen mit
node test/e2e/uebertragung-bestaetigung.cjs                    # eigene Bridge mit Token auf :8788: Bestätigung, Wiederholung, Abbruch, Neustart, Abgleich, Freigabe, Probelauf
node test/e2e/eintrag-hilfe.cjs                                # Eintrag-Hilfe DartCounter/Darts Scorer 180, Gegner in anderer App (ohne die echten Apps; ohne Bridge)
node test/e2e/userscript.cjs                                   # Userscript: eigene Seite ja, DartCounter-Seite nein; Ablehnung, Wiederholung, Neuladen, Korrektur
node test/e2e/live-video.cjs /tmp/dartcam-e2e                  # 2 Perspektiven an Gegner + Zuschauer-Link, Synchronisation
node test/e2e/hintergrund.cjs /tmp/dartcam-e2e                 # App-Wechsel nachgestellt, Kamera-Neustart nur nach Tipp

# Bluetooth-Verwaltung (ohne Server, ohne Hardware: Safari-artig ohne Web Bluetooth, nachgebautes Web Bluetooth + GoPro, Modul-Ausfall)
node test/e2e/bluetooth-ui.cjs /tmp/dartcam-e2e

# Mehrere Kameras an einem Gerät (USB-Hub nachgebaut + drei getrennte Chromium-Testkameras; ohne Server)
node test/e2e/usb-hub.cjs /tmp/dartcam-e2e

# Actioncam mit 150°-Fischauge: Feinabgleich misst die Verzeichnung, Erkennung mit/ohne Korrektur (ohne Server)
node test/e2e/gen-video-normal.cjs /tmp/dartcam-e2e/board-fisch.y4m fisch
node test/e2e/fischauge.cjs /tmp/dartcam-e2e

# Tastenfeld: Double/Triple, 25, Bull, Korrektur, Triple-Bull abgelehnt, Ein-/Ausklappen gemerkt
node test/e2e/tastenfeld.cjs /tmp/dartcam-e2e

# Weiter spielen: Legs einstellen, Start erst mit „Weiter“, Beginner wechselt, Gesamtstand (auch nach Neuladen)
node test/e2e/weiterspielen.cjs /tmp/dartcam-e2e

# Seite bleibt beim Eintippen stehen (Safari-Verhalten nachgestellt), eigenes Scrollen bleibt frei
node test/e2e/seite-bleibt-stehen.cjs                          # andere Adresse: BASE=http://localhost:8081

# Fehler aus der Gesamtkontrolle (Oberfläche, Wertung, Statistik, Schnittstelle, Kamera aus, Kameraverwaltung, ungültige
# Zahlenfelder und Enter-Taste in Dialogen, Kameranamen, Kalibrieren ohne Bild, Einzelansicht der Spieler) – jeder Teil
# schlägt mit dem früheren Stand fehl. Einzelner Teil: Name als Argument, andere Adresse: BASE=…
node test/e2e/kontrolle-fehler.cjs
node test/e2e/kontrolle-fehler.cjs abgleich

# Netz-Ausfälle: WLAN weg (auch mitten im Aufbau der Live-Bilder), Vermittlungsserver weg, Neustart eines Geräts,
# zweites Fenster. Startet einen eigenen PeerJS-Server (Port 9077, anders: PORT=…); PEER = Ordner des npm-Pakets „peer“
PEER=/pfad/zu/node_modules/peer node test/e2e/netz-ausfall.cjs

# 5-s-Korrekturfenster als grüner Streifen rechts: 100 → 80 → 60 → 40 → 20 %, danach wieder voll und ruhig
node test/e2e/timer-streifen.cjs /tmp/dartcam-e2e

# Zentrale Kameraverwaltung „Alle Kameras“: Kamera dieses Geräts + 2 USB-Kameras (Hub nachgebaut) + Zusatzgerät
# (zweiter Browser). Braucht App auf :8080 und PeerServer auf 127.0.0.1:9000, board.y4m + boardB.y4m.
# Prüft echtes Ein/Aus (Videospur beendet, Zusatzgerät hält an und bestätigt), Alle-Aktionen mit Ausnahme,
# Rollen (Übersicht/Kontrolle/Live), Vorschau pausieren/groß, Umbenennen, Auflösung, stehendes Bild,
# Kabel gezogen (Warnung), schnelles Mehrfachtippen, Adresse prüfen, USB hinzufügen, Neuladen, Vergessen.
# Teil 13: Befehl an entferntes Zusatzgerät/unbekannte Kennung abgelehnt (nichts angelegt), A aus → B läuft
# weiter, schnelles A/B-Umschalten (8 Tipps) bleibt je Kamera stimmig, nach Umsortieren trifft A's Schalter nur A.
# Außerdem: Schalter und Knöpfe einer Karte bleiben beim Umschalten an ihrem Platz (Lage gemessen), schnelles
# Tippen öffnet keinen anderen Dialog.
node test/e2e/kameraverwaltung.cjs /tmp/dartcam-e2e

# Zählen ohne Doppelungen: Ansicht 3× verlassen/geöffnet → ein Tipp zählt einmal; dritter Dart schaltet weiter,
# sofortiges (auch mehrfaches) „Weiter“ überspringt Spieler 2 nicht; leere Aufnahme später möglich;
# Kamera-Meldung doppelt zugestellt + zweite Kamera verspätet → ein Dart; Neuladen mitten in der Aufnahme.
# Kamera-Meldungen werden eingespeist – prüft die Verarbeitung, nicht die Bilderkennung.
node test/e2e/zaehlen-integritaet.cjs
```

Erwartet:
* `normal` → Das Testvideo hat nur 640 px Breite (≈ 1,2 px/mm). Mit der ehrlichen Messunsicherheit
  (≈ ±1,8 mm) liegen T20 (4 mm vom Draht) und D12 (2,8 mm) unter der Sicherheitsschwelle und werden
  **nicht** gewertet („Punkte nicht erkannt“, Auswahl angeboten); die 25 wird gewertet. Mit echter
  1080p-Kamera ist der Maßstab 2–3× feiner. Optional 3. Argument `'{"speechLang":"en","commitDelay":false}'`.
* `bulloff` (Video `gen-video-bulloff.cjs`) → Runde 1 beide im 25er-Ring → neu werfen (umgekehrte
  Reihenfolge); Runde 2: Ben ≈ 30 mm, Anna ≈ 20 mm → „Anna beginnt“.
* `schwierig` → beide Darts am Draht nicht gewertet, Ziehen blockiert, nach Auswahl
  Aufnahme `S20,Miss=20`, Warnung „Kamera bewegt“.
Benötigt Playwright mit Chromium.

## Zugangsschutz (privat, nur mit Freigabe-Link)

```bash
node test/e2e/zugang-server.mjs &   # Nachbau des Netlify-Rands mit derselben Zugangslogik, Port 8090
node test/e2e/zugang.cjs            # braucht zusätzlich den PeerJS-Server auf 127.0.0.1:9000
```

Getrennte Browser-Profile spielen die Geräte. Geprüft werden:
- ohne Freigabe nur „Seite nicht gefunden“ (404, kein App-Name) – Seite, Programmdateien und Verwaltung
- Hauptschlüssel und Einmal-Link; ein weitergegebener Link wird abgelehnt
- verstecktes Link-Feld (erscheint erst nach 5 Tipps auf die Überschrift)
- Sperren und Abmelden
- Zuschauer-Link (nur Zuschaueransicht)
- Kopplungs-QR mit Freigabe (das iPhone koppelt sich wirklich)

Nicht geprüft: Safari/iPadOS. Dazu gehört der eigene Cookie-Speicher der Home-Bildschirm-App.

