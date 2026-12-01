# Bluetooth in DartKamm – Kamerasteuerung, Status und Zubehör (kein Video)

Stand: 01.12.2026 · Code: `js/bt/` · Tests: `test/bluetooth.test.js` (27 Tests), Browser-Test siehe Abschnitt 10.

**Kurzfassung**

* Bluetooth steuert Kameras und Zubehör: Aufnahme, Highlight, Schlafen, Status, Akku, Tasten/Fußpedale.
  **Das Videobild für die Dart-Erkennung kommt nie über Bluetooth.** Es läuft weiter über die bisherigen
  Wege (Kamera des Geräts, USB/HDMI-Capture, Zusatzkamera per WebRTC im WLAN).
* Erste vollständige Integration: **GoPro über Open GoPro BLE** (offizielle, öffentliche Spezifikation von GoPro).
* **Auf dem iPad in Safari gibt es kein Web Bluetooth.** Dort funktionieren nur Bluetooth-Tasten und
  Fußpedale (über die Systemkopplung als Tastatur). Kamerasteuerung per Bluetooth geht im Browser nur mit
  Chrome/Edge (Android, Windows, macOS, ChromeOS) oder auf iOS mit einem Browser mit eigenem Web Bluetooth –
  oder später mit einer nativen iPad-App (CoreBluetooth, Brücke ist vorbereitet, Abschnitt 7).
* Ein Bluetooth-Fehler oder fehlendes Bluetooth hält weder Erkennung noch Wertung noch Video auf (getestet).

---

## 1. Bestandsaufnahme (vor dieser Änderung)

| Frage | Befund |
|---|---|
| Plattform | Web-App/PWA (HTML/JS), gehostet bei Netlify, läuft in Safari auf iPad/iPhone. **Keine native Hülle, kein Xcode-Projekt, keine `Info.plist`.** |
| Bluetooth-Code | keiner (Suche nach `bluetooth`, `gatt`, `NSBluetooth…`, `messageHandlers` im Repository: 0 Treffer) |
| Berechtigungen | nur Kamera (`Permissions-Policy: camera=(self)`); kein Bluetooth, kein `NSBluetoothAlwaysUsageDescription` (gibt es in einer Web-App nicht) |
| Oberfläche | Tab „Kameras“ auf dem Hauptgerät (jetzt „Kameraverwaltung“): eigene Kamera, Zusatzkamera koppeln, Kameraliste, Live-Bilder, Platzierungshilfe |

**Wie die Kameras heute funktionieren** (unverändert):

```
Videoquelle ─► CameraNode (js/camera.js) ─► Erkennung (js/detector.js, grob + 4K-Feinstufe) ─► Dart-Ereignis
     │                                                                                              │
     │ getUserMedia: eingebaute Kamera; USB-Kameras (UVC) und HDMI-Capture-Karten,                  ▼
     │ soweit das Betriebssystem sie als Kamera anbietet (iPadOS ab 17 laut Apple; hier ohne        FusionCollector (js/fusion.js)
     │ Hardware nicht geprüft)                                                                      │  mehrere Kameras, Drahtregel
     │                                                                                              ▼
Zusatzkamera (iPhone mit DartKamm im Modus „Zusatzkamera“): erkennt selbst, schickt Ereignisse      Spiel (js/game.js) + Wertung
und ein verkleinertes Live-Bild per WebRTC/PeerJS (js/net.js) – im lokalen WLAN                       (js/commit.js), Schnittstelle
```

* **WLAN lokal:** Zusatzkameras per WebRTC (Daten + Live-Bild). Internet nur für den Verbindungsaufbau über
  den PeerJS-Server; ein eigener Server im LAN ist möglich (README).
* **WLAN Direct:** von Browsern nicht unterstützt – gab und gibt es nicht.
* **USB/UVC, HDMI-Capture:** laufen über `getUserMedia` wie jede Kamera (Auswahl im Kamera-Menü).
* **Lokale Streams:** die WebRTC-Live-Bilder der Zusatzkameras.

**Wo Bluetooth andockt:** als eigenständiges Modul `js/bt/`, das `app.js` erst **nachlädt**
(`await import('./bt/ui.js')`). Es bekommt von der App nur drei Spielaktionen (Weiter, Rückgängig, Jetzt
werten – über dieselben Knöpfe wie beim Antippen), die Liste der vorhandenen Videoquellen (nur zum
Zuordnen/Anzeigen) und Spielbeginn/-ende (für „Aufnahme mit dem Spiel“). Erkennung, Kamera, Fusion, Spiel
und Netzwerk importieren nichts aus `js/bt/` (per Test erzwungen). Schlägt das Laden fehl, erscheint ein Hinweis
und alles andere läuft weiter (Browser-Test C).

## 2. Plattform-Grenzen (ehrlich)

| Umgebung | BLE-Kamerasteuerung | Bluetooth-Tasten/Fußpedale | Video über Bluetooth |
|---|---|---|---|
| **Safari auf iPad/iPhone** (heutige Nutzung) | **nein** – Safari/WebKit bietet kein Web Bluetooth an | **ja**, wenn das Gerät als Bluetooth-Tastatur (HID) arbeitet | nein |
| DartKamm als Home-Bildschirm-App auf iPad | nein (gleiche WebKit-Engine) | ja | nein |
| Chrome/Edge auf Android, Windows, macOS, ChromeOS | **ja** (Web Bluetooth) | ja | nein |
| iOS-Browser mit eigenem Web Bluetooth (z. B. Bluefy) | ja (nicht selbst geprüft) | ja | nein |
| Spätere native iPad-App mit WKWebView + CoreBluetooth | ja – über `NativeBridgeBackend` (Abschnitt 7) | ja | nein |

* Die Aussagen zu Safari/WebKit und Bluefy sind Stand meines Wissens; die Quellen (webkit.org,
  webbluetoothcg.github.io) waren aus dieser Umgebung gesperrt und konnten nicht neu nachgelesen werden.
* **Bluetooth Classic / MFi** (External Accessory, `UISupportedExternalAccessoryProtocols`, MFi-Programm) ist
  aus einer Web-App nicht erreichbar und braucht eine native App mit Hersteller-Freigabe. Nicht umgesetzt.
* **Fernauslöser, die „Lauter“ senden** (typische Selfie-Auslöser), erreichen Webseiten in Safari nicht – iOS
  verarbeitet die Lautstärketaste selbst. Pedale/Tasten im Tastatur-Modus (Pfeiltasten, Bild auf/ab,
  Leertaste, Enter, Buchstaben) funktionieren.
* **Warum nie Video über Bluetooth:** BLE schafft praktisch einige zehn bis wenige hundert kbit/s; ein
  brauchbares Kamerabild für die Spitzenerkennung braucht Mbit/s (Full HD/4K). Keine der hier unterstützten
  Kameras bietet laut Hersteller Video über Bluetooth an. Die Rolle „Videokamera“ ist deshalb für
  Bluetooth-Geräte gesperrt („nur mit echter Videoverbindung“).

## 3. Aufbau der Bluetooth-Schicht

| Datei | Aufgabe |
|---|---|
| `js/bt/strings.js` | alle deutschen Texte: die 11 vorgegebenen Statuswerte, Rollen, Funktionen, Meldungen |
| `js/bt/backends.js` | `WebBluetoothBackend` (navigator.bluetooth), `NativeBridgeBackend` (CoreBluetooth-Hülle), Fehlereinordnung |
| `js/bt/gopro.js` | Open GoPro: Paketierung, TLV, Befehle, Status, Hardware-Info, Wachhalten, Treiber |
| `js/bt/standard.js` | Standarddienste: Battery Service, Device Information (für beliebiges BLE-Zubehör) |
| `js/bt/manager.js` | Geräteliste (ohne Duplikate, gespeichert), Zustände, Wiederverbinden, Befehls-IDs, Rollen, Einstellungen |
| `js/bt/hid.js` | Tasten/Fußpedale: Lernmodus, Entprellung, Druck-IDs, keine Auslösung in Eingabefeldern |
| `js/bt/ui.js` | Abschnitt „Bluetooth-Geräte“ in der Kameraverwaltung |

**Statuswerte** (wörtlich, `js/bt/strings.js`, per Test geprüft):

| Zustand | Text | wann |
|---|---|---|
| Suche läuft | „Suche nach Bluetooth-Geräten“ | Geräteauswahl des Browsers offen |
| gefunden | „Gerät gefunden“ | Nutzer hat ein Gerät ausgewählt |
| Kopplung fehlt | „Kopplung erforderlich“ | verschlüsselte Merkmale ohne Bonding (GoPro: Kopplungsmodus nötig) |
| verbunden | „Verbunden“ | GATT verbunden und Treiber bereit; Pedal: Tastendruck gesehen |
| getrennt | „Nicht verbunden“ | nicht verbunden (z. B. vom Nutzer getrennt, beim Start nicht erreichbar) |
| baut auf | „Verbindung wird hergestellt“ | Verbindungsversuch läuft |
| abgebrochen | „Verbindung verloren“ | unerwartete Trennung; automatisches Wiederverbinden läuft |
| geht hier nicht | „Nicht unterstützt“ | Browser ohne Bluetooth / Funktion fehlt |
| Zusatzhinweise | „Kamerasteuerung verfügbar“, „Videoverbindung separat erforderlich“, „Batteriestand nicht verfügbar“ | je Gerät |

**Rollen:** Kamerasteuerung, Kamerastatus, Fernauslöser/Aufnahme, Bluetooth-Taste/Fußpedal,
Sensor/Metadaten, Videokamera (nur mit echter Videoverbindung – für Bluetooth-Geräte gesperrt; gespeicherte
„Videokamera“-Rollen werden beim Laden verworfen).

## 4. Erste echte Integration: GoPro über Open GoPro BLE

**Quelle:** offizielles Repository `github.com/gopro/OpenGoPro` (Open GoPro, Version 2.0), gelesen über
raw.githubusercontent.com: `demos/python/tutorial/tutorial_modules/tutorial_1_connect_ble/ble_connect.py`,
`tutorial_2_send_ble_commands/ble_command_set_shutter.py`, `tutorial_3_parse_ble_tlv_responses/ble_command_get_hardware_info.py`,
`tutorial_4_ble_queries/*.py`, `demos/python/sdk_wireless_camera_control/open_gopro/models/constants/{constants,statuses,settings}.py`,
`.../api/ble_commands.py`, `.../gopro_wireless.py`. Die HTML-Doku `gopro.github.io/OpenGoPro` war aus dieser
Umgebung gesperrt (Proxy 403); die Werte stammen aus dem Quellcode der offiziellen Beispiele.

| Punkt | Wert |
|---|---|
| Werbung (Advertising) | Name „GoPro XXXX“ (letzte 4 Ziffern der Seriennummer), Dienst `0xFEA6` |
| Dienst | `0000fea6-0000-1000-8000-00805f9b34fb` |
| Befehl | `b5f90072-aa8d-11e3-9046-0002a5d5c51b` – schreiben (mit Antwort) |
| Befehlsantwort | `b5f90073-…` – Benachrichtigung (notify) |
| Einstellung / Antwort | `b5f90074-…` schreiben / `b5f90075-…` notify |
| Abfrage / Antwort | `b5f90076-…` schreiben / `b5f90077-…` notify |
| Kopplung | Merkmale verschlüsselt → Bonding nötig. Kamera in den Kopplungsmodus bringen (Menü je nach Modell, z. B. Einstellungen → Verbindungen → Gerät verbinden → GoPro Quik – am echten Gerät zu prüfen). Ohne Bonding: „Kopplung erforderlich“. |
| Paketformat | 1. Byte Kopf: Bit 7 Fortsetzung; Bits 6–5 Kopftyp 00 allgemein (Länge ≤ 31 in Bits 4–0), 01 13-Bit-Länge, 10 16-Bit-Länge; Fortsetzungspakete `0x80` + Daten |
| Paketgröße | höchstens 20 Byte je Schreibvorgang (Standard-ATT-MTU 23) – größere Nachrichten werden geteilt |
| Antworten | TLV: `[ID, Status, Daten…]`, Status 0 Erfolg, 1 Fehler, 2 ungültiger Parameter |
| Aufnahme an / aus | `03 01 01 01` / `03 01 01 00` (Befehl 0x01) – als **Zielzustand**, nie blind umgeschaltet |
| Highlight | Befehl 0x18 · Schlafen 0x05 · Hardware-Info 0x3C (Modell, Firmware, Seriennummer) |
| Status | Abfrage 0x13 (holen), 0x53 (abonnieren, danach Push 0x93): 8 beschäftigt, 10 Aufnahme läuft, 70 Akku %, 82 bereit |
| Wachhalten | Einstellung 91 (LED) = 66, alle 3 s (wie das SDK); abschaltbar („kostet etwas Kamera-Akku“) |
| Antwortzeit | Zeitüberschreitung 3 s je Befehl → „Keine Antwort vom Gerät – Befehl unbestätigt“ |
| Video | **nein** – GoPro-Vorschau/Livestream nur über WLAN (Kamera-Hotspot, Heimnetz) oder USB. Anzeige „Videoverbindung separat erforderlich“; optional Zuordnung zu einer vorhandenen Videoquelle (nur Anzeige). |

**Verbindungsintervall, Latenz, Durchsatz:** Das Verbindungsintervall legt das Betriebssystem fest (auf
Apple-Geräten typischerweise 15–30 ms, auf Android/Windows ähnlich; Web Bluetooth kann es nicht einstellen).
Ein Befehl braucht damit erwartbar einige zehn bis wenige hundert Millisekunden bis zur Antwort. **Nicht
gemessen** – keine GoPro und kein Bluetooth-Adapter in dieser Umgebung (Testplan Abschnitt 10).

**Standard-GATT für anderes Zubehör** (Suche „Anderes Bluetooth-Gerät“): Battery Service `0x180F` → Battery
Level `0x2A19` (lesen, Benachrichtigung wenn angeboten); Device Information `0x180A` → Hersteller `0x2A29`,
Modell `0x2A24`, Firmware `0x2A26`/Software `0x2A28`. Mehr wird nicht angesprochen; fehlt der Akkudienst:
„Batteriestand nicht verfügbar“. Signalstärke (RSSI) meldet der Browser für verbundene Geräte nicht – nur,
falls `watchAdvertisements` vorhanden ist, beim Wiederverbinden.

## 5. Tasten und Fußpedale (funktioniert auch auf dem iPad)

* Kopplung im Betriebssystem (iPad: Einstellungen → Bluetooth). Das Pedal arbeitet als Tastatur; die App
  sieht nur Tastendrücke.
* In der Kameraverwaltung „Taste/Fußpedal hinzufügen“ → je Aktion „Taste lernen“ → Pedal drücken.
  Aktionen: Weiter, Rückgängig, Aufnahme jetzt werten, Kamera-Aufnahme starten/stoppen, Highlight setzen.
* Schutz vor Doppelauslösung: gedrückt halten (Tasten-Wiederholung) zählt nicht, gleiche Taste 350 ms
  entprellt, jeder Druck hat eine eindeutige ID (ein doppelt gemeldeter Druck wird verworfen), nichts in
  Eingabefeldern, nichts bei offenem Dialog/Kalibrierung, keine Tastenkürzel mit ⌘/Strg/Alt.
* Status: „Nicht verbunden“, bis in dieser Sitzung eine zugeordnete Taste gedrückt wurde, danach „Verbunden“
  (die App kann den Kopplungszustand eines HID-Geräts nicht abfragen – das ist eine Grenze des Browsers).

## 6. Zuverlässigkeit, Befehle, Datenschutz

* **Wiederverbinden:** unerwartete Trennung → „Verbindung verloren“ → Versuche nach 1, 2, 4, 8, 15 s, dann
  alle 30 s (10 Versuche ≈ 3 Minuten), danach „Nicht verbunden“ mit Hinweis „Neu verbinden“. Ist die Seite im
  Hintergrund, wird nicht gefunkt. Vom Nutzer getrennt → kein automatisches Wiederverbinden. Beim App-Start
  genau ein Versuch je erlaubtem Gerät (nur wenn der Browser die Erlaubnis behalten hat, `getDevices`).
* **Befehls-IDs:** Jeder Befehl hat eine eindeutige ID; dieselbe ID wird höchstens einmal gesendet (10 Minuten
  gemerkt). Ist die Verbindung beim Senden weg, wird **nicht** vorgemerkt; reißt sie während eines Befehls ab,
  ist er „unbestätigt“ und wird **nicht automatisch wiederholt**. Nach dem Wiederverbinden wird der Zustand
  (Aufnahme, Akku) neu abonniert statt Befehle zu wiederholen. „Aufnahme mit dem Spiel“ nutzt die Spiel-ID als
  Befehls-ID – Start und Ende je Spiel höchstens einmal.
* **Kamera schlafen legen:** Die GoPro trennt dabei Bluetooth – das wird als gewollte Trennung behandelt
  (kein „Verbindung verloren“, keine Dauerversuche); Hinweis zum Aufwecken an der Kamera.
* **Keine Duplikate:** Geräte sind nach ihrer Browser-/System-ID gespeichert; eigene Namen, Rollen und
  Einstellungen bleiben beim erneuten Auswählen und nach dem Neuladen erhalten.
* **Fehler bleiben in der Bluetooth-Schicht:** alle Aufrufe fangen Fehler ab; Listener- und Speicherfehler
  werden geschluckt; das Modul wird nachgeladen. Getestet: Bluetooth-Modul nicht ladbar → App läuft.
* **Datenschutz/Berechtigungen:** Bluetooth wird erst beim Antippen von „GoPro suchen“ / „Anderes
  Bluetooth-Gerät suchen“ angefragt, mit deutscher Erklärung darüber. Kein Hintergrund-Scan, kein Sammeln
  fremder Geräte: Die Auswahl zeigt der Browser; die App erfährt nur vom ausgewählten Gerät (bei der GoPro-Suche
  sind nur GoPros auswählbar). Verbunden wird nur mit ausgewählten Geräten. „Vergessen“ gibt die Erlaubnis
  zurück (`device.forget()`, falls vorhanden). Alles läuft ohne Internet (BLE ist lokal).
  `Permissions-Policy: bluetooth=(self)` in `netlify.toml`.

## 7. Native Hülle für das iPad (vorbereitet, nicht gebaut)

Für BLE-Kamerasteuerung auf dem iPad braucht es eine native App, die DartKamm in einer WKWebView zeigt und
CoreBluetooth anbindet. Die JS-Seite (`NativeBridgeBackend`) ist fertig und getestet (mit Attrappe). Die Hülle muss:

* `Info.plist`: `NSBluetoothAlwaysUsageDescription` = „DartKamm verbindet sich nur mit Kameras und Zubehör, die
  du auswählst, um Aufnahme, Status und Akku zu steuern. Das Videobild läuft nicht über Bluetooth.“
* Nachrichten von `window.webkit.messageHandlers.dartkammBle.postMessage({id, op, …})` beantworten mit
  `window.dartkammBle.receive({id, ok, result | error:{name, message}})`:
  `availability` → `{ok}` · `request {kind, services, namePrefix}` → eigene Geräteauswahl, Ergebnis `{id, name}` ·
  `known` → `[{id, name}]` · `connect {deviceId}` · `read {deviceId, service, characteristic}` → Byte-Array ·
  `write {deviceId, service, characteristic, data, withResponse}` · `notify {…}` · `disconnect` · `forget`.
* Ereignisse melden: `window.dartkammBle.event({type:'notify', deviceId, service, characteristic, data})` und
  `{type:'disconnected', deviceId}`.
* Kopplung/Bonding übernimmt iOS beim ersten Zugriff auf verschlüsselte Merkmale.

## 8. Oberfläche (Kameraverwaltung → „Bluetooth-Geräte“)

Suchen (GoPro / anderes Gerät), Taste/Fußpedal hinzufügen; je Gerät: Name (eigener Name), Modell, Firmware,
Status, Hinweis-Chips, Akku, Signal, Aufnahme-Zustand, Funktionen, Videobild-Hinweis, Fehlermeldung;
Knöpfe Aufnahme starten/stoppen, Highlight, Schlafen, Status aktualisieren, Verbinden/Neu verbinden/Trennen,
Vergessen; Einstellungen: Name, Rollen, Verbindung wach halten, Aufnahme mit dem Spiel, automatisch neu
verbinden, zugehörige Videoquelle; bei Pedalen die Tastenbelegung mit Lernmodus.

## 9. Umgesetzt und geprüft – und was offen ist

| | Stand |
|---|---|
| Bluetooth-Schicht, Statuswerte, Rollen, Geräteliste, Wiederverbinden, Befehls-IDs | umgesetzt, Unit-Tests |
| Open GoPro BLE (Paketierung, Befehle, Status, Akku, Hardware-Info, Wachhalten, Kopplung) | umgesetzt nach offiziellem Quellcode, gegen nachgebaute GoPro getestet |
| Standard-GATT (Akku, Geräteinfo) | umgesetzt, Unit-Test |
| Web-Bluetooth-Adapter | umgesetzt, gegen nachgebautes `navigator.bluetooth` getestet (Unit + Browser) |
| Native Brücke (CoreBluetooth) | JS-Seite umgesetzt + Test mit Attrappe; **native App existiert nicht** |
| Tasten/Fußpedale | umgesetzt, Unit- + Browser-Test (Chromium, Tastatur simuliert) |
| Erkennung/Wertung unbeeinflusst | Browser-Tests „normal“/„schwierig“ unverändert; Test mit kaputtem Bluetooth-Modul |
| **Echte GoPro** (Modell/Firmware), echte Kopplung, Latenz, Reichweite, Akkuverbrauch | **offen – keine Hardware hier** |
| **Echtes Fußpedal auf dem iPad** (welche Tasten es sendet) | **offen** |
| Web Bluetooth in einem echten Chrome mit Adapter | **offen** (Container ohne Bluetooth-Adapter) |
| Herstellerseiten gopro.github.io, webbluetoothcg.github.io | gesperrt (Proxy) – Werte aus dem offiziellen Quellcode |
| DJI und andere Kameras | **nicht umgesetzt** – keine offen dokumentierte BLE-Steuerung, die hier geprüft werden konnte; keine Reverse-Engineering-Lösungen |

## 10. Testplan und Messgrößen (für echte Hardware)

Je **Modell + Firmware** (z. B. GoPro HERO12 Black, H23.01.02.32.00; Pedal „…“) und je Plattform (Chrome Android,
Chrome macOS, Bluefy iPad, native App) festhalten:

| Messgröße | Vorgehen | Ziel |
|---|---|---|
| Suchzeit | Antippen „GoPro suchen“ → Gerät erscheint in der Auswahl (Stoppuhr) | < 5 s |
| Kopplungserfolg | 10× vergessen + neu koppeln | 10/10 |
| Verbindungsaufbau | Auswahl → „Verbunden“ | < 3 s |
| Verbindungsstabilität | 60 min Spiel mit Wachhalten an, Abbrüche zählen | 0 Abbrüche |
| Befehlslatenz | Zeit von „Aufnahme starten“ bis Antwort (Konsole/Log), 20 Messungen, Median | < 300 ms |
| Wiederverbinden | Kamera 2 m außer Reichweite / aus und wieder an → Zeit bis „Verbunden“; keine Doppelbefehle (Kamera-Medienliste prüfen) | < 30 s, 0 Doppel |
| Akkuverbrauch | Kamera-Akku % vor/nach 60 min verbunden (Wachhalten an/aus), iPad-Akku ebenso | dokumentieren |
| Funktionen | Aufnahme an/aus, Highlight, Schlafen, Akku, Aufnahme-Status, Hardware-Info | alle ✓ |
| Erkennung unbeeinflusst | Messmodus 100 Darts mit und ohne verbundenes Bluetooth-Gerät | gleiche Kennzahlen |
| Pedal | jede zugeordnete Taste 50×: genau 50 Aktionen, keine bei gedrückt halten | 50/50 |

**In dieser Umgebung gelaufen:** `npm test` (alle Bluetooth-Unit-Tests mit Attrappen), Browser-Test
`bt-ui` (Chromium/Playwright: ohne Web Bluetooth wie Safari, mit nachgebautem Web Bluetooth + GoPro,
Modul-Ausfall, Handy-Breite – 29/29), Erkennungs-Tests „normal“ und „schwierig“ unverändert.
