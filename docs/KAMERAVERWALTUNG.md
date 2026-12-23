# Zentrale Kameraverwaltung am iPad („Alle Kameras“)

Das Hauptgerät (iPad) ist die Schaltzentrale für alle Kameras der Dart-Erkennung:

| Kameraart | Wie sie in die Liste kommt | Verbindung |
|---|---|---|
| **Kamera dieses Geräts** (als Hauptkamera gekennzeichnet) | immer da | eingebaut |
| **USB-Kamera** (Webcam, Actioncam im Webcam-Modus/UVC, HDMI-Capture-Adapter) | „Kamera hinzufügen“ → „USB-Kamera hinzufügen“ | USB-C/Hub |
| **Zusatzgerät** (iPhone/iPad/Android mit DartKamm) | Kopplungscode/QR-Code; bleibt danach in der Liste, auch offline | WLAN (WebRTC) |

Es gibt **kein zweites Kamerasystem**: Die Verwaltung benutzt die vorhandenen Bausteine (`CameraNode`,
`LocalCamSet`, `DeviceHub`/`CameraLink`) und legt nur eine zentrale Liste mit Einstellungen und Status darüber.

## Bedienung (Schritt für Schritt)

1. iPad: DartKamm öffnen → **Hauptgerät** → Reiter **Kameraverwaltung**. Oben steht **„Alle Kameras“**.
2. **Kamera dieses Geräts:** auf der Karte **„Kamera verbinden“** tippen. Beim ersten Mal fragt das iPad
   nach der Kameraerlaubnis. Danach startet sie beim Öffnen der App von selbst wieder – mit derselben Kamera, die im
   Auswahlfeld gewählt war (z. B. Ultraweitwinkel). Gibt es diese nicht mehr, nimmt die App die Standardkamera und sagt das.
3. **USB-Kamera:** Kamera an den USB-C-Anschluss/Hub stecken → **„Kamera hinzufügen“** aufklappen →
   **„USB-Kamera hinzufügen“**. Es erscheint eine neue Karte. Im Bereich „Weitere Kameras an diesem Gerät“
   kann das passende Gerät gewählt werden, falls mehrere angeschlossen sind.
4. **iPhone als Zusatzkamera:** Auf dem iPhone DartKamm öffnen → **„Zusatzkamera“** → den Code von der iPad-Karte
   „Kamera hinzufügen“ eingeben (oder **„QR-Code zeigen“** und mit der iPhone-Kamera scannen).
   Der Code bleibt gleich, auch nach einem Netzausfall oder Neustart: Das iPhone verbindet sich dann von selbst wieder.
   Ist DartKamm auf dem iPad ein zweites Mal offen, bekommt das zweite Fenster einen eigenen, vorübergehenden Code.
5. **Kalibrieren:** Auf der Karte **„Einstellungen“** → **„Kalibrieren“** (für iPad- und USB-Kameras).
   Zusatzgeräte werden am Zusatzgerät selbst kalibriert („Zusatzkamera“ → „Kalibrieren“). Jede Kamera hat
   ihre **eigene** Kalibrierung; die Karte zeigt Datum und Bildgröße der Kalibrierung.
6. **Rolle festlegen** (Einstellungen → „Kameraposition / Rolle“):
   * **Als Wertungskamera verwenden**: ihre Treffer zählen.
   * **Als Kontrollkamera verwenden**: stimmt mit. Sieht *nur* sie einen Dart, wird er nicht automatisch
     gewertet, sondern zur Auswahl angeboten.
   * **Als Übersichtskamera verwenden**: nur Bild, ihre Erkennung wird nicht verwendet.
   * **Als Live-Kamera verwenden** (Häkchen): ihr Bild geht an Gegner und Zuschauer.
7. **Ein-/Ausschalten:** Schalter **„Aktiv“** auf der Karte. Aus = „Kamera ist in der App deaktiviert“.
   Die Kamera dieses Geräts fragt vorher nach, damit sie nicht aus Versehen ausgeht.
8. **Verbinden/Trennen:** „Kamera verbinden“ / „Kamera trennen“ (bei Zusatzgeräten „Aufnahme starten/anhalten“)
   startet oder beendet die Aufnahme, **ohne** die Kamera zu deaktivieren.
9. **Vorschau:** „Vorschau pausieren“ blendet nur das Bild in der Karte aus – die Kamera läuft und erkennt weiter
   (Beschriftung: „Vorschau pausiert – Kamera läuft weiter“). **„Groß“** öffnet das Livebild bildschirmfüllend.
10. **Alle auf einmal:** die Knöpfe über den Karten (siehe unten). Wer eine Kamera davon ausnehmen will:
    Einstellungen → **„Von „Alle …“-Aktionen ausnehmen“**.
11. **Kamera entfernen:** Einstellungen → „Kamera entfernen“ (USB) bzw. „Aus der Liste entfernen“
    (nicht verbundenes Zusatzgerät).

## Was bedeuten die Zustände?

Die Karte zeigt nur, was tatsächlich gemeldet wird – getrennt nach:

| Angezeigt | Bedeutung |
|---|---|
| **Kamera ist in der App deaktiviert** | Vom Nutzer abgeschaltet. Aufnahme beendet, Treffer werden verworfen. Die Kamera selbst wird **nicht** ausgeschaltet. |
| … **Aufnahme am Zusatzgerät angehalten** | Das Zusatzgerät hat das Anhalten **bestätigt**. |
| … **Zusatzgerät hat das Anhalten noch nicht bestätigt (Treffer werden ignoriert)** | Befehl gesendet, Bestätigung fehlt noch (oder ältere App-Version am Zusatzgerät). |
| **Kamera ist aus** | Aktiviert, aber gerade nicht gestartet („Kamera verbinden“ startet sie). |
| **Kamera wird verbunden …** | Start läuft. |
| **Kamera nicht erreichbar – am Zusatzgerät DartKamm → „Zusatzkamera“ öffnen** | Bekanntes Zusatzgerät ohne Verbindung. |
| **Kamera getrennt – startet automatisch wieder …** / **Keine freie Kamera gefunden …** | USB-Kamera abgezogen; sie startet von selbst, sobald sie wieder steckt. |
| **Verbunden – noch kein Video** | Steuerverbindung steht, das Livebild fehlt noch. |
| **Videoverbindung unterbrochen** | Seit über 5 s keine neuen Bilder (Bild steht) oder das Zusatzgerät meldet 0 Bilder/s. |
| **Zusatzgerät antwortet nicht – Verbindung wird wiederhergestellt** | Seit über 10 s keine Statusmeldung. |
| **Kalibrierung erforderlich** / **Kamera wurde bewegt – Kalibrierung erforderlich** | Wertet erst nach (neuer) Kalibrierung. |
| **Auflösung hat sich geändert – Kalibrierung prüfen** | Bildgröße weicht von der bei der Kalibrierung ab. |
| **Kamera ist verbunden** | Bild kommt an, kalibriert. |

Zusätzlich je Karte: Rolle, Video, Steuerverbindung (nur Zusatzgerät), **gemessene Antwortzeit** (nur Zusatzgerät,
aus dem Uhrabgleich), Bildgröße und ausgewertete Bilder/s, Kalibrierung, **„Wertung: zählt mit / stimmt als
Kontrolle mit / nein – Grund“**.

**Nicht angezeigt:** Akku und Signalstärke (der Browser liefert sie für Kameras nicht), Hersteller/Modell
(außer dem Gerätenamen, den der Browser meldet). Für GoPro-Akku/Status per Bluetooth siehe
[BLUETOOTH.md](BLUETOOTH.md) (nur Chrome/Edge, nicht Safari).

## Gesamt-Aktionen

| Knopf | Wirkung |
|---|---|
| **Alle Kameras aktivieren** | aktiviert alle deaktivierten Kameras und startet sie |
| **Alle Zusatzkameras deaktivieren** | deaktiviert USB-Kameras und Zusatzgeräte – **die Kamera dieses Geräts bleibt immer an** |
| **Alle Kameras verbinden** | startet alle aktivierten, nicht laufenden Kameras (nicht verbundene Zusatzgeräte werden übersprungen) |
| **Alle Verbindungen trennen** | stoppt alle laufenden Kameras (**mit Rückfrage**); sie bleiben aktiviert |
| **Alle Kameras neu suchen** | Kameraliste des Geräts neu lesen (fragt bei Bedarf nach der Kameraerlaubnis – ohne sie nennt der Browser keine Namen), wartende USB-Kameras neu starten, Zusatzgeräte anpingen |

Kameras mit „Von Alle-Aktionen ausnehmen“ werden von allen vier Aktionen übersprungen. Die Aktionen laufen
nacheinander und warten, falls für eine Kamera noch ein Befehl läuft – keine Kamera wird still übersprungen.
Die Abschlussmeldung nennt fehlgeschlagene Kameras **mit Namen** (z. B. „… 2 Kameras erledigt · fehlgeschlagen: Links“).

## Technik (für Entwickler)

* **`js/camregistry.js`** (reine Logik, Unit-Tests in `test/camregistry.test.js`):
  `CameraRegistry` speichert je Kamera `{enabled, role, live, exclude, name, preview, res}` und bekannte
  Zusatzgeräte (`known`, höchstens 12) in `localStorage` (`dartcam.camRegistry`).
  `describe()` erzeugt den Statustext aus den gemeldeten Zuständen, `planGlobal()` plant die Alle-Aktionen,
  `lostScorers()` erkennt weggefallene Wertungskameras, `checkOnly()` prüft „nur Kontrollkamera“,
  `checkAddress()` prüft eingegebene Netzwerkadressen (und lehnt sie mit Begründung ab).
* **`js/camcenter.js`**: Oberfläche (Karten, Dialoge, Gesamt-Aktionen). Steuert keine Kamera selbst, sondern
  ruft `source.act(id, op)` der App auf. Pro Kamera läuft höchstens ein Befehl gleichzeitig (schnelles
  Mehrfachtippen startet nichts doppelt). Die Knopfzeile steht direkt unter Bild und Namen. Knöpfe mit
  wechselndem Text sind immer so breit wie ihr längster Text (`setLabel`). Die Faktenliste hat in jedem Zustand
  dieselben Zeilen. So bleiben Schalter und Knöpfe beim Umschalten an ihrem Platz, und ein schneller zweiter Tipp
  trifft denselben Knopf.
* **`js/app.js`** (`camEntries`, `camAct`, `camTick`):
  * *Feste Kennung:* Jeder Befehl nennt die Kamera über ihre feste Kennung, nie über die Listenposition.
    `isKnownCam` prüft sie zuerst. Eine unbekannte oder entfernte Kennung → Fehler „Diese Kamera gibt es
    nicht mehr – Liste wird neu geladen“. Es wird nichts angelegt und keine andere Kamera angesprochen
    (`test/e2e/kameraverwaltung.cjs`, Teil 13).
  * *Kamera dieses Geräts:* deaktivieren/trennen = `CameraNode.stop()` (alle Spuren beendet);
    `mainCamWant` merkt, ob sie beim nächsten Öffnen wieder starten soll (nur mit bereits erteilter Erlaubnis).
  * *USB:* `LocalCamSet.stop(id)` (Spur beendet, `want=false`) bzw. `start(id)`. Gibt das Gerät nur eine
    Kamera frei, wartet eine gestartete Kamera (`queued`), bis die laufende gestoppt ist, und startet dann von
    selbst. Selbst beendete Spuren (`noteStopped`) gelten nicht als Ein-Kamera-Grenze.
  * *Zusatzgerät:* Befehl `{t:'cmd', cmd:'pause'|'resume'|'res'|'lock'|'reset'}`; das Zusatzgerät stoppt bzw.
    startet seine Kamera und meldet `status.active` zurück (Bestätigung). Beim Wiederverbinden schickt das
    iPad „pause“ erneut, wenn die Kamera deaktiviert ist.
  * *Rollen:* `onCameraEvent` verwirft Treffer/Ziehen/Entfernen von deaktivierten und Übersichtskameras sofort;
    `onFusedDart` macht reine Kontrollkamera-Treffer unsicher (`'nur Kontrollkamera'`, Auswahl statt Wert);
    die Fusion wartet nur auf aktivierte, kalibrierte Wertungs-/Kontrollkameras; `streamList` gibt nur
    Live-Kameras an Gegner/Zuschauer.
  * *Bild steht:* `CameraNode` merkt sich `lastFrameAt`, wenn sich `video.currentTime` ändert.
  * *Kalibrierung:* gespeichert mit `at` (Zeitpunkt) und `size` (Bildgröße) – je Kamera eigener Schlüssel
    (`calib.local`, `calib.usb.<id>`, am Zusatzgerät `calib.cam-…`).
  * *Ausfall einer Wertungskamera:* alle 2 s geprüft; Meldung im Spielfeld und als Einblendung,
    Ereignis `connection_lost` (`component: "camera"`, mit `reason`) an die Schnittstelle. Es wird nie auf eine andere Kalibrierung umgeschaltet.

## Grenzen (ehrlich)

* **Physisch nicht getestet – Hardware nicht verfügbar.** Getestet wurde in Chromium mit Testkameras und
  einem nachgebauten USB-Hub (`test/e2e/kameraverwaltung.cjs`, `usb-hub.cjs`). Ob Safari auf dem iPad mehrere
  USB-Kameras gleichzeitig freigibt, ist ungeprüft; die App erkennt und meldet es, wenn nur eine geht.
* **Netzwerkkameras per Adresse** (RTSP, GoPro-WLAN, IP-Kameras) gehen im Browser nicht: Safari kann RTSP/UDP
  nicht öffnen, blockiert `http://` auf einer `https://`-Seite und darf das Bild fremder Adressen nicht
  auswerten. Die Eingabe wird geprüft und mit Begründung abgelehnt – es wird nie eine Kamera „hinzugefügt“,
  die danach nicht funktioniert. Ausweg: USB (Webcam-Modus) oder HDMI-Capture.
* **Bluetooth** steuert nur (Aufnahme, Akku, Status) und trägt kein Videobild.
* **Hintergrund:** iPadOS hält die Kameras an, wenn DartKamm nicht im Vordergrund ist; die Karten zeigen das,
  beim Zurückkehren starten die Kameras wieder (ggf. nach einem Tipp).
* **Bildrate/Drehung** legt der Browser fest; ausgewertet werden etwa 15 Bilder/s je Kamera.
* **Zusatzgeräte** brauchen DartKamm im Vordergrund; ohne die App lässt sich ihre Kamera nicht vom iPad steuern.
  Für die Kopplung wird ein Vermittlungsdienst gebraucht (Standard über das Internet, alternativ ein eigener im
  Heimnetz unter Einstellungen); das Video selbst läuft direkt im WLAN.
