# Leistung (24.12.2026)

**Kurz:** Die App lädt schnell, bleibt auch nach einer Stunde Dauerbetrieb flüssig und braucht dabei kaum mehr Speicher.
Gemessen auf einem Linux-Rechner, **nicht** auf einem echten iPad oder iPhone.

## Laden (Lighthouse, veröffentlichte Seite, Mittelwert aus 3 Messungen)

LIGHTHOUSE_TABELLE

- **SEO 54 ist gewollt:** Die Seite sagt Suchmaschinen ausdrücklich „nicht aufnehmen“, damit man sie nicht über Google findet.
- Interaction to Next Paint (INP) misst Lighthouse nicht; die Zeit je Tastendruck steht unten.

## Was verbessert wurde

| Änderung | Wirkung |
|---|---|
| Programmdateien werden gleichzeitig statt nacheinander geladen (Vorab-Liste in `index.html`) | Start bis zum ersten Tippen etwa 20 % schneller: mit WLAN 316 → 258 ms, mit langsamem Mobilfunk 774 → 621 ms (lokal gemessen, HTTP/2, Mittelwert aus 9) |
| Schrift, Kontrast, Vorlesetexte | Lighthouse Bedienhilfen siehe Tabelle |

Ein Bündeln aller Dateien zu einer einzigen wurde bewusst **nicht** gemacht: Der Gewinn wäre klein, dafür gäbe es einen Bauschritt,
der selbst Fehler machen kann, und der Dateivergleich „veröffentlicht = Quelle“ wäre nicht mehr möglich.

## Größe

| Teil | Dateien | Größe | übertragen |
|---|---|---|---|
| Programm (`js/`) | 52 | 771 KB | 234 KB |
| Fremde Bausteine (`vendor/`: Verbindung, QR-Code) | 2 | 146 KB | 32 KB |
| Seite und Gestaltung | 2 | 94 KB | 19 KB |
| Symbole | – | 68 KB | 67 KB |

Beim ersten Öffnen werden etwa 311 KB geladen, danach startet die App auch ohne Internet.

## Dauerbetrieb

| Lauf | Dauer | Speicher | Seite | Ergebnis |
|---|---|---|---|---|
| **Zwei verbundene Geräte, drei Kameras**, 222 Aufnahmen, 443 Korrektur-Rückfragen, 3 neue Spiele | 60 Minuten | iPad 3,4 → 4,9 MB (ab Minute 25 gleichbleibend 4,8–4,9), iPhone 1,6 → 1,9 MB | Elemente und Ereignis-Horcher gleichbleibend | 0 Fehler, durchgehend 15 Bilder je Sekunde |
| Ein Gerät, 45 Spiele hintereinander | – | 2,6 → 3,1 MB | 3463 → 3463 Elemente | Tastendruck 2,6 → 2,5 ms |
| 120-mal Dialoge öffnen und schließen | – | 3,9 → 4,0 MB | gleich | kein Leck |
| 12-mal Kamera aus und an | – | 3,3 → 3,5 MB | gleich | kein Leck |

Gemessen wird der Speicher des Programms nach dem Aufräumen. Bilder und Videos der Kamera liegen außerhalb davon.

## Rechenlast der Kamera-Erkennung (640 × 480, 15 Bilder je Sekunde)

| | Kamera aus | Erkennung läuft |
|---|---|---|
| Testrechner | 2 % | 17 % |
| künstlich auf ein Viertel gebremst | 15 % | 76 % |

**Folge:** Auf sehr alten Geräten kann die Erkennung knapp werden. Das eigene Gerät zeigt die Bilder je Sekunde bei jeder Kamera an;
bleiben sie deutlich unter 10, eine Kamera weniger benutzen oder das ältere Gerät nur zum Eintippen nehmen.

## Selbst messen

`npm run test:alles -- dauerlast` prüft Speicher und Tastendruck. Lighthouse steckt in Chrome am Computer:
App auf einem freigegebenen Computer öffnen → Entwicklertools (F12) → „Lighthouse“ → „Seitenaufbau analysieren“.
