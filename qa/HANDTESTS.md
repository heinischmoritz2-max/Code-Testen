# Handtests mit echten Geräten

Diese Tests kann nur jemand mit den echten Geräten machen. **Bisher ist keiner davon ausgeführt** – das Feld „Ergebnis“ ist
überall noch offen. Der Teil A und B dauert zusammen etwa 15 Minuten.

**So geht es:** Schritte machen, unter „Was ich gesehen habe“ kurz notieren, „Bestanden“ oder „Fehler“ ankreuzen (`[x]`).
Bei einem Fehler hilft ein Bildschirmfoto. Du kannst mir die Ergebnisse auch einfach schreiben, z. B. „H04: Fehler, verlangt neuen Link“.

| | |
|---|---|
| Datum | |
| Gerät und iOS-/iPadOS-Version | |
| Adresse der App | dartkamm-app.netlify.app |
| Stand (steht in der Datei `sw.js`) | dartcam-v44 |

## A – Start und Zugang

### H01 · App über den Freigabe-Link öffnen

| | |
|---|---|
| Zweck | Der Zugang funktioniert auf diesem Gerät |
| Voraussetzung | Neuer, unbenutzter Link für dieses Gerät |
| Gerät | iPad, iPhone |
| Schritte | 1. Link in **Safari** öffnen<br>2. Warten, bis der Startbildschirm erscheint |
| Erwartet | Startbildschirm mit „Manueller Dartmodus“ und „Kameramodus“. In der Adresse steht kein langer Code mehr. |
| Was ich gesehen habe | |
| Ergebnis | [ ] Bestanden  [ ] Fehler  [ ] nicht möglich |
| Notizen | |

### H02 · Ohne Freigabe bleibt alles zu

| | |
|---|---|
| Zweck | Fremde kommen nicht hinein |
| Voraussetzung | Ein Gerät ohne Freigabe oder ein privates Safari-Fenster |
| Gerät | iPhone privat |
| Schritte | 1. `dartkamm-app.netlify.app` eintippen |
| Erwartet | Nur „Seite nicht gefunden“. Kein Name, kein Knopf. |
| Was ich gesehen habe | |
| Ergebnis | [ ] Bestanden  [ ] Fehler  [ ] nicht möglich |
| Notizen | |

### H03 · Benutzter Link geht kein zweites Mal

| | |
|---|---|
| Zweck | Ein weitergeleiteter Link nützt nichts |
| Voraussetzung | H01 bestanden |
| Gerät | privates Safari-Fenster |
| Schritte | 1. Denselben Link noch einmal öffnen |
| Erwartet | „Freigabe-Link schon benutzt“, die App öffnet sich nicht. |
| Was ich gesehen habe | |
| Ergebnis | [ ] Bestanden  [ ] Fehler  [ ] nicht möglich |
| Notizen | |

### H04 · Als App auf den Home-Bildschirm

| | |
|---|---|
| Zweck | Vollbild ohne Safari-Leiste |
| Voraussetzung | H01 bestanden |
| Gerät | iPad, iPhone |
| Schritte | 1. Safari: Teilen → „Zum Home-Bildschirm“ → Hinzufügen<br>2. Symbol DartKamm antippen |
| Erwartet | App öffnet sich im Vollbild und verlangt keinen neuen Link. (Falls doch: aufschreiben, siehe Bekannte Punkte B-05.) |
| Was ich gesehen habe | |
| Ergebnis | [ ] Bestanden  [ ] Fehler  [ ] nicht möglich |
| Notizen | |

### H05 · Sicherung laden

| | |
|---|---|
| Zweck | Spieler und Verlauf kommen mit auf die neue Adresse |
| Voraussetzung | Sicherungsdatei auf dem Gerät (Dateien-App) |
| Gerät | iPad |
| Schritte | 1. 👥 → „📂 Sicherung laden“<br>2. Datei wählen, Zusammenfassung lesen<br>3. „Ersetzen“ (leere App) oder „Zusammenführen“ |
| Erwartet | „Sicherung geladen – App startet neu“. Danach ist der Verlauf da und alle Spieler, die du vorher angelegt hattest. (Nur eingetippte Namen sind keine angelegten Spieler.) |
| Was ich gesehen habe | |
| Ergebnis | [ ] Bestanden  [ ] Fehler  [ ] nicht möglich |
| Notizen | |

### H06 · Ohne Internet spielen

| | |
|---|---|
| Zweck | Offline-Speicher funktioniert |
| Voraussetzung | App einmal mit Internet geöffnet |
| Gerät | iPad, iPhone |
| Schritte | 1. App schließen, Flugmodus an<br>2. App öffnen, ein paar Darts eintippen<br>3. Flugmodus aus |
| Erwartet | App startet, Tasten zählen normal. |
| Was ich gesehen habe | |
| Ergebnis | [ ] Bestanden  [ ] Fehler  [ ] nicht möglich |
| Notizen | |

### H24 · Freigabe-Passwort

| | |
|---|---|
| Zweck | Ein Hauptgerät schaltet ein anderes Gerät frei |
| Voraussetzung | Hauptlink auf dem ersten Gerät geöffnet; ein zweites Gerät ohne Freigabe (oder ein privates Safari-Fenster) |
| Gerät | iPad, iPhone |
| Schritte | 1. Hauptgerät: Einstellungen → „🔒 Zugang & Freigaben“ → „Freigabe-Passwort erstellen“<br>2. Zweites Gerät: `dartkamm-app.netlify.app/freigabe` öffnen, Passwort eintippen<br>3. Dasselbe Passwort in einem weiteren privaten Fenster eingeben<br>4. Hauptgerät: das zweite Gerät in der Liste sperren und dort neu laden |
| Erwartet | 2. Die App öffnet sich. 3. „Passwort schon benutzt“. 4. „Seite nicht gefunden“. |
| Was ich gesehen habe | |
| Ergebnis | [ ] Bestanden  [ ] Fehler  [ ] nicht möglich |
| Notizen | |

## B – Manueller Dartmodus

### H10 · 501 mit Tastenfeld

| | |
|---|---|
| Zweck | Zählen, Rest und Spielerwechsel |
| Voraussetzung | – |
| Gerät | iPad, iPhone |
| Schritte | 1. „Manueller Dartmodus“ → 501, zwei Spieler → „Spiel starten“<br>2. Triple, 20 – dreimal |
| Erwartet | Rest 321, knapp eine Sekunde steht der Name von Spieler 2 groß im Bild, dann ist er dran. Keine Frage nach der Kamera. |
| Was ich gesehen habe | |
| Ergebnis | [ ] Bestanden  [ ] Fehler  [ ] nicht möglich |
| Notizen | |

### H11 · Rückgängig und Korrigieren

| | |
|---|---|
| Zweck | Falsche Eingaben lassen sich beheben |
| Voraussetzung | H10 |
| Gerät | iPad, iPhone |
| Schritte | 1. Triple 20 eintragen → „↶ Rückgängig“<br>2. Triple 19 eintragen, den Dart antippen, Triple 20 wählen |
| Erwartet | Zuerst verschwindet genau ein Dart, dann wird aus T19 ein T20. |
| Was ich gesehen habe | |
| Ergebnis | [ ] Bestanden  [ ] Fehler  [ ] nicht möglich |
| Notizen | |

### H12 · Überworfen

| | |
|---|---|
| Zweck | Bust-Regel |
| Voraussetzung | Rest unter 180 |
| Gerät | iPad, iPhone |
| Schritte | 1. Mehr werfen als übrig ist (oder Rest 1 erzeugen) |
| Erwartet | „Überworfen“, der alte Stand bleibt. |
| Was ich gesehen habe | |
| Ergebnis | [ ] Bestanden  [ ] Fehler  [ ] nicht möglich |
| Notizen | |

### H13 · Checkout

| | |
|---|---|
| Zweck | Spielende |
| Voraussetzung | Spieler mit Rest 40 |
| Gerät | iPad, iPhone |
| Schritte | 1. Double, 20 |
| Erwartet | „🏆 … gewinnt das Spiel!“ und die Statistik. |
| Was ich gesehen habe | |
| Ergebnis | [ ] Bestanden  [ ] Fehler  [ ] nicht möglich |
| Notizen | |

### H14 · Schnelles Tippen

| | |
|---|---|
| Zweck | Kein Zoomen, kein verlorener Tipp |
| Voraussetzung | laufendes Spiel |
| Gerät | iPad, iPhone |
| Schritte | 1. Zweimal ganz schnell auf 20 tippen |
| Erwartet | Genau zwei Darts (S20, S20), die Seite zoomt nicht. |
| Was ich gesehen habe | |
| Ergebnis | [ ] Bestanden  [ ] Fehler  [ ] nicht möglich |
| Notizen | |

### H23 · Spielerwechsel

| | |
|---|---|
| Zweck | Name des nächsten Spielers, Eingabesperre, Rückgängig |
| Voraussetzung | laufendes Spiel mit zwei Spielern |
| Gerät | iPad, iPhone |
| Schritte | 1. Drei Darts eintippen und sofort weiter schnell auf Tasten tippen, solange der Name im Bild steht<br>2. Drei Darts eintippen und noch während der Name steht „↶ Rückgängig“ tippen<br>3. Eine Runde ohne Zusatztipps spielen und nur zuschauen |
| Erwartet | 1. Kein Tipp landet beim nächsten Spieler. 2. Der Name verschwindet, nur der dritte Dart ist weg. 3. Der Name kommt weich, steht kurz scharf, verschwimmt leicht, während er noch voll zu sehen ist, und löst sich dann auf, ohne Ruckeln; das Ganze dauert knapp eine Sekunde. |
| Was ich gesehen habe | |
| Ergebnis | [ ] Bestanden  [ ] Fehler  [ ] nicht möglich |
| Notizen | |

### H15 · Drehen

| | |
|---|---|
| Zweck | Alles bleibt sichtbar |
| Voraussetzung | laufendes Spiel |
| Gerät | iPad, iPhone |
| Schritte | 1. Gerät hoch und quer halten |
| Erwartet | Nichts ist abgeschnitten, „Weiter ›“ ist erreichbar und liegt nicht unter dem Abzeichen „Powered by Netlify“ (iPhone quer: einmal kurz rollen). |
| Was ich gesehen habe | |
| Ergebnis | [ ] Bestanden  [ ] Fehler  [ ] nicht möglich |
| Notizen | |

### H16 · App schließen und weiterspielen

| | |
|---|---|
| Zweck | Der Spielstand geht nicht verloren |
| Voraussetzung | laufendes Spiel |
| Gerät | iPad, iPhone |
| Schritte | 1. App wegwischen, neu öffnen<br>2. „▶ Spiel fortsetzen“ |
| Erwartet | Derselbe Stand, derselbe Spieler ist dran. |
| Was ich gesehen habe | |
| Ergebnis | [ ] Bestanden  [ ] Fehler  [ ] nicht möglich |
| Notizen | |

### H17 · Letzte zwei Runden

| | |
|---|---|
| Zweck | Blasse Anzeige neben dem Rest |
| Voraussetzung | mindestens 3 Runden gespielt |
| Gerät | iPad, iPhone |
| Schritte | 1. Neben die große Zahl schauen |
| Erwartet | Die letzten zwei Runden stehen dort blass, die neueste oben. |
| Was ich gesehen habe | |
| Ergebnis | [ ] Bestanden  [ ] Fehler  [ ] nicht möglich |
| Notizen | |

### H18 · Alle Spiele starten

| | |
|---|---|
| Zweck | Jeder Spielmodus läuft |
| Voraussetzung | – |
| Gerät | iPad oder iPhone |
| Schritte | 1. „Neues Spiel“ → nacheinander jeden Modus wählen, starten, 3 Darts eintippen |
| Erwartet | Jeder Modus startet und zählt sinnvoll: X01, 121, Checkout-Trainer, Around the Clock, Cricket, Bob’s 27, Shanghai, Halve-It, Highscore. |
| Was ich gesehen habe | |
| Ergebnis | [ ] Bestanden  [ ] Fehler  [ ] nicht möglich |
| Notizen | |

### H19 · Gegen den Bot

| | |
|---|---|
| Zweck | Computergegner wirft selbst |
| Voraussetzung | – |
| Gerät | iPad oder iPhone |
| Schritte | 1. „Neues Spiel“ → „+ Bot“ → „Spiel starten“, eine Aufnahme eintippen |
| Erwartet | Der Bot wirft drei Darts, danach bist du wieder dran. |
| Was ich gesehen habe | |
| Ergebnis | [ ] Bestanden  [ ] Fehler  [ ] nicht möglich |
| Notizen | |

## C – Ton und Anzeige

### H20 · Ansagen

| | |
|---|---|
| Zweck | Caller spricht |
| Voraussetzung | Ton an, Stummschalter aus |
| Gerät | iPad, iPhone |
| Schritte | 1. Aufnahme mit 60 eintippen, warten |
| Erwartet | Die Punktzahl wird angesagt. |
| Was ich gesehen habe | |
| Ergebnis | [ ] Bestanden  [ ] Fehler  [ ] nicht möglich |
| Notizen | |

### H21 · Caller aus und an

| | |
|---|---|
| Zweck | Einstellung bleibt |
| Voraussetzung | H20 |
| Gerät | iPad, iPhone |
| Schritte | 1. Oben 🔊 antippen, Aufnahme eintippen<br>2. App neu öffnen<br>3. Wieder einschalten |
| Erwartet | Stumm, auch nach dem Neustart; danach spricht er wieder. |
| Was ich gesehen habe | |
| Ergebnis | [ ] Bestanden  [ ] Fehler  [ ] nicht möglich |
| Notizen | |

### H22 · Vergrößern mit zwei Fingern

| | |
|---|---|
| Zweck | Seit heute erlaubt (Bedienhilfe) |
| Voraussetzung | – |
| Gerät | iPhone |
| Schritte | 1. Mit zwei Fingern aufziehen und wieder zusammenziehen |
| Erwartet | Die Seite wird größer und wieder normal, das Spiel läuft weiter. |
| Was ich gesehen habe | |
| Ergebnis | [ ] Bestanden  [ ] Fehler  [ ] nicht möglich |
| Notizen | |

## D – Kamera (Kurzfassung, ausführlich in docs/SPIELTEST.md)

### H30 · Kamera starten

| | |
|---|---|
| Zweck | Erlaubnis und Bild |
| Voraussetzung | iPad steht vor der Scheibe |
| Gerät | iPad |
| Schritte | 1. „Kameramodus“ → „Kamera starten“ → erlauben |
| Erwartet | Livebild der Scheibe, Anzeige der Auflösung. |
| Was ich gesehen habe | |
| Ergebnis | [ ] Bestanden  [ ] Fehler  [ ] nicht möglich |
| Notizen | |

### H31 · Kalibrieren

| | |
|---|---|
| Zweck | App kennt die Lage der Scheibe |
| Voraussetzung | H30, keine Darts in der Scheibe |
| Gerät | iPad |
| Schritte | 1. „Kalibrieren“, die vier Punkte setzen, speichern |
| Erwartet | Das Netz liegt genau auf den Drähten. |
| Was ich gesehen habe | |
| Ergebnis | [ ] Bestanden  [ ] Fehler  [ ] nicht möglich |
| Notizen | |

### H32 · 30 Darts vergleichen

| | |
|---|---|
| Zweck | Wie oft erkennt die Kamera richtig? |
| Voraussetzung | H31, Korrekturfenster an |
| Gerät | iPad |
| Schritte | 1. 30 Darts werfen, nach jedem vergleichen<br>2. Strichliste: richtig / „?“ / falsch / nicht gesehen |
| Erwartet | Kein falscher Wert ohne Rückfrage. Zahlen eintragen. Für eine echte Aussage: 300 Darts nach docs/TESTPLAN.md. |
| Was ich gesehen habe | |
| Ergebnis | [ ] Bestanden  [ ] Fehler  [ ] nicht möglich |
| Notizen | |

### H33 · iPhone als Zusatzkamera

| | |
|---|---|
| Zweck | Zwei Geräte zählen gemeinsam |
| Voraussetzung | Beide Geräte freigegeben, gleiches WLAN |
| Gerät | iPad + iPhone |
| Schritte | 1. iPhone: „📷 Als Zusatzkamera nutzen“, Code vom iPad eingeben, „Verbinden“, Kamera starten, kalibrieren<br>2. 5 Darts werfen |
| Erwartet | iPhone steht in der Kameraliste, jeder Dart zählt genau einmal. |
| Was ich gesehen habe | |
| Ergebnis | [ ] Bestanden  [ ] Fehler  [ ] nicht möglich |
| Notizen | |

### H34 · Zubehör

| | |
|---|---|
| Zweck | Fußpedal, GoPro, USB-Kamera |
| Voraussetzung | Nur wenn vorhanden |
| Gerät | iPad |
| Schritte | 1. Gerät nach Anleitung verbinden (docs/BLUETOOTH.md, docs/USB-KAMERAS.md) |
| Erwartet | Gerät erscheint in der App und reagiert. |
| Was ich gesehen habe | |
| Ergebnis | [ ] Bestanden  [ ] Fehler  [ ] nicht möglich |
| Notizen | |

## E – Andere Apps (Eintrag-Hilfe)

### H40 · DartCounter

| | |
|---|---|
| Zweck | Hilfe zeigt den richtigen Wert |
| Voraussetzung | DartCounter auf einem zweiten Gerät oder nebeneinander |
| Gerät | iPad |
| Schritte | 1. Eintrag-Hilfe für DartCounter einschalten<br>2. Drei Aufnahmen spielen und nach Anzeige eintippen |
| Erwartet | Beide Apps zeigen denselben Rest. |
| Was ich gesehen habe | |
| Ergebnis | [ ] Bestanden  [ ] Fehler  [ ] nicht möglich |
| Notizen | |

### H41 · Darts Scorer 180

| | |
|---|---|
| Zweck | wie H40 |
| Voraussetzung | Darts Scorer 180 |
| Gerät | iPad |
| Schritte | 1. wie H40 |
| Erwartet | wie H40 |
| Was ich gesehen habe | |
| Ergebnis | [ ] Bestanden  [ ] Fehler  [ ] nicht möglich |
| Notizen | |

## F – Daten

### H50 · Sicherung speichern

| | |
|---|---|
| Zweck | Datei landet auf dem Gerät |
| Voraussetzung | mindestens ein Spieler |
| Gerät | iPad, iPhone |
| Schritte | 1. 👥 → „💾 Sicherung speichern“ → „In Dateien sichern“ |
| Erwartet | In der Dateien-App liegt `dartkamm-sicherung-<Datum>.json`. |
| Was ich gesehen habe | |
| Ergebnis | [ ] Bestanden  [ ] Fehler  [ ] nicht möglich |
| Notizen | |

### H51 · Statistik

| | |
|---|---|
| Zweck | Werte stimmen |
| Voraussetzung | Spiel mit einem angelegten Spieler beendet |
| Gerät | iPad |
| Schritte | 1. 👥 → Spieler ansehen |
| Erwartet | Spiele, Average und Verlauf passen zum gespielten Spiel. |
| Was ich gesehen habe | |
| Ergebnis | [ ] Bestanden  [ ] Fehler  [ ] nicht möglich |
| Notizen | |
