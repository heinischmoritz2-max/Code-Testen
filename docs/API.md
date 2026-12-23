# DartKamm-Schnittstelle (Protokoll v2)

DartKamm meldet jeden erkannten Dart live an andere Programme und nimmt Befehle entgegen.
Damit lässt sich DartKamm z. B. an eigene Scoreboards, Stream-Overlays, Smart-Home-Lichter
oder eigene Online-Plattformen anbinden.

> **Keine Integration in DartCounter oder Darts Scorer 180:** Für beide Apps wurde keine
> offizielle Schnittstelle gefunden (Details, Quellen und Datum: [MACHBARKEIT.md](MACHBARKEIT.md)).
> Das Protokoll ist so gebaut, dass später ein eigener Adapter ergänzt werden kann, falls ein
> Anbieter eine Schnittstelle freigibt – der Spielkern bleibt davon unberührt.

## Transportwege

| Weg | Richtung | Einrichtung |
|---|---|---|
| **WebSocket** | Ereignisse raus, Befehle rein | In der App unter *Schnittstelle → WebSocket-URL* (z. B. die [Bridge](../bridge/server.js): `wss://<pc>:8787/ws`). DartKamm verbindet sich als `role=scorer`. |
| **Webhook** | nur raus | *Schnittstelle → Webhook-URL*. Jedes Ereignis wird als HTTP-POST geschickt (Body = JSON, Content-Type `text/plain`, damit kein CORS-Preflight nötig ist). |
| **postMessage / BroadcastChannel** | beides | Wenn DartKamm in einer anderen Web-App eingebettet (iframe) oder per `window.open` geöffnet ist. Kanalname `dartcam`. Befehle brauchen das Feld `"dartcam": true`. |
| **Bridge-REST/SSE** | beides | `GET /api/state`, `GET /api/throws`, `GET /api/events` (Server-Sent Events), `POST /api/command` |

> **Hinweis HTTPS:** Safari auf iPad/iPhone erlaubt aus einer `https://`-Seite nur `wss://`-Verbindungen.
> Die Bridge kann dafür mit Zertifikat gestartet werden (`TLS_CERT`/`TLS_KEY`, siehe README) oder
> per Tunnel (z. B. Cloudflare Tunnel) erreichbar gemacht werden. Webhooks müssen ebenfalls `https://` sein.

## Nachrichtenformat

```json
{
  "dartcam": true,
  "v": 2,
  "eventId": "6f1c2f0e-1b9a-4c51-9a7e-1d2d6b1c9a10",
  "seq": 42,
  "type": "dart_detected",
  "ts": "2026-11-28T19:35:40.123Z",
  "device": "k3j9x2ab",
  "matchId": "0b0c1f6e-…",
  "payload": { }
}
```

| Feld | Bedeutung |
|---|---|
| `eventId` | weltweit eindeutig (UUID). **Empfänger müssen bereits gesehene IDs verwerfen** – nach einem Verbindungsabbruch sendet DartKamm alle zwischengespeicherten Ereignisse erneut (bis zu 500). |
| `seq` | pro Gerät fortlaufend; Lücken zeigen verlorene Ereignisse, Sortierung bei verspäteter Zustellung |
| `attempt` | Zustellversuch (1 = erstes Senden). Hat der Empfänger eine Aufnahme nicht bestätigt, sendet DartKamm **dieselbe** Nachricht (gleiche `eventId`) mit `attempt` 2–4 erneut. Empfänger: nicht doppelt verbuchen, aber erneut bestätigen. |
| `ts` | Zeitstempel des sendenden Geräts (ISO 8601) |
| `matchId` | eindeutige ID des laufenden Spiels (bei Online-Spielen auf beiden Geräten gleich) |

### Ereignistypen

| `type` | Wann | `payload` |
|---|---|---|
| `hello` | Verbindung aufgebaut | `{ app, protocol }` |
| `game_started` | neues Spiel oder nach Neuladen fortgesetztes Spiel | `{ config, participants?, resumed? }` (`participants`: `{name, profileId?, bot?}` je Platz; `resumed: true` = gespeichertes Spiel wird fortgesetzt, `config.id` bleibt gleich) |
| `bull_throw` | Wurf beim Ausbullen | `{ player, distanceMm, source }` (`distanceMm` = `null` bei daneben) |
| `bull_decided` | Ausbullen entschieden | `{ winner, manual }` |
| `dart_detected` | ein Dart wurde erkannt oder eingetragen (vorläufig). Bei **nicht sicher erkannten** Darts ist `segment` = `null`, `uncertain` = `true` und `candidates` nennt mögliche Felder | Dart-Objekt (s. u.) |
| `dart_confirmed` | Wert steht fest – **erst nach Ablauf der Korrekturzeit** (Standard 5 s, abschaltbar; jede Korrektur startet sie neu). Für nicht erkannte Darts kommt es erst, nachdem der Spieler den Wert eingetragen hat | Dart-Objekt |
| `dart_corrected` | Spieler hat einen Dart korrigiert oder einen nicht erkannten Dart eingetragen (`previous` = `null`) | Dart-Objekt + `previous` |
| `dart_removed` | Dart zurückgenommen | Dart-Objekt |
| `turn_completed` | Aufnahme **gewertet**: nach der Korrekturzeit bzw. sofort bei „Weiter“/„Jetzt werten“. **Nie**, solange ein Dart nicht erkannt ist. `corrected: true`, wenn eine bereits gewertete Aufnahme nachträglich geändert wurde | `{ player, score, bust, checkout, darts:["T20","T20","S1"], remaining, leg, corrected }` |
| `bust_detected` | überworfen (zusammen mit der Wertung) | `{ player, score }` |
| `score_updated` | nach jeder Änderung: kompletter Spielstand | siehe unten |
| `leg_completed` | Leg gewonnen | `{ winner, legNo, legs }` |
| `set_completed` | Satz gewonnen (nur X01 mit Sätzen; kommt direkt nach `leg_completed`) | `{ winner, setNo, sets }` |
| `match_completed` | Spiel gewonnen | `{ winner, players }` |
| `takeout_detected` | Darts wurden gezogen | `{}` |
| `camera_moved` | eine Kamera wurde bewegt → Kalibrierung prüfen | `{ camera, pixels }` |
| `connection_lost` / `connection_restored` | Kamera, Online-Gegner oder Schnittstelle getrennt/wieder da | `{ component: "camera"\|"online"\|"api", camera?, reason? }` |
| `online_status` | Online-Spiel verbunden/verlassen | `{ status, role, opponent }` |
| `detection_paused` / `detection_resumed` | DartKamm war nicht sichtbar (iPad: App-Wechsel) – Safari hält die Kamera dann an; in dieser Zeit wurde **nichts erkannt** | `{ reason: "background", camera }` / `{ pausedMs }` |
| `score_resync` | nach einer gemeldeten Abweichung: kompletter DartKamm-Stand zum Abgleich | `{ reason, state: { matchId, players:[{name, score}] } }` |

**Dart-Objekt:**

```json
{
  "dartId": "0b0c1f6e-…:7:1",
  "dartNumber": 2,
  "player": { "id": 0, "name": "Anna" },
  "segment": { "name": "T20", "number": 20, "multiplier": 3, "score": 60 },
  "coordinates": { "x": 0.2, "y": -102.9 },
  "confidence": 0.92,
  "errMm": 0.9,
  "uncertain": false,
  "reasons": [],
  "source": "camera",
  "method": "average",
  "cams": 2,
  "correctionStatus": "none"
}
```

* `dartId`: feste Kennung dieses Darts – gleich in `dart_detected`, `dart_confirmed`, `dart_corrected` und
  `dart_removed`. Korrekturen immer darüber zuordnen: `dartNumber` und `player` wiederholen sich in jeder Aufnahme.
* `coordinates`: Millimeter auf der Scheibe (Mittelpunkt 0/0, x nach rechts, y nach unten, 20 oben).
* `confidence`: 0–1, Formqualität der Erkennung. `errMm`: geschätzte Messunsicherheit der Spitze.
* `uncertain`/`reasons`/`candidates`: Ist sich DartKamm nicht sicher (z. B. `"nahe am Draht"`, `"Kameras uneinig"`,
  `"abgeprallt?"`, `"Kamera verschoben"`), wird **kein Wert** gemeldet (`segment: null`) – DartKamm rät nie.
  `candidates` sind nur Vorschläge für die Anzeige, keine Wertung.
* **Endgültig sind nur `dart_confirmed` und `turn_completed`.** `dart_detected` ist vorläufig (Korrekturzeit).
* `method`: `single` (1 Kamera), `average` (Mehrheit der Kameras einig, gemittelt), `intersection` (Schnitt der Dart-Achsen), `best` (Kameras uneinig → immer `uncertain`). `cams` = Anzahl der Kameras, die in den Wert eingeflossen sind (überstimmte zählen nicht).
* `correctionStatus`: `none`, `confirmed`, `corrected`.
* **Cricket** (`config.mode = "cricket"`): In `turn_completed` ist `score` die Zahl der Marks der
  Aufnahme, `remaining` die Punkte des Spielers. In `score_updated` haben Spieler zusätzlich `marks`
  (je Feld 0–3), `open` (offene Felder) und `mpr`.
* **Around the Clock** (`config.mode = "atc"`): In `turn_completed` ist `score` die Zahl der Felder,
  um die der Spieler weitergekommen ist, `remaining` die Zahl der noch offenen Felder. In
  `score_updated` haben Spieler zusätzlich `display` (aktuelles Ziel, z. B. `"7"`, `"D12"`, `"Bull"`)
  und `hitRate` (Trefferquote in %).
* **Shanghai, Halve-It, Bob's 27, Highscore** (`config.mode = "shanghai" | "halveit" | "bobs27" | "highscore"`):
  In `turn_completed` ist `score` die Punkte, die die Darts der Aufnahme gebracht haben, `remaining` der
  Punktestand des Spielers – beides vor der Rundenregel (Halbieren bzw. Abzug wird mit „Weiter“ angewendet und
  erscheint im nächsten `score_updated`; bei Bob's 27 sind negative Stände möglich). Kein `leg_completed`
  (diese Spiele haben keine Legs); am Ende genau ein `match_completed` – auch wenn das Spiel mit „Weiter“ nach der
  letzten Runde endet (bei Shanghai mit dem Shanghai-Dart).
* **121 Checkout** (`config.mode = "c121"`): wie X01 – `score` = Punkte der Aufnahme, `remaining` = Rest
  bis zum aktuellen Ziel, `checkout: true` bei geschafftem Versuch. Ein Checkout beendet nur den Versuch:
  kein `leg_completed`, `match_completed` erst nach dem letzten Versuch.
* **Checkout-Trainer** (`config.mode = "cotrain"`): wie 121 Checkout, aber jedes Ziel ist ein zufälliges Finish
  (`config.ctRange` = `all`/`low`/`mid`/`high`, `ctRounds` Finishes, `ctVisits` Aufnahmen je Finish). Die Folge
  ergibt sich aus der Spiel-ID und ist für alle Spieler gleich.
* Bei Online-Spielen kommen auch die Darts des Gegners (mit dessen `player`).

### `score_updated`

```json
{
  "mode": "local",
  "matchId": "0b0c1f6e-…",
  "config": { "startScore": 501, "outMode": "double", "inMode": "single", "legsToWin": 1, "players": ["Anna","Ben"] },
  "legNo": 1, "current": 0, "finished": false, "legOver": false, "winner": null,
  "players": [ { "name": "Anna", "score": 321, "legs": 0, "average": 60.0, "darts": 9, "best": 180 } ],
  "turn": { "player": 0, "darts": [ /* Dart-Objekte */ ], "bust": false, "checkout": false, "complete": false, "score": 60 },
  "checkout": ["T20","T11","D12"]
}
```

`mode` ist `local`, `online` oder `detect` (*Nur Erkennung*: DartKamm führt kein eigenes Spiel,
sondern leitet nur Würfe weiter).

## Befehle (an DartKamm)

Per WebSocket als JSON-Nachricht, per Bridge als `POST /api/command`:

```json
{ "cmd": "dart", "segment": "T20" }
{ "cmd": "dart", "number": 20, "multiplier": 3 }
{ "cmd": "next" }
{ "cmd": "undo" }
{ "cmd": "commit" }                      // Korrekturzeit überspringen („Jetzt werten“)
{ "cmd": "correct", "index": 1, "segment": "D16" }
{ "cmd": "newGame", "config": { "startScore": 301, "outMode": "double", "players": ["Anna","Ben"] }, "starter": "bull" }
{ "cmd": "setMode", "mode": "detect" }
{ "cmd": "resetReference" }
{ "cmd": "getState" }
```

* Unmögliche Darts (`"T25"`, Zahl 99 …) werden verworfen und im Protokoll vermerkt; `0` ist „daneben“.
* `commit` ohne Dart tut nichts (es entsteht keine leere Aufnahme).
* `newGame` beendet den Modus `detect` und ersetzt unbrauchbare Angaben durch die Standardwerte.

### Bestätigung, Spiel-Verknüpfung und Abgleich (Ziel „DartKamm-Schnittstelle“)

Wählt man unter *Schnittstelle → Ziel für die Punkte* „DartKamm-Schnittstelle“, gilt eine Aufnahme erst
als übertragen, wenn das empfangende Programm sie bestätigt. Ohne Bestätigung: bis zu 3 Wiederholungen
(gleiche `eventId`, `attempt` 2–4), danach „Punkteübertragung fehlgeschlagen“.

```json
{ "cmd": "linkMatch", "matchId": "…" }                       // mit dem laufenden Spiel verbinden (matchId aus game_started/score_updated)
{ "cmd": "ack", "eventId": "…", "matchId": "…", "status": "accepted" }   // angenommen → „Punkteübertragung erfolgreich“
{ "cmd": "ack", "eventId": "…", "status": "entered" }        // eingetragen, Ziel-App kann die Annahme nicht bestätigen
{ "cmd": "ack", "eventId": "…", "status": "rejected", "reason": "…" }
{ "cmd": "state", "matchId": "…", "players": [{ "name": "Anna", "score": 321 }, { "name": "Ben", "score": 501 }] }
```

* `ack` mit einer anderen `matchId` als der des laufenden Spiels wird als **abgelehnt** gewertet (Schutz vor
  Punkten im falschen Spiel). Doppelte Bestätigungen ändern nichts.
* `state`: Weicht der Stand des Empfängers ab (Punkte, Spielerzahl, Namen; die Reihenfolge darf anders
  sein, wenn Namen angegeben sind), **hält DartKamm die Übertragung an** und zeigt den Konflikt. Der
  Spieler entscheidet: „DartKamm-Stand erneut senden“ (`score_resync`) oder „Geprüft – DartKamm stimmt“.
  `score_resync` enthält alle gewerteten Aufnahmen, auch die zurückgehaltenen (sie kommen dann nicht noch
  einmal einzeln); bei „Geprüft“ werden die zurückgehaltenen nachgesendet. Alles steht im Protokoll.
* Verglichen wird mit dem Stand der gewerteten Aufnahmen; ein Empfänger, der die laufende Aufnahme Dart für
  Dart mitzählt, stimmt ebenfalls. Solange eine Aufnahme noch nicht bestätigt ist, wird nicht verglichen.

## Beispiele

**Live mitlesen (Kommandozeile):**

```bash
curl -N http://localhost:8787/api/events
```

**Dart per Befehl eintragen:**

```bash
curl -X POST http://localhost:8787/api/command -d '{"cmd":"dart","segment":"T19"}'
```

**Eigener Client in JavaScript:**

```js
const ws = new WebSocket('ws://localhost:8787/ws?role=client');
ws.onmessage = (e) => {
  const msg = JSON.parse(e.data);
  if (msg.type === 'turn_completed') console.log(`${msg.payload.player?.name}: ${msg.payload.score}`);
};
ws.onopen = () => ws.send(JSON.stringify({ cmd: 'getState' }));
```

**Python:**

```python
import json, websocket  # pip install websocket-client
ws = websocket.create_connection("ws://localhost:8787/ws?role=client")
while True:
    msg = json.loads(ws.recv())
    if msg["type"] == "dart_confirmed":
        print(msg["payload"]["segment"]["name"])
```

## Andere Dart-Apps anbinden

* **Eigene Apps / Overlays / Skripte:** WebSocket, SSE oder Webhook wie oben. Empfänger sollten
  `eventId` deduplizieren und nur `dart_confirmed`, `dart_corrected` und `turn_completed` als
  endgültig behandeln.
* **Web-Seiten mit Score-Eingabefeld:** Das [Userscript](../bridge/userscript.user.js)
  (Tampermonkey/Violentmonkey) trägt bestätigte Aufnahmen in ein Eingabefeld ein. **Nur für eigene
  Seiten oder Seiten, deren Nutzungsbedingungen automatisierte Eingaben erlauben** – es ist keine
  offizielle Integration einer Dart-App. Standardmäßig läuft es nur auf `localhost`; auf DartCounter- und
  Darts-Scorer-Seiten ist es gesperrt. Es meldet `ack` mit `status: "entered"` (eingetragen, aber nicht von
  der Seite bestätigt) und trägt Wiederholungen nicht doppelt ein – auch nicht, wenn die Seite nach dem Absenden neu
  lädt. Fehlt das Eingabefeld, meldet es `rejected` und merkt sich die Aufnahme nicht als eingetragen: Trifft sie noch einmal
  ein (z. B. nach einem Verbindungsabbruch), holt es das nach – sonst bitte von Hand eintragen.
  Korrekturen schon gewerteter Aufnahmen trägt es nicht ein, sondern meldet sie zum Ändern von Hand (`rejected`).
* **DartCounter, Darts Scorer 180 und andere native Apps:** Keine offizielle Schnittstelle gefunden
  (Stand 29.11.2026, Details: [INTEGRATION.md](INTEGRATION.md)). DartKamm überträgt dorthin nichts; die
  Adapter melden „keine offizielle Schnittstelle“. Für Spiele gegen Nutzer anderer Apps: Zuschauer-Link
  (Live-Video + Spielstand im Browser), Punkte dort selbst eintragen.
