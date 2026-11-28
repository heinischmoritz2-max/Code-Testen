# 🎯 DartCam

Automatisches Punktezählen beim Steeldart mit den Kameras von **iPad und iPhone** –
für Spiele zu Hause, gegen Freunde online und gegen Fremde im Schnellspiel.
Mit offener **Schnittstelle**, um andere Dart-Apps, Overlays oder eigene Programme live anzubinden.

DartCam ist eine Web-App (PWA): keine Installation aus dem App Store nötig, sie läuft in Safari
und kann über *Teilen → Zum Home-Bildschirm* wie eine normale App gestartet werden.

## Funktionen

* **Kamera-Erkennung** auf jedem Gerät: erkennt neue Darts per Bildvergleich, findet die Spitze
  und rechnet sie über eine Kalibrierung (Homographie) auf die Scheibe um.
* **Zwei Kameras kombiniert:** iPad (Hauptgerät) + iPhone (Zusatzkamera) schauen aus zwei Winkeln.
  Die Treffer werden zusammengeführt – liegen sie auseinander, wird der Schnittpunkt der beiden
  Dart-Achsen verwendet (verdeckte Spitzen werden so trotzdem gefunden).
* **Automatischer Spielerwechsel**, sobald die Darts aus der Scheibe gezogen werden.
* **X01** (101–1001), Double/Master/Single Out, Double In, mehrere Legs, bis zu 8 Spieler,
  3-Dart-Average, Checkout-Vorschläge, Sprachansage der Punkte.
* **Korrektur & manuelle Eingabe:** auf ein Dart-Feld tippen, dann auf die Scheibe oder das Tastenfeld.
* **Online spielen**
  * *Privat:* Spiel erstellen → 5-stelligen Code an Freund schicken → der tritt bei.
  * *Schnellspiel gegen Fremde:* Lobby mit automatischer Gegnersuche (gleicher Spielmodus).
  * Live-Videobild der eigenen Scheibe für den Gegner, Chat, synchroner Spielstand.
  * Verbindung direkt zwischen den Geräten (WebRTC/PeerJS), kein eigener Server nötig.
* **Schnittstelle** für andere Apps: WebSocket, Webhook, postMessage, dazu eine **Bridge**
  (REST, Server-Sent Events, Userscript für Web-Dart-Apps). Modus *Nur Erkennung* leitet
  Würfe nur weiter, wenn eine andere App das Spiel führt. → [API-Dokumentation](docs/API.md)

## 1. App bereitstellen (HTTPS ist Pflicht)

Safari gibt die Kamera nur auf `https://`-Seiten frei. Möglichkeiten:

**A) GitHub Pages (empfohlen, kostenlos)**
Im Repository unter *Settings → Pages → Source* „**GitHub Actions**“ wählen. Der Workflow
`.github/workflows/pages.yml` testet und veröffentlicht die App bei jedem Push auf `main`.
Die Adresse lautet dann `https://<benutzername>.github.io/<repo>/`.
(Bei privaten Repositories setzt GitHub Pages ein kostenpflichtiges Konto voraus – alternativ B.)

**B) Netlify / Cloudflare Pages / beliebiger Webspace** – einfach den Ordner (ohne `bridge/node_modules`)
hochladen. Es gibt keinen Build-Schritt.

**C) Im eigenen WLAN über die Bridge** – siehe Abschnitt *Bridge mit HTTPS* unten (`--serve-app`).

## 2. Aufbau an der Scheibe

```
              Scheibe
           ┌───────────┐
           │     20    │
   iPad ◣  │ 11  ◎   6 │  ◢ iPhone
  (links,  │     3     │   (rechts,
  ~40 cm)  └───────────┘    ~40 cm)
```

* iPad und iPhone **seitlich neben** der Scheibe befestigen (Stativ/Halterung), etwa 30–50 cm
  Abstand, leicht schräg auf die Scheibe gerichtet. Am besten etwa 90° zueinander versetzt –
  z. B. iPad unten links, iPhone oben rechts.
* Die ganze Scheibe muss im Bild sein. Die Geräte dürfen sich danach **nicht mehr bewegen**.
* Gleichmäßiges Licht (z. B. LED-Ring um die Scheibe) verbessert die Erkennung deutlich;
  harte Schatten und wechselndes Tageslicht stören.

## 3. Einrichten

1. **iPad:** App öffnen → *Hauptgerät* → Tab *Kameras* → *Kamera starten* → *Kalibrieren*.
2. **Kalibrieren:** Die vier farbigen Punkte genau auf die Mitte der Doppelfelder **20 (oben),
   6 (rechts), 3 (unten), 11 (links)** ziehen. Die eingeblendeten Ringe und Linien müssen danach
   exakt auf der echten Scheibe liegen. Eine Lupe hilft beim Feinjustieren.
3. **iPhone:** Den QR-Code auf dem iPad mit der iPhone-Kamera scannen (oder App öffnen →
   *Zusatzkamera* → Code eintippen). Die Kamera startet automatisch → ebenfalls *Kalibrieren*.
4. Scheibe leeren, ggf. *Referenz neu* tippen – fertig. Oben rechts zeigt `📷 2/2` beide Kameras an.

Die Kalibrierung wird pro Gerät gespeichert. Nur wenn ein Gerät verschoben wurde, muss neu kalibriert werden.

## 4. Spielen

* Einfach werfen – jeder Dart erscheint nach ca. einer halben Sekunde.
* Nach drei Darts die Darts ziehen → automatisch ist der nächste Spieler dran.
  (Wurden weniger Darts erkannt, zählen die fehlenden als 0 – in den Einstellungen abschaltbar.)
* **Falsch erkannt?** Auf das Dart-Feld (1–3) tippen und dann auf die richtige Stelle der Scheibe
  oder auf *Eingabe*. **Rückgängig** nimmt den letzten Dart zurück, **Weiter** beendet die Aufnahme.
* Vom iPhone aus gehen *Weiter* und *Rückgängig* ebenfalls; es zeigt außerdem den Spielstand.

### Online

Tab **Online**: Namen eintragen, dann

* *Privates Spiel erstellen* → Code an den Gegner schicken, er gibt ihn bei *Beitreten* ein, oder
* *Schnellspiel gegen Fremde* → DartCam sucht automatisch einen wartenden Spieler mit gleichem Modus.

Jede Seite zählt ihre eigenen Würfe mit der eigenen Kamera; der Spielstand wird synchronisiert,
und das Kamerabild wird live zum Gegner übertragen, damit beide die Würfe sehen. Gespielt wird
immer abwechselnd – Würfe außerhalb des eigenen Zugs werden ignoriert.

## 5. Schnittstelle & Bridge

Die Bridge ist ein kleiner Node.js-Server für PC, Mac oder Raspberry Pi im selben Netz:

```bash
cd bridge
npm install
npm start                      # http/ws auf Port 8787
```

In DartCam unter *Schnittstelle → WebSocket-URL* die Adresse der Bridge eintragen.
Andere Programme bekommen die Würfe dann über `ws://<pc>:8787/ws?role=client`,
`http://<pc>:8787/api/events` (SSE) oder `GET /api/state` – Details in der [API-Dokumentation](docs/API.md).

Für **Web-Dart-Apps** im Browser gibt es das Userscript `http://<pc>:8787/userscript.user.js`
(Tampermonkey/Violentmonkey). Es trägt jede erkannte Aufnahme automatisch in das Score-Feld der
Seite ein – so kann man auf Online-Plattformen, die eine Score-Eingabe haben, mit Kameraerkennung spielen.
Das Eingabefeld (`INPUT_SELECTOR`) muss einmalig für die jeweilige Seite angepasst werden.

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
Mit `--serve-app` liefert die Bridge auch die App selbst aus: `https://192.168.1.50:8787/app/`.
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

* Die Erkennung ist bildbasiert und hängt stark von Licht, Kamerawinkel und Kalibrierung ab.
  Mit zwei Kameras und gutem Licht ist sie deutlich zuverlässiger als mit einer. Trefferkorrektur
  ist jederzeit per Tippen möglich.
* Darts, die sehr dicht an oder hinter einem anderen Dart landen, können verdeckt sein.
* Bei Online-Spielen gegen Fremde zählt jede Seite selbst – das Live-Video dient der Kontrolle.
* Das Schnellspiel nutzt eine einfache Lobby mit 10 Plätzen pro Spielmodus.
* Die Kamera-Erkennung läuft komplett auf dem Gerät; es werden keine Bilder hochgeladen
  (außer dem Live-Video direkt an den Online-Gegner).

## Entwicklung

```bash
npm test          # Tests für Geometrie, Homographie, Erkennung, Spiellogik, Fusion
npm start         # lokaler Server auf http://localhost:8080 (localhost gilt als sicher → Kamera geht)
```

Aufbau:

| Datei | Inhalt |
|---|---|
| `js/detector.js` | Dart-Erkennung (Differenzbild, Blob-Analyse, Spitze, Herausziehen) |
| `js/camera.js` | Kamera, Vorverarbeitung, Umrechnung Bild → Scheibe |
| `js/calibration.js` | Kalibrier-Dialog |
| `js/fusion.js` | Zusammenführen mehrerer Kameras |
| `js/game.js` | X01-Logik, Statistik, Checkout-Wege |
| `js/net.js` | Gerätekopplung und Online-Spiele (WebRTC) |
| `js/api.js` | Schnittstelle (WebSocket, Webhook, postMessage) |
| `bridge/` | Bridge-Server und Userscript |
