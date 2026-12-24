# Test-Anleitung

So startest du die automatischen Tests und machst die Handtests. Vorkenntnisse sind nicht nötig, für die
automatischen Tests brauchst du aber einen Computer (Windows, Mac oder Linux) – auf dem iPad gehen sie nicht.

## 1. Einmalig einrichten

1. **Node.js 22** oder neuer installieren: <https://nodejs.org> (Knopf „LTS“).
2. Das Projekt herunterladen: auf GitHub grüner Knopf „Code“ → „Download ZIP“, danach entpacken.
3. Ein Terminal im Projektordner öffnen (Windows: Rechtsklick im Ordner → „In Terminal öffnen“) und eingeben:

```bash
npm install
npm install --prefix bridge
npm run test:einrichten
```

Der letzte Befehl lädt den Testbrowser. Dazu kommen beim ersten vollen Lauf etwa **1 GB Testvideos**, die der Computer selbst
erzeugt (Ordner für temporäre Dateien; mit `DARTKAMM_TESTVIDEOS=/anderer/ordner` änderbar).

## 2. Automatische Tests starten

| Befehl | Was passiert | Dauer (4 Kerne) |
|---|---|---|
| `npm test` | Rechen- und Logik-Tests ohne Browser | etwa 10 Sekunden |
| `npm run test:alles -- schnell` | Rechen-Tests und die wichtigsten Abläufe | etwa 1 Minute |
| `npm run test:alles` | alles, auch Kamerabilder, Netz, Sicherheit und Darstellung | etwa 7 bis 8 Minuten |
| `npm run test:alles -- cricket normal` | nur Tests, deren Name so beginnt | |
| `npm run test:alles -- liste` | zeigt alle Tests mit Erklärung | |

Mehr musst du nicht starten: Die Server (App, Bridge, Verbindungen, Zugangsschutz), die Testvideos und die Testbrowser
startet und beendet das Programm selbst. Deine echten Daten berührt es nicht – jeder Testbrowser beginnt leer und kommt
nicht ins Internet.

**Ergebnis lesen:** Am Ende steht „✓ Alle … Tests bestanden“ oder „✗ … fehlgeschlagen“ mit den Namen. Ausführlich:
`test-ergebnisse/bericht.md`, je Test ein Protokoll in `test-ergebnisse/protokolle/`. Der Rückgabewert ist 0 (gut) oder 1
(Fehler), damit auch andere Programme das Ergebnis verstehen. Ein Test, der gar nichts geprüft hat, zählt als Fehler.

**Wenn etwas nicht startet**

| Meldung | Lösung |
|---|---|
| „Port 8080 ist von einem anderen Programm belegt“ | das andere Programm beenden, dann noch einmal |
| „Es fehlt noch etwas: …“ | den genannten Befehl ausführen |
| „aktualisierung“ fehlt in der Liste | Projekt als ZIP geladen: Der Update-Test braucht die Git-Geschichte, alle anderen laufen |
| ein Kamera- oder Zeit-Test schlägt einzeln fehl | Computer war ausgelastet: allein wiederholen, z. B. `npm run test:alles -- timer-streifen` |

## 3. Die veröffentlichte App prüfen

Dafür braucht es den Zugangsschlüssel aus Netlify (Projekt → Environment variables → `DARTKAMM_ZUGANG_SECRET`). Er gehört in
eine Datei außerhalb des Projekts und **nie** auf GitHub.

```bash
npm run test:live -- --schluessel-datei /pfad/zum/schluessel
node test/e2e/live-rauchtest.cjs --schluessel-datei /pfad/zum/schluessel
```

- Der erste Befehl prüft von außen: Ohne Freigabe ist alles gesperrt, und jede veröffentlichte Datei ist Byte für Byte
  dieselbe wie im Projekt (SHA-256).
- Der zweite öffnet die App in einem echten Browser und spielt kurz.
- Beide legen kein Gerät an und verändern nichts.

## 4. Handtests

- **Kurzer Durchgang (etwa 15 Minuten):** [HANDTESTS.md](HANDTESTS.md). Jede Zeile hat Nummer, Voraussetzung, Schritte und
  erwartetes Ergebnis, dazu Felder zum Ausfüllen.
- **Am echten Board mit Kameras:** [docs/SPIELTEST.md](../docs/SPIELTEST.md)
- **Messgenauigkeit der Erkennung (mindestens 300 Darts):** [docs/TESTPLAN.md](../docs/TESTPLAN.md)

## 5. Was die automatischen Tests nicht können

Kameras, GoPro, Fußpedal, USB-Hub und die Apps DartCounter und Darts Scorer 180 sind **nachgebaut**. Ein echtes iPad oder iPhone
kommt nicht vor. Dafür sind die Handtests da. Was in welchem Browser geprüft ist, steht in [BROWSER-GERAETE.md](BROWSER-GERAETE.md).

**Andere Browser selbst prüfen** (Edge, Firefox, Safari auf dem Mac): Befehle in [test/e2e/README.md](../test/e2e/README.md).

## 6. Testdaten

- Spielernamen in den Tests sind erfunden. Echte Sicherungsdateien gehören nicht in das Projekt.
- Testvideos zeichnet der Computer immer gleich (feste Startwerte). Ändert sich ein Erzeuger, entstehen sie neu.
- Der Zugangsschutz läuft mit einem Test-Schlüssel und einem Speicher, der nur während des Tests besteht.
