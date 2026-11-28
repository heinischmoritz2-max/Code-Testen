# DartCam-Schnittstelle (Protokoll v1)

DartCam meldet jeden erkannten Dart live an andere Programme und nimmt Befehle entgegen.
Damit lässt sich DartCam z. B. an eigene Scoreboards, Stream-Overlays, Smart-Home-Lichter
oder an Web-Dart-Apps anbinden.

## Transportwege

| Weg | Richtung | Einrichtung |
|---|---|---|
| **WebSocket** | Ereignisse raus, Befehle rein | In der App unter *Schnittstelle → WebSocket-URL* (z. B. die [Bridge](../bridge/server.js): `wss://<pc>:8787/ws`). DartCam verbindet sich als `role=scorer`. |
| **Webhook** | nur raus | *Schnittstelle → Webhook-URL*. Jedes Ereignis wird als HTTP-POST geschickt (Body = JSON, Content-Type `text/plain`, damit kein CORS-Preflight nötig ist). |
| **postMessage / BroadcastChannel** | beides | Wenn DartCam in einer anderen Web-App eingebettet (iframe) oder per `window.open` geöffnet ist. Kanalname `dartcam`. Befehle brauchen das Feld `"dartcam": true`. |
| **Bridge-REST/SSE** | beides | `GET /api/state`, `GET /api/throws`, `GET /api/events` (Server-Sent Events), `POST /api/command` |

> **Hinweis HTTPS:** Safari auf iPad/iPhone erlaubt aus einer `https://`-Seite nur `wss://`-Verbindungen.
> Die Bridge kann dafür mit Zertifikat gestartet werden (`TLS_CERT`/`TLS_KEY`, siehe README) oder
> per Tunnel (z. B. Cloudflare Tunnel) erreichbar gemacht werden. Webhooks müssen ebenfalls `https://` sein.

## Nachrichtenformat (Ereignisse)

```json
{
  "dartcam": true,
  "v": 1,
  "seq": 42,
  "type": "dart",
  "ts": "2026-11-28T19:35:40.123Z",
  "device": "k3j9x2ab",
  "payload": { }
}
```

### Ereignistypen

| `type` | Wann | `payload` |
|---|---|---|
| `hello` | Verbindung aufgebaut | `{ app, protocol }` |
| `dart` | ein eigener Dart wurde erkannt oder eingetragen | `{ segment:{name,number,multiplier,score}, point:{x,y}\|null, source:"camera"\|"manual"\|"api", cams:[…], method, player, playerName, dartIndex, remaining }` |
| `opponentDart` | Dart des Online-Gegners (nur beim Gastgeber) | `{ segment, playerName }` |
| `turn` | Aufnahme abgeschlossen | `{ score, bust, darts:["T20","T20","S1"], player, playerName, checkout, remaining, corrected }` |
| `takeout` | Darts wurden aus der Scheibe gezogen | `{}` |
| `correction` | ein Dart wurde korrigiert | `{ index, segment }` |
| `undo` | letzter Dart zurückgenommen (Modus *Nur Erkennung*) | `{ darts }` |
| `leg` | Leg gewonnen | `{ winner, playerName, legNo }` |
| `match` | Spiel gewonnen | `{ winner, playerName }` |
| `game` | neues Spiel gestartet | `{ config }` |
| `online` | Online-Status geändert | `{ status:"connected"\|"left", role, opponent }` |
| `state` | nach jeder Änderung: kompletter Spielstand | siehe unten |

`point` sind Brettkoordinaten in Millimetern (Mittelpunkt = 0/0, x nach rechts, y nach unten, 20 oben).
`segment.name` ist `S1`–`S20`, `D1`–`D20`, `T1`–`T20`, `25`, `Bull` oder `Miss`.

### `state`

```json
{
  "mode": "local",
  "config": { "startScore": 501, "outMode": "double", "inMode": "single", "legsToWin": 1, "players": ["Anna","Ben"] },
  "legNo": 1, "current": 0, "finished": false, "legOver": false, "winner": null,
  "players": [ { "name": "Anna", "score": 321, "legs": 0, "average": 60.0, "darts": 9, "best": 180 } ],
  "turn": { "player": 0, "darts": [ { "name": "T20", "score": 60, "number": 20, "multiplier": 3 } ], "bust": false, "checkout": false, "complete": false, "score": 60 },
  "checkout": ["T20","T11","D12"]
}
```

`mode` ist `local`, `online` oder `detect` (*Nur Erkennung*: DartCam führt kein eigenes Spiel,
sondern leitet nur Würfe weiter – ideal, wenn eine andere App das Spiel verwaltet).

## Befehle (an DartCam)

Per WebSocket als JSON-Nachricht, per Bridge als `POST /api/command`:

```json
{ "cmd": "dart", "segment": "T20" }
{ "cmd": "dart", "number": 20, "multiplier": 3 }
{ "cmd": "next" }
{ "cmd": "undo" }
{ "cmd": "correct", "index": 1, "segment": "D16" }
{ "cmd": "newGame", "config": { "startScore": 301, "outMode": "double", "players": ["Anna","Ben"] } }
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
  if (msg.type === 'turn') console.log(`${msg.payload.playerName}: ${msg.payload.score}`);
};
ws.onopen = () => ws.send(JSON.stringify({ cmd: 'getState' }));
```

**Python:**

```python
import json, websocket  # pip install websocket-client
ws = websocket.create_connection("ws://localhost:8787/ws?role=client")
while True:
    msg = json.loads(ws.recv())
    if msg["type"] == "dart":
        print(msg["payload"]["segment"]["name"])
```

## Andere Dart-Apps anbinden

* **Web-Dart-Apps (im Browser am PC/Mac):** Das [Userscript](../bridge/userscript.user.js)
  (für Tampermonkey/Violentmonkey) empfängt die Ereignisse von der Bridge und tippt nach jeder
  Aufnahme die Punktzahl in das Score-Eingabefeld der Seite und bestätigt mit Enter.
  So lassen sich Online-Spiele auf Web-Plattformen mit Kamera-Erkennung spielen.
  `INPUT_SELECTOR` und `@match` müssen an die jeweilige Seite angepasst werden.
* **Eigene Apps / Overlays:** WebSocket, SSE oder Webhook wie oben.
* **Native Apps aus dem App Store** (z. B. reine iOS-Dart-Zähler) bieten in der Regel keine offene
  Schnittstelle; dort kann DartCam die Punkte nicht automatisch eintragen. Für Online-Spiele kann
  stattdessen der eingebaute Online-Modus von DartCam genutzt werden.
