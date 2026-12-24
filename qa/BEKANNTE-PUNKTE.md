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
| B-10 | Netlify fügt ein Abzeichen („Hosted on Netlify“) ein | kleine Karte am Rand der Seite | niedrig | Vorgabe des kostenlosen Tarifs | „Hide this badge“ antippen |
| B-11 | Kostenloser Netlify-Tarif: 300 Punkte im Monat, eine Veröffentlichung kostet 15 | nach etwa 20 Veröffentlichungen im Monat ist Schluss | niedrig | Vorgabe | Änderungen sammeln |
| B-12 | Daten liegen nur auf dem Gerät, ohne automatische Sicherung | beim Löschen der Websitedaten sind sie weg | mittel | bekannt | regelmäßig „Sicherung speichern“ |
| B-13 | Bluetooth (GoPro) geht nicht in Safari | GoPro-Steuerung nur mit einem Browser mit Web Bluetooth | niedrig | Vorgabe von Apple | `docs/BLUETOOTH.md` |

Punkte zur Sicherheit stehen in [SICHERHEIT.md](SICHERHEIT.md) (S-05 bis S-12).

## Bei dieser Prüfung gefunden und behoben

| Fund | Stufe | Beleg |
|---|---|---|
| Fremdes Gerät konnte als „Zusatzkamera“ eigenen Code ausführen | hoch | S-01 |
| Keine Inhaltsregel für Programmcode | mittel | S-02 |
| Fremde Zusatzkamera konnte eine eigene Kamera ersetzen | mittel | S-03 |
| Beschädigte Spielerdaten oder ein beschädigtes laufendes Spiel verhinderten den Start der App | mittel | `kaputte-daten.cjs` (320 Fälle, jetzt alle bestanden) |
| Vergrößern gesperrt, zu wenig Kontrast, Vorlesetexte | mittel | [BEDIENHILFEN.md](BEDIENHILFEN.md) |
| Spieler-Dialog ließ sich seitlich verschieben (entstand während dieser Prüfung) | niedrig | `darstellung.cjs`, `andere-browser.cjs` |
| 11 Browser-Tests konnten nie „Fehler“ melden | mittel (Prüfung) | haben jetzt echte Prüfungen |
| Ein Test las die ältesten statt der neuesten Protokollzeilen | niedrig (Prüfung) | `kameraverwaltung.cjs` |
