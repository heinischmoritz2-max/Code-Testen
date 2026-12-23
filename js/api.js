// Offene Schnittstelle für andere Dart-Apps. Protokoll: siehe docs/API.md
//
// Transportwege:
//  • WebSocket  – die App verbindet sich als Client zu einer URL (z. B. der DartKamm-Bridge
//                 oder einem eigenen Server). Ereignisse raus, Befehle rein.
//  • Webhook    – jedes Ereignis wird per HTTP-POST (JSON als text/plain) verschickt.
//  • postMessage/BroadcastChannel – wenn DartKamm in eine andere Web-App eingebettet ist.

export const PROTOCOL_VERSION = 2;

/** Ereignistypen (Protokoll v2). */
export const EVENTS = [
  'hello', 'game_started', 'dart_detected', 'dart_confirmed', 'dart_corrected', 'dart_removed',
  'turn_completed', 'bust_detected', 'score_updated', 'leg_completed', 'set_completed', 'match_completed',
  'takeout_detected', 'camera_moved', 'connection_lost', 'connection_restored', 'online_status',
  'detection_paused', 'detection_resumed', 'score_resync',
];

function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export class ExternalApi {
  constructor({ onCommand, onStatus, getMatchId }) {
    this.getMatchId = getMatchId || (() => null);
    this.onCommand = onCommand;
    this.onStatus = onStatus || (() => {});
    this.cfg = { wsUrl: '', webhookUrl: '', token: '' };
    this.ws = null;
    this.seq = 0;
    this.outbox = []; // Ereignisse, die während einer Unterbrechung anfielen
    this.deviceId = '';
    try { this.channel = new BroadcastChannel('dartcam'); } catch { this.channel = null; }
    this.channel?.addEventListener('message', (e) => this.handleCommand(e.data, 'broadcast'));
    window.addEventListener('message', (e) => {
      if (e.source === window || !e.data || e.data.dartcam !== true) return;
      this.handleCommand(e.data, 'postMessage');
    });
  }

  configure(cfg, deviceId) {
    const changed = cfg.wsUrl !== this.cfg.wsUrl || cfg.token !== this.cfg.token;
    // Anderer Empfänger: Was für den bisherigen liegen blieb, geht ihn nichts an
    if (cfg.wsUrl !== this.cfg.wsUrl) { this.outbox = []; this.wasConnected = false; }
    this.cfg = { ...this.cfg, ...cfg };
    this.deviceId = deviceId;
    if (changed) this.connectWs();
  }

  connectWs() {
    clearTimeout(this.wsRetry);
    const old = this.ws;
    this.ws = null;
    // zuerst abmelden: Das Schließen meldet sonst noch „Fehler“, auch wenn die Schnittstelle längst aus ist
    if (old) { old.onopen = old.onmessage = old.onerror = old.onclose = null; old.close(); }
    const url = this.cfg.wsUrl?.trim();
    if (!url) { this.onStatus('aus'); return; }
    let ws;
    try {
      const u = new URL(url);
      if (this.cfg.token) u.searchParams.set('token', this.cfg.token);
      u.searchParams.set('role', 'scorer');
      ws = new WebSocket(u.toString());
    } catch (e) {
      this.onStatus(`ungültige URL (${e.message})`);
      return;
    }
    this.ws = ws;
    this.onStatus('verbinde …');
    ws.onopen = () => {
      const restored = this.wasConnected;
      this.wasConnected = true;
      this.onStatus('verbunden');
      this.send('hello', { app: 'DartKamm', protocol: PROTOCOL_VERSION });
      if (restored) this.send('connection_restored', { component: 'api' });
      // Nachsenden: Empfänger erkennen Duplikate an der eventId
      const pending = this.outbox.splice(0);
      for (const json of pending) ws.send(json);
      this.onCommand({ cmd: 'getState' }, 'websocket');
    };
    ws.onmessage = (e) => {
      try { this.handleCommand(JSON.parse(e.data), 'websocket'); } catch { /* ungültiges JSON ignorieren */ }
    };
    ws.onclose = () => {
      this.onStatus('getrennt – neuer Versuch in 5 s');
      this.wsRetry = setTimeout(() => this.connectWs(), 5000);
    };
    ws.onerror = () => this.onStatus('Fehler');
  }

  handleCommand(msg, via) {
    if (!msg || typeof msg !== 'object' || typeof msg.cmd !== 'string') return;
    this.onCommand(msg, via);
  }

  /**
   * Sendet ein Ereignis an alle aktiven Ausgänge.
   * eventId ist weltweit eindeutig: Empfänger verwerfen bereits gesehene IDs (Idempotenz),
   * seq ist pro Gerät fortlaufend (Reihenfolge, Lücken erkennen).
   */
  send(type, payload = {}) {
    const msg = {
      dartcam: true,
      v: PROTOCOL_VERSION,
      eventId: uuid(),
      seq: ++this.seq,
      attempt: 1,
      type,
      ts: new Date().toISOString(),
      device: this.deviceId,
      matchId: this.getMatchId(),
      payload,
    };
    return this.deliver(msg);
  }

  /** Dieselbe Nachricht (gleiche eventId) erneut senden – nur wenn der Empfänger nicht bestätigt hat. */
  resend(msg, attempt) {
    return this.deliver({ ...msg, attempt });
  }

  configured() { return !!(this.cfg.wsUrl || this.cfg.webhookUrl); }
  connected() { return this.ws?.readyState === WebSocket.OPEN; }

  deliver(msg) {
    const type = msg.type;
    const json = JSON.stringify(msg);
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(json);
    else if (this.cfg.wsUrl && type !== 'score_updated') {
      this.outbox.push(json);
      if (this.outbox.length > 500) this.outbox.shift();
    }
    if (this.cfg.webhookUrl) {
      // text/plain + no-cors vermeidet CORS-Preflight; der Empfänger parst den Body als JSON
      fetch(this.cfg.webhookUrl, {
        method: 'POST', mode: 'no-cors', keepalive: true, body: json,
        headers: { 'Content-Type': 'text/plain' },
      }).catch(() => {});
    }
    try { this.channel?.postMessage(msg); } catch { /* egal */ }
    if (window.parent !== window) window.parent.postMessage(msg, '*');
    if (window.opener) window.opener.postMessage(msg, '*');
    return msg;
  }
}
