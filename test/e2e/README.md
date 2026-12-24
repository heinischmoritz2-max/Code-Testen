# Browser-Tests

Alles auf einmal, mit Servern und Testvideos: `npm run test:alles` ([Anleitung](../../qa/TESTANLEITUNG.md)).
Was jeder Test prüft: `npm run test:alles -- liste`, ausführlich im Kopf jeder Datei.

Kamera-Tests geben dem Browser ein gezeichnetes Video (Y4M) als Kamera. Sie prüfen den ganzen Weg Kamera → Erkennung → Zusammenführen →
Spiel → Schnittstelle. **Sie ersetzen keine Messung an einer echten Scheibe** (dafür [docs/TESTPLAN.md](../../docs/TESTPLAN.md)).

## Einen Test von Hand starten

Einfacher ist `npm run test:alles -- <name>`. Direkt geht es so, zum Beispiel zum Suchen eines Fehlers:

```bash
npm start &                                            # App auf http://localhost:8080
node test/e2e/kontrolle-fehler.cjs                     # Tests ohne Kamera brauchen meist nur die App
node test/e2e/kontrolle-fehler.cjs abgleich            # nur ein Teil

mkdir -p /tmp/videos && node test/e2e/gen-video-normal.cjs /tmp/videos/board.y4m
node test/e2e/normal.cjs /tmp/videos                   # Kamera-Tests brauchen den Ordner mit den Videos
```

- Welches Video zu welchem Test gehört, steht oben in `test/alles.mjs`.
- Bridge-Tests (`hintergrund`, `normal`, `userscript` …) brauchen die Bridge auf Port 8787 und laufen nacheinander.
- Geräte-Tests (`live-video`, `kameraverwaltung`, `mehrere-kameras`) brauchen einen PeerJS-Server auf `127.0.0.1:9000`.
- `zugang.cjs` braucht `zugang-server.mjs` (Nachbau des Netlify-Rands mit derselben Zugangslogik, Port 8090).
- `aktualisierung.cjs` braucht die Git-Geschichte, denn es holt sich daraus die alte Version.

## Andere Browser

```bash
DARTKAMM_BROWSER=/pfad/zu/msedge npm run test:alles          # alle Tests in Edge, Chrome oder Brave
node test/e2e/andere-browser.cjs --art firefox --treiber /pfad/geckodriver --browser /pfad/firefox
node test/e2e/andere-browser.cjs --art safari                # auf dem Mac, einmalig vorher: sudo safaridriver --enable
```

## Wahllos tippen

`node test/e2e/zufallstippen.cjs 1500 100 9` tippt neunmal 1500-mal auf irgendetwas. Gleiche Startzahl (hier 100) = gleiche Tipps, ein Fund
lässt sich also wiederholen.

## Was in den Kamera-Tests herauskommen soll

- `normal`: Das Video ist nur 640 Punkte breit (etwa 1,2 Punkte je Millimeter). T20 (4 mm vom Draht) und D12 (2,8 mm) gelten deshalb als
  unsicher und werden **nicht** gewertet, sondern zur Auswahl angeboten; die 25 zählt. Eine echte Kamera mit 1080p misst 2–3-mal feiner.
- `bulloff`: Runde 1 beide im 25er-Ring → neu werfen in umgekehrter Reihenfolge; Runde 2: Ben etwa 30 mm, Anna etwa 20 mm → Anna beginnt.
- `schwierig`: beide Darts am Draht nicht gewertet, Ziehen blockiert, nach der Auswahl zählt die Aufnahme T20 + Miss = 60, Warnung „Kamera bewegt“.
