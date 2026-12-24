# Spieltest am echten Board: Manueller Modus, Zählen und mehrere Kameras

Diese Anleitung prüft die Korrekturen vom 13.12.2026 (siehe [AUDIT-ZAEHLEN-KAMERAS.md](AUDIT-ZAEHLEN-KAMERAS.md))
am echten Aufbau. Jeder Schritt hat ein **erwartetes Ergebnis**. Bitte trage ein, was du **tatsächlich** siehst.

**Was schon geprüft ist und was nicht:**

| Kennzeichen | Bedeutung |
|---|---|
| **[Gerät]** | Nur mit echtem iPad, echten Kameras und echter Scheibe prüfbar – **noch nicht gemacht**. |
| **[Simuliert ✓]** | Automatisch im Browser (Chromium) mit Testkameras nachgestellt und bestanden. Ersetzt den Test am Gerät **nicht**, zeigt aber, dass die Logik stimmt. |

**Du brauchst:**
- iPad mit DartKamm (Freigabe-Link geöffnet)
- Scheibe und 3 Darts
- mindestens eine kalibrierte Kamera
- für Teil B: zwei USB-Kameras am Hub und/oder ein iPhone als Zusatzkamera

**Protokoll der App:** Tab „Dart-Apps“ unter der Scheibe → „Letzte Ereignisse“. Dort steht z. B.
„doppeltes ‚Weiter‘ ignoriert“, „späte Meldung dem letzten Dart zugeordnet“ oder „Meldung verworfen“.
Bei einem Fehler bitte davon ein Bildschirmfoto machen.

## Teil M – Manueller Dartmodus (iPhone und iPad, ohne Kamera)

Vorbereitung: Auf dem Startbildschirm **„Manueller Dartmodus“** tippen → „Spiel auswählen“: **501**, zwei Spieler,
„Wer beginnt?“ = Reihenfolge, **Spiel starten**. Korrekturfenster an (Standard 5 s).

| Nr | Schritt | Erwartet | Art |
|---|---|---|---|
| M1 | Beim ersten Öffnen im manuellen Modus auf das iPhone/iPad achten. | **Keine** Frage nach Kamerazugriff. Oben steht „✍︎ Manuell“, keine Kamera-Bedienung, kein Kamerasymbol. | [Simuliert ✓] [Gerät] |
| M2 | Spieler 1: **Triple, 20** dreimal. | 501 → **321**. Knapp eine Sekunde steht groß „Nächster Spieler“ mit dem Namen von Spieler 2, dann ist er dran. | [Simuliert ✓] [Gerät] |
| M3 | Spieler 2: **Single, 20 · Double, 20 · 25**. | 501 → **416** (20 + 40 + 25). Nach jedem Dart springt die Auswahl auf **Single** zurück. | [Simuliert ✓] [Gerät] |
| M4 | Spieler 1: dreimal Triple 20. | 321 → **141**. | [Simuliert ✓] [Gerät] |
| M5 | Spieler 2: Triple 20, dann **Rückgängig**. | Nur dieser eine Dart verschwindet (416). | [Simuliert ✓] [Gerät] |
| M6 | Triple 19 eintragen, dann den Dart **antippen** und Triple 20 tippen (Korrigieren). Dann zweimal **0** (Miss). | T19 wird zu T20 → **356**. Miss zählt 0. | [Simuliert ✓] [Gerät] |
| M7 | Spieler 1: Triple 20, Triple 20, **20** (Rest 1). | **Überworfen (Bust)**, Stand bleibt **141**; die Einblendung sagt „Überworfen · Nächster Spieler“. | [Simuliert ✓] [Gerät] |
| M8 | Spieler 2: **50, 50, 0**. | 356 → **256**. | [Simuliert ✓] [Gerät] |
| M9 | Oben links ‹ zum Startbildschirm. | „▶ Spiel fortsetzen · … · Manueller Dartmodus“. Antippen → Stand unverändert. | [Simuliert ✓] [Gerät] |
| M10 | App ganz schließen (vom Home-Bildschirm wegwischen) und neu öffnen. | Manueller Modus, Stand 141 : 256, Spieler 1 dran. | [Simuliert ✓] Neuladen · [Gerät] |
| M11 | Spieler 1: **Triple 20, Triple 19, Double 12**. | Checkout 141 → „🏆 … gewinnt das Spiel!“ | [Simuliert ✓] [Gerät] |
| M12 | Schnell hintereinander zweimal auf **20** tippen (Doppeltipp). | Genau **zwei** Darts (S20, S20), kein Zoomen, kein dritter Dart. | [Gerät] |
| M13 | Gerät drehen (hoch ↔ quer), iPhone und iPad. | Nichts ragt seitlich heraus; „Weiter“ ist ohne Scrollen sichtbar (iPhone SE: knapp); Tasten gut zu treffen. | [Simuliert ✓] Größen · [Gerät] |
| M16 | Drei Runden werfen (z. B. 180, 85, 60), einmal überwerfen. Im Kameramodus wiederholen. | Neben dem Rest stehen blass die letzten **zwei** Runden, neueste oben (z. B. „Bust“ über „60“); ältere verschwinden; neues Leg beginnt leer. Gleich im Kameramodus. | [Simuliert ✓] [Gerät] |
| M15 | Oben auf **🔊** tippen, dann einen Besuch eintragen. Noch einmal tippen (🔇 → 🔊). App neu öffnen. | Nach dem ersten Tipp: „🔇 Caller aus“, **keine** Ansage. Nach dem zweiten: Ansagen wieder da. Die Wahl bleibt nach dem Neuöffnen erhalten. | [Simuliert ✓] [Gerät] (Ton) |
| M17 | Dreimal schnell auf **20** und sofort weiter wild auf andere Tasten tippen, solange der Name im Bild steht. | Genau drei Darts, **keiner** beim nächsten Spieler. Danach zählt der erste Tipp wieder normal. | [Simuliert ✓] [Gerät] |
| M18 | Dritten Dart falsch eintragen, sofort **Rückgängig** (noch während der Name steht). Dasselbe noch einmal, aber erst danach. | Erst: Nur der dritte Dart ist weg, kein Wechsel. Danach: Die volle Aufnahme ist wieder da; Dart antippen, korrigieren, „Weiter“. | [Simuliert ✓] [Gerät] |
| M14 | Mitten im Spiel oben auf „✍︎ Manuell“ tippen. | Rückfrage „Ein Spiel läuft … bleibt erhalten“. Abbrechen → bleibt manuell. Bestätigen → Kameramodus mit **demselben** Spielstand. | [Simuliert ✓] [Gerät] |

Simuliert heißt hier: Chromium mit den Bildschirmgrößen 375×667, 390×844, 430×932, 844×390, 820×1180 und
1180×820 (`node test/e2e/manueller-modus.cjs`). Safari auf echten Geräten verhält sich in Details anders
(Tippen, Sicherheitsbereiche, Tastatur) – darum bleibt [Gerät] offen.

## Teil A – Zählen

Vorbereitung: Kameramodus, neues Spiel **501**, zwei Spieler, Korrekturfenster an (Standard 5 s). Für A1 bis A3 noch keine Kamera starten.

| Nr | Schritt | Erwartet | Art |
|---|---|---|---|
| A1 | Mit dem Tastenfeld T20, T20, T20 eintragen. | Spieler 1: 321. Nach dem Korrekturfenster ist Spieler 2 dran. | [Simuliert ✓] [Gerät] |
| A2 | Direkt nach dem automatischen Weiterschalten (oder nach dem 3. Dart) sofort **„Weiter“** tippen, auch zwei- oder dreimal. | Spieler 2 **bleibt** dran (wird nicht mit 0 übersprungen). Hinweis „Schon weitergeschaltet …“. | [Simuliert ✓] [Gerät] |
| A3 | 2 Sekunden warten, dann „Weiter“ tippen. | Absichtlich leere Aufnahme: Spieler 2 bekommt 0, Spieler 1 ist dran. | [Simuliert ✓] [Gerät] |
| A4 | **Kamera:** 10 Aufnahmen à 3 Darts werfen. Nach jedem Dart vergleichen: Wert in der App = Wert auf der Scheibe? | Jeder Dart erscheint **genau einmal**. Unsichere Darts erscheinen als „?“ mit Auswahl, nie als falscher Wert. | [Gerät] |
| A5 | Wie A4, aber mit **iPad + iPhone** (zwei Kameras). Danach im Protokoll zählen, wie oft „späte Meldung“ steht. | Nie ein doppelter Dart. „späte Meldung“ darf vorkommen (WLAN), dann ohne zusätzlichen Dart. | [Simuliert ✓] Logik · [Gerät] WLAN |
| A6 | Einen Dart werfen und **sofort** „Weiter“ tippen, bevor der Wert erscheint. | Der Dart zählt entweder noch für den werfenden Spieler **oder** es erscheint „Ein Treffer kam erst nach ‚Weiter‘ an …“. Er zählt **nie** für den nächsten Spieler. | [Simuliert ✓] [Gerät] |
| A7 | 3 Darts werfen und **einzeln** ziehen, auch erst nach „Weiter“. | Beim Ziehen entstehen keine Darts (keine „Phantom-Darts“). | [Simuliert ✓] [Gerät] |
| A8 | Mitten in einer Aufnahme (1–2 Darts) die Seite neu laden (oder App schließen und öffnen). | Stand und Aufnahme sind unverändert. Der nächste Dart zählt einmal. | [Simuliert ✓] [Gerät] |
| A9 | Mitten in einer Aufnahme zu einer anderen App wechseln und nach 10 s zurück. | Die Kamera startet wieder (ggf. nach einem Tipp). Kein Dart doppelt, keiner verloren. | [Gerät] |
| A10 | Einen Dart antippen und korrigieren, dann „Rückgängig“. | Korrektur und Rückgängig wirken je **einmal**. Der Stand stimmt mit dem Kopfrechnen überein. | [Simuliert ✓] [Gerät] |

## Teil B – Mehrere Kameras

Vorbereitung: Tab „Kameraverwaltung“ unter der Scheibe öffnen. Es zeigt alle Kameras mit Namen und Zustand.

| Nr | Schritt | Erwartet | Art |
|---|---|---|---|
| B1 | Zwei USB-Kameras A und B am Hub anschließen, beide starten. | **Entweder** beide „Kamera ist verbunden“ **oder** die Meldung „Dieses Gerät gibt im Browser nur eine Kamera gleichzeitig frei“. **Wichtig: Was erscheint? Bitte notieren** – das ist am iPad noch offen. | [Gerät] |
| B2 | Nur falls B1 „nur eine Kamera“ meldet: A ausschalten. | B startet **von selbst** (sie hat gewartet). A wieder an → A wartet, bis B aus ist. | [Simuliert ✓] [Gerät] |
| B3 | Falls beide laufen: A ausschalten. | Nur A stoppt (Bild weg). B läuft weiter. A wieder an → beide laufen. | [Simuliert ✓] [Gerät] |
| B4 | A und B **schnell abwechselnd** je 4 × tippen. | Danach passt bei jeder Kamera der Schalter zum Bild (an = Bild, aus = kein Bild). **Keine** Meldung „nur eine Kamera“, wenn B1 beide gezeigt hat. Die Knöpfe einer Karte bleiben beim Umschalten an ihrem Platz; es öffnet sich kein anderer Dialog. | [Simuliert ✓] [Gerät] |
| B5 | Kamera A umbenennen (z. B. „Links“), Liste neu ordnen bzw. Seite neu laden, dann „Links“ ausschalten. | Es stoppt genau die Kamera „Links“, keine andere. | [Simuliert ✓] [Gerät] |
| B6 | Kamera A am Hub abziehen. | Warnung für A. B läuft weiter. Wieder einstecken → A startet wieder. | [Simuliert ✓] (nachgebaut) [Gerät] |
| B7 | iPhone als Zusatzkamera koppeln. Am iPad „deaktivieren“, dann „aktivieren“. | Das iPhone hält an („Vom Hauptgerät deaktiviert“) und startet wieder. Das iPad zeigt die Bestätigung. | [Simuliert ✓] [Gerät] |
| B8 | iPhone-App schließen. Am iPad auf der iPhone-Karte „deaktivieren“ tippen, dann die iPhone-App wieder öffnen. | Die Karte zeigt „Steuerverbindung: nicht verbunden“. Keine andere Kamera reagiert. Nach dem Öffnen bleibt die iPhone-Kamera angehalten (das iPad schickt „pause“ beim Wiederverbinden). | [Gerät] (Befehl an ein entferntes Gerät wird abgelehnt: [Simuliert ✓]) |
| B9 | „Alle Verbindungen trennen“, dann „Alle Kameras verbinden“. | Alle stoppen bzw. starten. Die Meldung nennt fehlgeschlagene Kameras **mit Namen**. | [Simuliert ✓] [Gerät] |
| B10 | Mit zwei laufenden Kameras 10 Aufnahmen werfen (wie A4). | Jeder Dart genau einmal. Wurde der Dart von beiden gesehen, zeigt die Scheibe beide Kamera-Punkte. | [Gerät] |

## Teil E – Eintrag-Hilfe mit der echten DartCounter- oder Darts-Scorer-180-App

**Noch nie mit den echten Apps gemacht** – die automatischen Tests spielen nur DartKamm durch. Am besten zwei Geräte: DartKamm
auf dem einen, die andere App auf dem anderen. Zuerst ein **privates Übungsspiel**, kein gewertetes.

Vorbereitung: ⚙ Einstellungen → „Eintrag-Hilfe“ → App einschalten. In beiden Apps ein neues Spiel **501, Double Out**.

| Nr | Schritt | Erwartet | Art |
|---|---|---|---|
| E1 | T20, S20, S5 werfen oder eintippen, Korrekturzeit abwarten. | Karte: groß **85**, „danach zeigt DartCounter **416**“. | [Simuliert ✓] [Gerät] |
| E2 | 85 in der anderen App eintippen. | Dort steht **416**. | [Gerät] |
| E3 | „✓ Eingetragen – zeigt 416“ tippen. | Die Karte wird ruhig, „Stand von dir bestätigt“. | [Simuliert ✓] [Gerät] |
| E4 | Absichtlich falsch: 60 werfen, dort **100** eintippen. Dann „Zeigt etwas anderes“ und die Zahl von dort eingeben. | DartKamm hält an: „Dort wurden 100 statt 60 Punkte eingetragen.“ | [Simuliert ✓] [Gerät] |
| E5 | Dort berichtigen, dann „Dort berichtigt“ tippen. | Beide Stände gleich, es geht weiter. Bitte notieren, **wie** sich die Eingabe dort ändern ließ. | [Gerät] |
| E6 | Eine schon eingetragene Aufnahme in DartKamm mit „Rückgängig“ zurücknehmen und anders eintragen. | Karte: „statt … eintragen“ bzw. „zurücknehmen“. | [Simuliert ✓] [Gerät] |
| E7 | Überwerfen. | Karte: „überworfen – 0 eintragen“. Bitte notieren, was die App bei „überworfen“ verlangt (0 oder die Punkte). | [Gerät] |
| E8 | Leg mit einem Checkout beenden. | Karte nennt Punkte und Zahl der Darts. Bitte notieren, wonach die App fragt. | [Gerät] |
| E9 | Online gegen einen Freund in der anderen App: „Neues Spiel“ → du und „+ Gegner in der anderen App“. | DartKamm zählt nur dich. Gewinnt der Gegner, „… hat das Leg gewonnen“ tippen → neues Leg, richtiger Beginner. | [Simuliert ✓] DartKamm-Seite · [Gerät] |
| E10 | DartKamm mitten im Spiel schließen und öffnen, bevor eingetragen ist. | Die offene Aufnahme steht noch auf der Karte. | [Simuliert ✓] [Gerät] |

## Ergebnis eintragen

| Nr | Beobachtet | OK / Fehler | Bemerkung (Bildschirmfoto?) |
|---|---|---|---|
| A1 | | | |
| A2 | | | |
| … | | | |

Bei einem Fehler bitte notieren:
1. **Nr.** des Schritts
2. was zu sehen war (Bildschirmfoto)
3. die letzten Zeilen aus „Letzte Ereignisse“

Bei B1 bitte immer melden, was erschien. Daran hängt, ob am iPad zwei USB-Kameras gleichzeitig gehen.

## Automatische Tests selbst ausführen (Entwickler)

```bash
npm test                                   # Unit-Tests, u. a. fusion-sammler, idempotenz, localcams
npm start &                                 # App lokal
node test/e2e/manueller-modus.cjs /tmp/mm  # Teil M (ganzes Spiel, sechs Bildschirmgrößen, Bildschirmfotos)
node test/e2e/zaehlen-integritaet.cjs      # Teil A (Logik, eingespeiste Kamera-Meldungen)
node test/e2e/eintrag-hilfe.cjs            # Teil E (nur die DartKamm-Seite, ohne die echten Apps)
node test/e2e/kameraverwaltung.cjs /tmp/dartcam-e2e   # Teil B (braucht zusätzlich PeerJS-Server :9000, siehe test/e2e/README.md)
```
