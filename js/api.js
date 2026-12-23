// Offene Schnittstelle für andere Dart-Apps. Protokoll: siehe docs/API.md
//
// Transportwege:
//  • WebSocket  – die App verbindet sich als Client zu einer URL (z. B. der DartKamm-Bridge
//                 oder einem eigenen Server). Ereignisse raus, Befehle rein.
//  • Webhook    – jedes Ereignis wird per HTTP-POST (JSON als text/plain) verschickt.
//  • postMessage/BroadcastChannel – wenn DartKamm in eine andere Web-App eingebettet ist.

import { RetryPolicy } from './integration/retry.js';

export const PROTOCOL_VERSION = 2;
const CONNECT_TIMEOUT_MS = 10000; // so lange darf ein Verbindungsaufbau dauern
const PING_MS = 20000;            // Abstand der Lebenszeichen (nur wenn die Gegenstelle sie beantwortet)
const PONG_MS = 6000;

/** Ereignistypen (Protokoll v2). */
export const EVENTS = [
  'hello', 'game_started', 'dart_detected', 'dart_confirmed', 'dart_corrected', 'dart_removed',
  'turn_completed', 'turn_revoked', 'bust_detected', 'score_updated', 'leg_completed', 'set_completed', 'match_completed',
  'takeout_detected', 'camera_moved', 'connection_lost', 'connection_restored', 'online_status',
  'detection_paused', 'detection_resumed', 'score_resync', 'ping',
];

function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export class ExternalApi {
  constructor({ onCommand, onStatus, getMatchId, onConnection = () => {} }) {
    this.getMatchId = getMatchId || (() => null);
    this.onConnection = onConnection; // true/false, wenn die WebSocket-Verbindung steht bzw. abreißt
    this.onCommand = onCommand;
    this.onStatus = onStatus || (() => {});
    this.cfg = { wsUrl: '', webhookUrl: '', token: '', reconnect: true, dryRun: false };
    this.backoff = new RetryPolicy({ baseMs: 2000, maxMs: 30000, jitter: 0.2 }); // 2, 4, 8, 16, 30 s …
    this.attempts = 0;        // erfolglose Verbindungsversuche hintereinander
    this.pings = new Map();   // Lebenszeichen und Verbindungstest: id → { at, done }
    this.answersPing = false; // ältere Bridges kennen „ping“ nicht – dann keine Lebenszeichen
    this.pageLink = window.parent !== window || !!window.opener; // eingebettet: Verbindung über postMessage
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
    // Netz wieder da: nicht erst die Wartezeit abwarten
    window.addEventListener('online', () => { if (this.cfg.wsUrl && this.cfg.reconnect && !this.connected()) { this.attempts = 0; this.connectWs(); } });
  }

  configure(cfg, deviceId) {
    const next = { ...this.cfg, ...cfg };
    // auch neu verbinden, wenn „Übernehmen“ bei abgerissener Verbindung getippt wurde
    const changed = next.wsUrl !== this.cfg.wsUrl || next.token !== this.cfg.token || (!!next.wsUrl && !this.ws);
    // Anderer Empfänger: Was für den bisherigen liegen blieb, geht ihn nichts an
    if (cfg.wsUrl !== this.cfg.wsUrl) { this.outbox = []; this.wasConnected = false; }
    this.cfg = next;
    this.deviceId = deviceId;
    if (changed) { this.attempts = 0; this.connectWs(); }
  }

  connectWs() {
    clearTimeout(this.wsRetry);
    const old = this.ws;
    this.ws = null;
    // zuerst abmelden: Das Schließen meldet sonst noch „Fehler“, auch wenn die Schnittstelle längst aus ist
    if (old) { old.onopen = old.onmessage = old.onerror = old.onclose = null; old.close(); }
    clearTimeout(this.openTimer);
    this.stopPings();
    if (old?.wasOpen) this.onConnection(false);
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
    this.openTimer = setTimeout(() => { if (this.ws === ws && ws.readyState === 0) this.lost(ws, 'keine Antwort'); }, CONNECT_TIMEOUT_MS);
    ws.onopen = () => {
      clearTimeout(this.openTimer);
      ws.wasOpen = true;
      this.attempts = 0;
      const restored = this.wasConnected;
      this.wasConnected = true;
      this.onStatus('verbunden');
      this.send('hello', { app: 'DartKamm', protocol: PROTOCOL_VERSION });
      if (restored) this.send('connection_restored', { component: 'api' });
      // Nachsenden: Empfänger erkennen Duplikate an der eventId
      const pending = this.outbox.splice(0);
      for (const json of pending) ws.send(json);
      this.onCommand({ cmd: 'getState' }, 'websocket');
      this.onConnection(true);
      this.startPings(ws);
    };
    ws.onmessage = (e) => {
      try { this.handleCommand(JSON.parse(e.data), 'websocket'); } catch { /* ungültiges JSON ignorieren */ }
    };
    ws.onclose = () => this.lost(ws, 'getrennt');
    ws.onerror = () => this.onStatus('Fehler');
  }

  /** Verbindung ist weg (oder kam nicht zustande): mit wachsendem Abstand neu versuchen. */
  lost(ws, why) {
    if (this.ws !== ws) return;
    clearTimeout(this.openTimer);
    clearTimeout(this.wsRetry);
    this.stopPings();
    ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null;
    ws.close();
    this.ws = null;
    if (ws.wasOpen) this.onConnection(false);
    if (!this.cfg.reconnect) { this.onStatus(`${why} – „Übernehmen“ verbindet neu`); return; }
    const ms = this.backoff.delay(++this.attempts);
    this.onStatus(`${why} – neuer Versuch in ${Math.max(1, Math.round(ms / 1000))} s`);
    this.wsRetry = setTimeout(() => this.connectWs(), ms);
  }

  // ---------- Lebenszeichen und Verbindungstest ----------

  startPings(ws) {
    this.stopPings();
    this.ping().then((r) => { if (r && this.ws === ws) this.answersPing = true; });
    this.pingTimer = setInterval(() => { if (this.answersPing) this.probe(); }, PING_MS);
  }

  stopPings() {
    clearInterval(this.pingTimer);
    this.answersPing = false;
    for (const p of [...this.pings.values()]) p.done(null);
  }

  /** Lebt die Verbindung noch? WLAN weg heißt sonst minutenlang „verbunden“. Keine Antwort → neu verbinden. */
  async probe() {
    const ws = this.ws;
    if (!this.answersPing || !this.connected()) return;
    if (!(await this.ping()) && this.ws === ws) this.lost(ws, 'keine Antwort');
  }

  /** @returns {Promise<{ms: number, clients: number|null}|null>} Laufzeit und Zahl der empfangenden Programme, null = keine Antwort */
  ping(timeoutMs = PONG_MS) {
    if (this.ws?.readyState !== WebSocket.OPEN) return Promise.resolve(null);
    const id = uuid();
    return new Promise((resolve) => {
      const at = Date.now();
      const timer = setTimeout(() => done(null), timeoutMs);
      const done = (r) => { clearTimeout(timer); this.pings.delete(id); resolve(r); };
      this.pings.set(id, { at, done });
      this.ws.send(JSON.stringify({ dartcam: true, v: PROTOCOL_VERSION, type: 'ping', eventId: id, ts: new Date().toISOString(), payload: { id } }));
    });
  }

  handleCommand(msg, via) {
    if (!msg || typeof msg !== 'object' || typeof msg.cmd !== 'string') return;
    if (msg.cmd === 'pong') {
      const p = this.pings.get(msg.id);
      p?.done({ ms: Date.now() - p.at, clients: Number.isInteger(msg.clients) ? msg.clients : null });
      return;
    }
    if (via === 'broadcast' || via === 'postMessage') this.pageLink = true; // ein Programm auf derselben Seite hört zu
    this.onCommand(msg, via);
  }

  /**
   * Sendet ein Ereignis an alle aktiven Ausgänge.
   * eventId ist weltweit eindeutig: Empfänger verwerfen bereits gesehene IDs (Idempotenz),
   * seq ist pro Gerät fortlaufend (Reihenfolge, Lücken erkennen).
   */
  send(type, payload = {}, { matchId = this.getMatchId() } = {}) {
    const msg = {
      dartcam: true,
      v: PROTOCOL_VERSION,
      eventId: uuid(),
      seq: ++this.seq,
      attempt: 1,
      type,
      ts: new Date().toISOString(),
      device: this.deviceId,
      matchId,
      payload,
    };
    return this.deliver(msg);
  }

  /** Dieselbe Nachricht (gleiche eventId) erneut senden – nur wenn der Empfänger nicht bestätigt hat. */
  resend(msg, attempt) {
    return this.deliver({ ...msg, attempt });
  }

  configured() { return !!(this.cfg.wsUrl || this.cfg.webhookUrl || this.pageLink); }
  connected() { return this.cfg.wsUrl ? this.ws?.readyState === WebSocket.OPEN : this.pageLink; }
  /** Nur Webhook: Der Weg kann nichts zurückmelden. */
  oneWay() { return !this.cfg.wsUrl && !this.pageLink && !!this.cfg.webhookUrl; }
  /** Ergebnis des letzten Webhook-Aufrufs: angekommen (true) oder Netzfehler (false). */
  posted() { return this.lastPost || Promise.resolve(false); }

  deliver(msg) {
    const type = msg.type;
    if (this.cfg.dryRun && type !== 'hello') return msg; // Probelauf: verbinden ja, Punkte und Ereignisse nein
    const json = JSON.stringify(msg);
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(json);
    else if (this.cfg.wsUrl && type !== 'score_updated') {
      this.outbox.push(json);
      if (this.outbox.length > 500) this.outbox.shift();
    }
    if (this.cfg.webhookUrl) {
      // text/plain + no-cors vermeidet CORS-Preflight; der Empfänger parst den Body als JSON
      const post = fetch(this.cfg.webhookUrl, {
        method: 'POST', mode: 'no-cors', keepalive: true, body: json,
        headers: { 'Content-Type': 'text/plain' },
      }).then(() => true, () => false);
      if (type === 'turn_completed' || type === 'turn_revoked') this.lastPost = post;
    }
    try { this.channel?.postMessage(msg); } catch { /* egal */ }
    if (window.parent !== window) window.parent.postMessage(msg, '*');
    if (window.opener) window.opener.postMessage(msg, '*');
    return msg;
  }
}
