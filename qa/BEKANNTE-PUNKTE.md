# Bekannte Punkte

Stand 24.12.2026. „Offen“ heißt: bekannt und beschrieben, aber nicht gelöst oder nicht prüfbar.

| Nr | Punkt | Wirkung | Stufe | Stand | Was hilft |
|---|---|---|---|---|---|
| B-01 | Treffsicherheit der Kamera am echten Board ist nicht gemessen | unbekannt, wie oft ein Dart falsch oder gar nicht erkannt wird | hoch | offen, nur am Board prüfbar | Korrekturfenster an lassen, 300-Dart-Messung |
| B-02 | Safari auf echtem iPad und iPhone wurde nicht getestet | Abweichungen möglich (Tippen, Kamera, Home-Bildschirm-App) | mittel | offen | [HANDTESTS.md](HANDTESTS.md) Teil A–C |
| B-03 | Eintrag-Hilfe wurde nicht an den echten Apps DartCounter und Darts Scorer 180 geprüft | Anzeige könnte nicht zum Ablauf der App passen | mittel | offen | Handtests H40, H41 |
| B-04 | Keine Übertragung ohne eigenes Tippen in fremde Apps | man tippt den Wert selbst ein | – | bleibt so | von den Anbietern untersagt |
| B-05 | Safari und die App auf dem Home-Bildschirm haben je nach iOS-Version getrennte Speicher | eventuell braucht die Home-Bildschirm-App einen eigenen Link | niedrig | am Gerät zu prüfen (H04) | zweiten Link anfordern |
| B-06 | Neue Adresse = leerer Speicher | Spieler und Verlauf fehlen zuerst | niedrig | gelöst durch Sicherung | „Sicherung laden“ (H05) |
| B-07 | Kopplung iPad–iPhone braucht Internet und den öffentlichen Dienst PeerJS | ohne ihn keine neue Kopplung; ein Spiel im manuellen Modus läuft weiter | niedrig | offen | eigener Vermittlungsserver |
| B-08 | Geräte in verschiedenen Netzen finden sich nicht immer (kein TURN-Server) | Online-Spiel oder Zuschauen klappt dann nicht | niedrig | offen | gleiches WLAN benutzen |
| B-09 | Kamera stoppt, wenn die App im Hintergrund ist | keine Erkennung, solange eine andere App vorne ist | mittel | Vorgabe von Safari | Split View oder zweites Gerät |
| B-10 | Netlify blendet unten rechts ein Abzeichen ein („Powered by Netlify“). Im kostenlosen Tarif lässt es sich **nicht** ausblenden | Die App hält Platz frei. „Weiter“ kann nur noch in diesen Fällen darunter liegen, dann kurz rollen: iPhone mini und SE im Safari-Tab, drei oder mehr Spieler oder Cricket auf dem iPhone | niedrig | Vorgabe des Tarifs | App vom Home-Bildschirm öffnen (mehr Höhe) oder bezahlter Tarif |
| B-11 | Kostenloser Netlify-Tarif: 300 Punkte im Monat, eine Veröffentlichung kostet 15 | nach etwa 20 Veröffentlichungen im Monat ist Schluss | niedrig | Vorgabe | Änderungen sammeln |
| B-12 | Daten liegen nur auf dem Gerät, ohne automatische Sicherung | beim Löschen der Websitedaten sind sie weg | mittel | bekannt | regelmäßig „Sicherung speichern“ |
| B-13 | Bluetooth (GoPro) geht nicht in Safari | GoPro-Steuerung nur mit einem Browser mit Web Bluetooth | niedrig | Vorgabe von Apple | `docs/BLUETOOTH.md` |
| B-14 | App in zwei Fenstern auf demselben Gerät offen: Es gibt nur **ein** laufendes Spiel | nach dem Neuladen gilt das Spiel, in dem zuletzt geworfen wurde. Spieler, Statistik und Verlauf bleiben aus beiden erhalten | niedrig | bekannt | nur ein Fenster zum Spielen benutzen |
| B-15 | iPhone quer mit eingeblendeter Safari-Leiste | „Weiter“ liegt etwa 20 Punkte unter dem Rand, einmal kurz rollen | niedrig | bekannt | App auf den Home-Bildschirm legen, dann fällt die Leiste weg |
| B-16 | Safari löscht gespeicherte Website-Daten, wenn man die Seite an sieben Tagen, an denen man Safari benutzt, nicht öffnet ([„7-Day Cap“ bei WebKit](https://bugs.webkit.org/show_bug.cgi?id=211775), Quellen von 2020 bis 2022) | Spieler, Verlauf, Kalibrierung und Einstellungen wären weg, wenn man die App nur im Safari-Tab benutzt | mittel | Vorgabe von Safari. Apps auf dem Home-Bildschirm sind laut WebKit ausgenommen. Die App bittet den Browser zusätzlich, die Daten bei Platzmangel zu behalten | App auf den Home-Bildschirm legen und **dort** spielen, regelmäßig „Sicherung speichern“ |
| B-17 | Im iPad- und iPhone-Simulator (Safari 18.5) kamen einzelne Tipps auf das Tastenfeld nicht an, der Punktestand war danach falsch. Ob die App oder die Fernsteuerung des Simulators schuld ist, ist **nicht geklärt**. Safari auf dem Mac, Firefox, WebKitGTK, Chromium und Edge haben das nicht gezeigt | im schlimmsten Fall fehlt ein Dart | hoch, falls es an der App liegt | offen: Die Vergleichsprobe `tipp-probe.cjs` liegt bereit, am 24.12.2026 war elfmal hintereinander kein Mac frei (05:01–06:18 und 08:40–10:12 Uhr UTC) | Handtest H14 am Gerät; Prüfung bei GitHub neu starten |

Punkte zur Sicherheit stehen in [SICHERHEIT.md](SICHERHEIT.md) (S-05 bis S-12).

## Bei dieser Prüfung gefunden und behoben

| Fund | Stufe | Beleg |
|---|---|---|
| Fremdes Gerät konnte als „Zusatzkamera“ eigenen Code ausführen | hoch | S-01 |
| Keine Inhaltsregel für Programmcode | mittel | S-02 |
| Fremde Zusatzkamera konnte eine eigene Kamera ersetzen | mittel | S-03 |
| Beschädigte Spielerdaten oder ein beschädigtes laufendes Spiel verhinderten den Start der App | mittel | `kaputte-daten.cjs` (320 Fälle, jetzt alle bestanden) |
| Messmodus: Ein von Hand nachgetragener Dart ließ sich nicht mehr korrigieren; zurückgenommene Nachträge zählten weiter als „nicht erkannt“ und hätten die Messung verfälscht | mittel | `kontrolle-fehler.cjs messmodus`, gefunden von `zufallstippen.cjs` |
| Zwei offene Fenster: Das eine überschrieb still die Spieler und Spiele des anderen | mittel | `speicher.cjs` (vorher 4 von 7 Prüfungen falsch) |
| Ohne Internet direkt nach einem Update konnten alte und neue Dateien gemischt werden | niedrig | `dateien.test.js`, `aktualisierung.cjs` |
| iPhone quer: Zahlentasten nur 40 statt 44 Punkte breit; „Weiter“ auf iPad quer (mit Safari-Leiste) und großen iPhones bis 96 Punkte unter dem Rand | niedrig | `geraeteprofile.cjs` |
| Netlifys Abzeichen lag über „Weiter“, wenn die App im Safari-Tab lief (iPhone, iPad quer) oder am Laptop: Wer dort tippte, traf die Werbung | mittel | `geraeteprofile.cjs`: vorher auf 11 von 22 nachgestellten Geräten, jetzt auf keinem |
| Online-Spiel: Bei stark ausgelastetem Gerät wurde der eigene Gegner manchmal als „besetzt“ abgewiesen (Meldung „Spiel nicht gefunden – Code prüfen“). Zuschauer sahen manchmal bis zum nächsten Dart keinen Spielstand | mittel | im echten Browser unter Volllast: vorher 75 von 80 Beitritten, jetzt 80 von 80; Zuschauer 79 → 80 von 80; dazu drei Tests in `net.test.js` |
| Vergrößern gesperrt, zu wenig Kontrast, Vorlesetexte | mittel | [BEDIENHILFEN.md](BEDIENHILFEN.md) |
| Spieler-Dialog ließ sich seitlich verschieben (entstand während dieser Prüfung) | niedrig | `darstellung.cjs`, `andere-browser.cjs` |
| 11 Browser-Tests konnten nie „Fehler“ melden | mittel (Prüfung) | haben jetzt echte Prüfungen |
| Ohne Kamera: Wer den dritten Dart in der Korrekturzeit zurücknahm, dessen Aufnahme wurde kurz darauf mit nur zwei Darts gewertet, und der Nächste war dran | mittel | `spielerwechsel.cjs`, `commit.test.js`; auch schon in v39 enthalten |
| Langer Name ohne Leerzeichen machte die Seite breiter als den Bildschirm | niedrig | `spielerwechsel.cjs` (sieben Bildschirmgrößen) |
| Neues Spiel kurz nach einem Spielerwechsel: „Weiter“ wurde bis zu 4 s lang mit „Schon weitergeschaltet“ abgewiesen, der Schutz stammte noch aus dem alten Spiel (nur v40) | niedrig | gefunden von `spielerwechsel-zufall.cjs`, jetzt auch in `spielerwechsel.cjs` |
| Schnitt-Ansage nach jeder Aufnahme schnitt die angesagten Punkte ab (entstand mit dem schnelleren Spielerwechsel) | niedrig | `spielerwechsel.cjs`, `speech.test.js` |
| Bedienhilfen-Test meldete je nach Zufallsspiel die gewünschte blasse Anzeige als Kontrastfehler | niedrig (Prüfung) | `bedienhilfen.cjs` |
| Kamera-Teile von `kontrolle-fehler` schlugen manchmal fehl (2 von 5 Gesamtläufen, 1 von 60 Wiederholungen): Die künstliche Kamera des Testbrowsers blieb hängen, auch auf einer leeren Seite ohne die App | niedrig (Prüfung) | Der Test macht jetzt diese Gegenprobe. Nur wenn sie ebenfalls hängt, läuft der Teil einmal neu in einem frischen Browser, und das steht im Protokoll |
| Ein Test las die ältesten statt der neuesten Protokollzeilen | niedrig (Prüfung) | `kameraverwaltung.cjs` |
