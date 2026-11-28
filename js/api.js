// Offene Schnittstelle für andere Dart-Apps. Protokoll: siehe docs/API.md
//
// Transportwege:
//  • WebSocket  – die App verbindet sich als Client zu einer URL (z. B. der DartCam-Bridge
//                 oder einem eigenen Server). Ereignisse raus, Befehle rein.
//  • Webhook    – jedes Ereignis wird per HTTP-POST (JSON als text/plain) verschickt.
//  • postMessage/BroadcastChannel – wenn DartCam in eine andere Web-App eingebettet ist.

export const PROTOCOL_VERSION = 1;

export class ExternalApi {
  constructor({ onCommand, onStatus }) {
    this.onCommand = onCommand;
    this.onStatus = onStatus || (() => {});
    this.cfg = { wsUrl: '', webhookUrl: '', token: '' };
    this.ws = null;
    this.seq = 0;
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
    this.cfg = { ...this.cfg, ...cfg };
    this.deviceId = deviceId;
    if (changed) this.connectWs();
  }

  connectWs() {
    clearTimeout(this.wsRetry);
    if (this.ws) { this.ws.onclose = null; this.ws.close(); this.ws = null; }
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
      this.onStatus('verbunden');
      this.send('hello', { app: 'DartCam', protocol: PROTOCOL_VERSION });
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

  /** Sendet ein Ereignis an alle aktiven Ausgänge. */
  send(type, payload = {}) {
    const msg = {
      dartcam: true,
      v: PROTOCOL_VERSION,
      seq: ++this.seq,
      type,
      ts: new Date().toISOString(),
      device: this.deviceId,
      payload,
    };
    const json = JSON.stringify(msg);
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(json);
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
