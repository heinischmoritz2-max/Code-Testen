# Browser-Tests mit simuliertem Kamerabild

Chromium bekommt ein erzeugtes Video (Y4M) als „Kamera“. Das prüft die komplette Kette
Kamera → Erkennung → Feinstufe → Fusion → Spiel → Schnittstelle. **Ersetzt keine Messung an einer
echten Scheibe** (siehe docs/TESTPLAN.md).

```bash
npm start &                                   # App auf http://localhost:8080
(cd bridge && npm install && npm start) &     # Bridge auf Port 8787
mkdir -p /tmp/dartcam-e2e
node test/e2e/gen-video-normal.cjs /tmp/dartcam-e2e/board.y4m       # T20, D12, 25, Ziehen
node test/e2e/gen-video-schwierig.cjs /tmp/dartcam-e2e/board2.y4m   # Draht, Abpraller, Kamera verschoben
node test/e2e/normal.cjs /tmp/dartcam-e2e
node test/e2e/schwierig.cjs /tmp/dartcam-e2e
```

Erwartet:
* `normal` → T20 und 25 sicher; D12 liegt 2,8 mm vom Draht und wird **nicht** gewertet („Punkte nicht
  erkannt“, Auswahl D12/S12). Nach Auswahl von D12 läuft die Korrekturzeit (5 s), dann wird
  `T20,D12,25=109` gewertet. Optional 3. Argument `'{"speechLang":"en","commitDelay":false}'`.
* `schwierig` → beide Darts am Draht nicht gewertet, Ziehen blockiert, nach Auswahl
  Aufnahme `S20,Miss=20`, Warnung „Kamera bewegt“.
Benötigt Playwright mit Chromium.
