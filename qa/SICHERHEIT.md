# Sicherheitsprüfung (24.12.2026)

Geprüft wurden App, Zugangsschutz, Bridge, Netlify-Einstellungen, fremde Pakete und die Git-Geschichte: durch Lesen des Codes,
mit gezielten Angriffen im Testbrowser (`test/e2e/sicherheit.cjs`, 27 Prüfungen) und von außen an der veröffentlichten Seite
(`scripts/pruefe-live.mjs`). Es war keine Prüfung durch eine unabhängige Firma.

**Ergebnis:** eine Lücke der Stufe **hoch** gefunden und geschlossen. Keine kritische. Offen sind nur Punkte der Stufe niedrig und Hinweise.

| Stufe | Gefunden | Behoben | Offen |
|---|---|---|---|
| Kritisch | 0 | – | 0 |
| Hoch | 1 | 1 | 0 |
| Mittel | 2 | 2 | 0 |
| Niedrig | 6 | 2 | 4 (bewusst, siehe unten) |
| Hinweis | 4 | – | 4 |

## Behoben

| Nr | Stufe | Fund | Lösung | Nachweis |
|---|---|---|---|---|
| S-01 | **Hoch** | Wer den 6-stelligen Kopplungscode kennt, konnte ein Gerät als „Zusatzkamera“ anmelden und über die Felder „Bilder pro Sekunde“ und „Auflösung“ eigenen Code in der App ausführen. | Nachrichten von Kameras werden beim Empfang geprüft: nur bekannte Arten und Felder, Zahlen bleiben Zahlen, Texte werden gekürzt (`cleanCameraHello`, `cleanCameraMessage` in `js/net.js`). Die Anzeige maskiert zusätzlich. | `sicherheit.cjs`, `net.test.js`; Gegenprobe: ohne die Lösung schlagen die Tests an |
| S-02 | Mittel | Es gab keine Inhaltsregel (Content-Security-Policy). Eine übersehene Lücke hätte sofort Code ausführen können. | Regel in `netlify.toml`: Programmcode nur von der eigenen Seite, keine Ereignis-Attribute, keine Plugins, kein Einbetten durch fremde Seiten. | `sicherheit.cjs`; Gegenprobe mit wieder eingebauter Lücke S-01: Elemente erscheinen, aber nichts wird ausgeführt |
| S-03 | Mittel | Eine fremde Zusatzkamera konnte die Kennung einer eigenen Kamera übernehmen und deren Meldungen ersetzen. | Fremde Geräte können die Kennung einer Kamera dieses Geräts nicht mehr belegen. | `sicherheit.cjs` |
| S-04 | Niedrig | Unvollständige Spielstände vom Gegner oder für Zuschauer lösten Skriptfehler aus. | Unvollständiges wird verworfen. | `sicherheit.cjs` |
| S-13 | Niedrig | Die Sperrseite („Seite nicht gefunden“) hatte keine eigenen Sicherheitsköpfe: Netlify wendet die Regeln aus `netlify.toml` nur auf Dateien an, nicht auf Antworten des Zugangsschutzes. | Eigene, noch strengere Regel in `netlify/zugang/core.js`: nichts nachladen, nicht einbettbar, Adresse mit Schlüssel wird nicht weitergegeben. Das versteckte Eingabefeld kommt ohne Ereignis-Attribut aus. | `test/zugang.test.js`, `test/e2e/zugang.cjs` |

## Offen (niedrig, bewusst so)

| Nr | Punkt | Warum es so bleibt | Was hilft |
|---|---|---|---|
| S-05 | Öffnet eine fremde Webseite die App in einem neuen Fenster, kann sie das laufende Spiel mitlesen (Namen, Punkte) und ihr Spielbefehle schicken. Einbetten in fremde Seiten ist gesperrt. | Beschriebene Funktion für eigene Programme (`docs/API.md`). Passiert nur, wenn die App über eine solche Seite geöffnet wird, nicht über das Symbol auf dem Home-Bildschirm. | „Verbindung für eigene Programme“ → „Token“ setzen: Befehle ohne Token werden dann abgelehnt |
| S-06 | Die Bridge ist ohne `DARTCAM_TOKEN` für alle im selben WLAN offen. | Sie läuft nur, wenn man sie selbst startet. | `DARTCAM_TOKEN` setzen ([README](../README.md), Abschnitt zur Bridge) |
| S-07 | Ist der Netlify-Speicher nicht erreichbar, kommt auch ein gesperrtes Gerät kurz wieder in die App. Fremde ohne Freigabe kommen trotzdem **nie** hinein. | Sonst wäre bei einer Netlify-Störung jedes eigene Gerät ausgesperrt. | Im Ernstfall neuen Schlüssel setzen und neu veröffentlichen: Dann verlieren alle Geräte den Zugang |
| S-08 | Die Kopplung von iPad und iPhone läuft über einen öffentlichen Vermittlungsdienst (PeerJS). Er sieht Kopplungscode und Internet-Adressen der Geräte. Bilder und Spielstände gehen verschlüsselt direkt zwischen den Geräten. | Ohne Vermittlung finden sich die Geräte nicht. Wer den Code hat, kann sich als Kamera anmelden. | Code nicht weitergeben; eigener Vermittlungsserver ist einstellbar |

## Hinweise

- **S-09:** Die Inhaltsregel erlaubt eingebettete Skripte (`'unsafe-inline'`), weil Netlify im kostenlosen Tarif sein Abzeichen so
  einbaut. Ereignis-Attribute bleiben trotzdem gesperrt (`script-src-attr 'none'`) – das ist der übliche Weg für Angriffe.
- **S-10:** Der Quellcode liegt öffentlich auf GitHub. Er enthält keine Geheimnisse, aber jeder kann ihn lesen und selbst betreiben.
- **S-11:** Der Zugangsschlüssel ist bei Netlify als normale Umgebungsvariable gespeichert. Wer in das Netlify-Konto kommt, kann
  Links erstellen. Deshalb: starkes Passwort und Zwei-Faktor-Anmeldung.
- **S-12:** Spielerdaten liegen unverschlüsselt im Browser des Geräts. Wer das entsperrte Gerät hat, sieht sie.

## Ohne Befund

| Bereich | Geprüft |
|---|---|
| Geheimnisse | Alle Dateien und die ganze Git-Geschichte: keine Schlüssel, Passwörter oder Zugangsdaten |
| Fremde Pakete | `npm audit` in Hauptprojekt, Bridge und Testpaket: 0 bekannte Lücken |
| Zugang von außen | 81 von 81 Adressen ohne Freigabe gesperrt, auch jede Programmdatei (erste Veröffentlichung; Wiederholung in [ABNAHME.md](ABNAHME.md)) |
| Freigabe-Links | Signatur (HMAC-SHA-256) nicht fälschbar, Einmal-Links gelten einmal, gesperrte Geräte bleiben draußen (`zugang.cjs`, `zugang.test.js`) |
| Cookie | `Secure`, `HttpOnly`, `SameSite=Lax`, an die Adresse gebunden (`__Host-`) |
| Kopfzeilen | HSTS, `nosniff`, `Referrer-Policy`, `Permissions-Policy` (Kamera und Bluetooth nur für die App, Mikrofon gesperrt) |
| Gefährliche Funktionen | kein `eval`, `new Function`, `document.write` |
| Eingaben | Sicherungsdatei, Schnittstelle, Gegner, Zuschauer, Adresszeile, beschädigter Speicher (320 Fälle) |
| Bridge | liefert keine Dateien außerhalb der App, begrenzt große Anfragen |

## Grenzen dieser Prüfung

- Netlify selbst, GitHub und der öffentliche Vermittlungsdienst wurden nicht geprüft.
- Adressen einzelner früherer Veröffentlichungen (`…--dartkamm-app.netlify.app`) waren von hier aus nicht erreichbar. Nach dem
  Aufbau läuft dort derselbe Zugangsschutz, das ist aber **nicht nachgeprüft**.
