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
| `set_completed` | *(reserviert – Sets sind noch nicht umgesetzt)* | – |
| `match_completed` | Spiel gewonnen | `{ winner, players }` |
| `takeout_detected` | Darts wurden gezogen | `{}` |
| `camera_moved` | eine Kamera wurde bewegt → Kalibrierung prüfen | `{ camera, pixels }` |
| `connection_lost` / `connection_restored` | Kamera, Online-Gegner oder Schnittstelle getrennt/wieder da | `{ component: "camera"\|"online"\|"api", camera?, reason? }` |
| `online_status` | Online-Spiel verbunden/verlassen | `{ status, role, opponent }` |

**Dart-Objekt:**

```json
{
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
  offizielle Integration einer Dart-App.
* **DartCounter, Darts Scorer 180 und andere native Apps:** Keine offizielle Schnittstelle gefunden
  (Stand 28.11.2026). DartKamm überträgt dorthin nichts. Für Online-Spiele den eingebauten
  Online-Modus nutzen.
