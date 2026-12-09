// Peer-to-Peer-Verbindungen über WebRTC (PeerJS):
//  • DeviceHub/CameraLink: koppelt iPhone (Zusatzkamera) mit dem iPad (Hauptgerät)
//  • OnlineMatch: Spiel gegen Freunde (Code) oder Fremde (Schnellspiel-Lobby), inkl. Live-Video

/* global Peer */

const PREFIX = 'dartcam-v1-';
const LOBBY_SLOTS = 10;
// Zusatzkameras senden alle 3 s ihren Status. Bleibt er so lange aus, ist die Kamera weg
// (Akku leer, WLAN weg, App geschlossen) – WebRTC selbst merkt das oft erst nach Minuten.
export const CAMERA_TIMEOUT_MS = 15000;

export function randomCode(len = 6) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const buf = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(buf, (b) => chars[b % chars.length]).join('');
}

export function peerOptions(settings = {}) {
  const o = { debug: 1 };
  if (settings.peerHost) {
    o.host = settings.peerHost;
    o.port = Number(settings.peerPort) || 443;
    o.path = settings.peerPath || '/';
    o.secure = settings.peerSecure ?? (globalThis.location?.protocol === 'https:');
  }
  // eigener STUN/TURN-Server (sonst die Standard-Server von PeerJS)
  const ice = parseIceServers(settings.iceServers);
  if (ice) o.config = { iceServers: ice };
  return o;
}

/** TURN/STUN-Angabe prüfen: JSON-Liste mit {urls, username?, credential?}. Ungültig → null. */
export function parseIceServers(text) {
  if (!text) return null;
  try {
    const list = typeof text === 'string' ? JSON.parse(text) : text;
    if (!Array.isArray(list) || !list.length) return null;
    const ok = list.every((s) => s && (typeof s.urls === 'string' || (Array.isArray(s.urls) && s.urls.every((u) => typeof u === 'string')))
      && [].concat(s.urls).every((u) => /^(stun|turns?):/.test(u)));
    return ok ? list : null;
  } catch { return null; }
}

function makePeer(id, settings) {
  if (typeof Peer === 'undefined') throw new Error('PeerJS konnte nicht geladen werden');
  return id ? new Peer(id, peerOptions(settings)) : new Peer(peerOptions(settings));
}

function onceOpen(peer, timeout = 10000) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(Object.assign(new Error('Zeitüberschreitung beim Verbinden'), { type: 'timeout' })), timeout);
    peer.once('open', (id) => { clearTimeout(t); resolve(id); });
    peer.once('error', (err) => { clearTimeout(t); reject(err); });
  });
}

class Emitter {
  constructor() { this.handlers = {}; }
  on(ev, fn) { (this.handlers[ev] ||= []).push(fn); return this; }
  emit(ev, ...args) { (this.handlers[ev] || []).forEach((fn) => { try { fn(...args); } catch (e) { console.error(e); } }); }
}

// ---------------------------------------------------------------------------
// Geräte-Kopplung
// ---------------------------------------------------------------------------

/** Läuft auf dem Hauptgerät. Events: open(code), camera(camId, info), cameraLeft(camId), message(camId, msg),
 *  stream(camId, MediaStream) – Live-Bild einer Zusatzkamera (nur zur Anzeige; erkannt wird auf dem iPhone). */
export class DeviceHub extends Emitter {
  constructor(settings) {
    super();
    this.settings = settings;
    this.conns = new Map();
    this.code = null;
  }

  async open(preferredCode) {
    let code = preferredCode || randomCode();
    for (let attempt = 0; attempt < 4; attempt++) {
      const peer = makePeer(PREFIX + 'dev-' + code, this.settings);
      try {
        await onceOpen(peer);
        this.peer = peer;
        this.code = code;
        break;
      } catch (err) {
        peer.destroy();
        if (err.type !== 'unavailable-id') throw err;
        code = randomCode();
      }
    }
    if (!this.peer) throw new Error('Kein freier Kopplungscode gefunden');
    this.peer.on('connection', (conn) => this.accept(conn));
    this.peer.on('call', (call) => {
      const camId = call.metadata?.camId;
      call.answer(); // nur empfangen
      call.on('stream', (s) => this.emit('stream', camId, s));
      call.on('close', () => this.emit('stream', camId, null));
    });
    this.peer.on('disconnected', () => setTimeout(() => !this.peer.destroyed && this.peer.reconnect(), 2000));
    clearInterval(this.watchdog);
    this.watchdog = setInterval(() => this.dropSilent(), 3000);
    this.emit('open', this.code);
    return this.code;
  }

  /** Kameras, von denen zu lange nichts kam, abmelden (sie verbinden sich selbst neu, sobald sie wieder da sind). */
  dropSilent(now = Date.now()) {
    for (const [camId, conn] of this.conns) {
      if (now - (conn.lastSeen || 0) <= CAMERA_TIMEOUT_MS) continue;
      this.conns.delete(camId);
      try { conn.close(); } catch { /* egal */ }
      this.emit('cameraLeft', camId);
    }
  }

  accept(conn) {
    conn.lastSeen = Date.now();
    conn.on('data', (msg) => {
      conn.lastSeen = Date.now();
      if (msg?.t === 'hello') {
        conn.camId = msg.camId;
        this.conns.set(msg.camId, conn);
        // alles weitergeben, was die Kamera über sich meldet (Kalibrierung für die Ringe im Live-Bild,
        // „verschoben“, Bildgröße für den Aufstellungs-Check)
        this.emit('camera', msg.camId, { name: msg.name, calibrated: msg.calibrated, calib: msg.calib || null, lens: msg.lens || null, moved: !!msg.moved, size: msg.size || null, calibAt: msg.calibAt || null, calibSize: msg.calibSize || null });
        return;
      }
      if (conn.camId) this.emit('message', conn.camId, msg);
    });
    conn.on('close', () => {
      if (conn.camId && this.conns.get(conn.camId) === conn) {
        this.conns.delete(conn.camId);
        this.emit('cameraLeft', conn.camId);
      }
    });
  }

  broadcast(msg) { for (const c of this.conns.values()) if (c.open) c.send(msg); }
  send(camId, msg) { const c = this.conns.get(camId); if (c?.open) c.send(msg); }
  get count() { return this.conns.size; }
}

/** Läuft auf der Zusatzkamera (z. B. iPhone). Events: status(text, ok), message(msg) */
export class CameraLink extends Emitter {
  constructor(settings, info) {
    super();
    this.settings = settings;
    this.info = info; // {camId, name, calibrated}
    this.conn = null;
    this.stopped = false;
  }

  async connect(code) {
    this.code = code.toUpperCase();
    if (!this.peer || this.peer.destroyed) {
      this.peer = makePeer(null, this.settings);
      this.peer.on('error', (err) => {
        this.emit('status', err.type === 'peer-unavailable' ? 'Hauptgerät nicht gefunden – Code prüfen' : `Fehler: ${err.type || err.message}`, false);
        this.retry();
      });
      this.peer.on('disconnected', () => !this.stopped && setTimeout(() => { if (!this.peer.destroyed) this.peer.reconnect(); }, 2000));
      await onceOpen(this.peer);
    }
    this.emit('status', 'Verbinde …', false);
    const conn = this.peer.connect(PREFIX + 'dev-' + this.code, { reliable: true });
    conn.on('open', () => {
      this.conn = conn;
      conn.send({ t: 'hello', ...this.info });
      this.emit('status', 'Verbunden mit Hauptgerät', true);
      this.sendPreview();
    });
    conn.on('data', (msg) => this.emit('message', msg));
    conn.on('close', () => {
      if (this.conn === conn) this.conn = null;
      this.emit('status', 'Verbindung getrennt – versuche erneut …', false);
      this.retry();
    });
  }

  retry() {
    if (this.stopped || this.retryTimer) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (!this.conn && !this.stopped) this.connect(this.code).catch(() => this.retry());
    }, 3000);
  }

  send(msg) { if (this.conn?.open) this.conn.send(msg); }
  updateInfo(info) { Object.assign(this.info, info); this.send({ t: 'hello', ...this.info }); }

  /** Live-Bild der Kamera ans Hauptgerät senden (Anzeige). Wird nach jeder (Wieder-)Verbindung erneuert. */
  setPreviewStream(stream) {
    this.previewStream = stream;
    this.sendPreview();
  }

  sendPreview() {
    if (!this.previewStream || !this.conn?.open) return;
    try { this.previewCall?.close(); } catch { /* egal */ }
    try {
      this.previewCall = this.peer.call(PREFIX + 'dev-' + this.code, this.previewStream, { metadata: { camId: this.info.camId } });
      limitVideo(this.previewCall, true); // 4K-Kamera: fürs Live-Bild verkleinert senden, Erkennung bleibt in voller Auflösung
    } catch (e) { console.warn('Live-Bild konnte nicht gesendet werden', e); }
  }

  close() { this.stopped = true; try { this.previewCall?.close(); } catch { /* egal */ } this.peer?.destroy(); }
}

// ---------------------------------------------------------------------------
// Online-Match
// ---------------------------------------------------------------------------

/**
 * Events: status(text), connected({role, remoteName}), message(msg), closed(reason), remoteStream(stream)
 * role 'host' = verwaltet den Spielstand, 'guest' = sendet Aktionen an den Host.
 */
const HEARTBEAT_TIMEOUT_MS = 15000;

export class OnlineMatch extends Emitter {
  constructor(settings, { name }) {
    super();
    this.settings = settings;
    this.name = name;
    this.role = null;
    this.conn = null;
    this.streams = [];        // eigene Perspektiven: [{id, label, stream, primary}]
    this.calls = new Map();   // Perspektive → laufender Video-Anruf zum Gegner
  }

  /** Privates Spiel: eigenen Code erzeugen und auf Gegner warten */
  async host(code = randomCode(5)) {
    for (let i = 0; i < 4; i++) {
      const peer = makePeer(PREFIX + 'match-' + code, this.settings);
      try {
        await onceOpen(peer);
        this.setupPeer(peer, 'host');
        this.code = code;
        this.emit('status', `Warte auf Gegner … Code: ${code}`);
        return code;
      } catch (err) {
        peer.destroy();
        if (err.type !== 'unavailable-id') throw err;
        code = randomCode(5);
      }
    }
    throw new Error('Konnte kein Spiel eröffnen');
  }

  /** Privates Spiel beitreten */
  async join(code) {
    const peer = makePeer(null, this.settings);
    await onceOpen(peer);
    this.setupPeer(peer, 'guest');
    this.emit('status', 'Verbinde mit Gegner …');
    return this.dial(PREFIX + 'match-' + code.toUpperCase());
  }

  /** Schnellspiel gegen Fremde: freien Lobby-Platz belegen oder wartendem Spieler beitreten */
  async quickMatch(mode = '501') {
    this.cancelled = false;
    for (let slot = 1; slot <= LOBBY_SLOTS && !this.cancelled; slot++) {
      const id = `${PREFIX}lobby-${mode}-${slot}`;
      this.emit('status', `Suche Gegner … (Platz ${slot})`);
      const peer = makePeer(id, this.settings);
      try {
        await onceOpen(peer);
        // Platz war frei → wir warten hier auf jemanden
        this.setupPeer(peer, 'host');
        this.emit('status', 'Warte auf einen Gegner in der Lobby …');
        return 'waiting';
      } catch (err) {
        peer.destroy();
        if (err.type !== 'unavailable-id') throw err;
      }
      // Platz ist belegt → dort wartet (vielleicht) jemand
      const guest = makePeer(null, this.settings);
      try {
        await onceOpen(guest);
        this.setupPeer(guest, 'guest');
        const ok = await this.dial(id, 7000);
        if (ok) return 'joined';
      } catch { /* nächster Platz */ }
      guest.destroy();
      this.peer = null;
    }
    throw new Error(this.cancelled ? 'Abgebrochen' : 'Gerade kein Platz frei – bitte gleich nochmal versuchen');
  }

  setupPeer(peer, role) {
    this.peer = peer;
    this.role = role;
    peer.on('connection', (conn) => {
      if (this.conn) { conn.on('open', () => { conn.send({ t: 'busy' }); setTimeout(() => conn.close(), 300); }); return; }
      this.bindConn(conn);
    });
    peer.on('call', (call) => {
      call.answer();
      const meta = call.metadata || {};
      call.on('stream', (s) => this.emit('remoteStream', s, meta, call));
      call.on('close', () => this.emit('remoteStreamEnded', meta));
    });
    peer.on('error', (err) => {
      if (err.type === 'peer-unavailable') return; // wird in dial() behandelt
      this.emit('status', `Netzwerkfehler: ${err.type || err.message}`);
    });
  }

  dial(remoteId, timeout = 10000) {
    return new Promise((resolve) => {
      const conn = this.peer.connect(remoteId, { reliable: true });
      let done = false;
      const peer = this.peer;
      const onErr = (err) => { if (err.type === 'peer-unavailable') finish(false); };
      const finish = (ok) => { if (!done) { done = true; clearTimeout(t); peer.off?.('error', onErr); resolve(ok); } };
      const t = setTimeout(() => { conn.close(); finish(false); }, timeout);
      peer.on('error', onErr);
      conn.on('open', () => {
        conn.send({ t: 'hello', name: this.name, app: 'dartcam', v: 1 });
      });
      conn.on('data', (msg) => {
        if (done) return;
        if (msg?.t === 'busy') { conn.close(); finish(false); return; }
        if (msg?.t === 'hello') { this.bindConn(conn, msg); finish(true); }
      });
    });
  }

  bindConn(conn, helloMsg) {
    this.conn = conn;
    // Lebenszeichen: Schließt der Gegner die App oder verliert das Netz, merkt WebRTC das oft erst
    // nach Minuten. Wer selbst Lebenszeichen schickt, gilt nach 15 s Stille als getrennt.
    let lastSeen = Date.now(), peerBeats = false;
    clearInterval(this.hbTimer);
    this.hbTimer = setInterval(() => {
      if (this.conn !== conn) { clearInterval(this.hbTimer); return; }
      if (conn.open) conn.send({ t: 'hb' });
      if (peerBeats && Date.now() - lastSeen > HEARTBEAT_TIMEOUT_MS) {
        clearInterval(this.hbTimer);
        this.conn = null;
        try { conn.close(); } catch { /* egal */ }
        this.emit('closed', 'Verbindung zum Gegner verloren (keine Antwort)');
      }
    }, 3000);
    const ready = (hello) => {
      this.remoteName = hello.name || 'Gegner';
      this.emit('connected', { role: this.role, remoteName: this.remoteName });
      this.startCalls();
    };
    conn.on('data', (msg) => {
      if (!msg || typeof msg !== 'object') return;
      lastSeen = Date.now();
      if (msg.t === 'hb') { peerBeats = true; return; }
      if (msg.t === 'hello') {
        if (this.role === 'host') { conn.send({ t: 'hello', name: this.name, app: 'dartcam', v: 1 }); ready(msg); }
        return;
      }
      this.emit('message', msg);
    });
    conn.on('close', () => {
      if (this.conn === conn) { this.conn = null; this.emit('closed', 'Gegner hat die Verbindung beendet'); }
    });
    if (helloMsg) ready(helloMsg);
  }

  /** Nur die eigene Kamera (ältere Aufrufe). */
  setLocalStream(stream) {
    this.setStreams(stream ? [{ id: 'local', label: 'Hauptkamera', stream, primary: true }] : []);
  }

  /**
   * Alle Perspektiven, die der Gegner sehen soll (eigene Kamera + weitergeleitete Zusatzkameras).
   * Neue werden angerufen, weggefallene beendet. Startet automatisch, sobald die Verbindung steht.
   */
  setStreams(list) {
    this.streams = (list || []).filter((s) => s?.stream);
    this.startCalls();
  }

  startCalls() {
    if (!this.conn || !this.peer) return;
    const want = new Map(this.streams.map((s) => [s.id, s]));
    for (const [id, c] of this.calls) {
      if (!want.has(id) || want.get(id).stream !== c.stream) { try { c.call.close(); } catch { /* egal */ } this.calls.delete(id); }
    }
    for (const s of this.streams) {
      if (this.calls.has(s.id)) continue;
      try {
        const call = this.peer.call(this.conn.peer, s.stream, { metadata: { camId: s.id, label: s.label, primary: !!s.primary } });
        this.calls.set(s.id, { call, stream: s.stream });
        limitVideo(call, s.primary);
      } catch (e) { console.warn('Video-Anruf fehlgeschlagen', e); }
    }
    this.emit('streaming', this.calls.size);
  }

  send(msg) { if (this.conn?.open) this.conn.send(msg); }

  close() {
    this.cancelled = true;
    clearInterval(this.hbTimer);
    for (const c of this.calls.values()) { try { c.call.close(); } catch { /* egal */ } }
    this.calls.clear();
    try { this.conn?.close(); } catch { /* egal */ }
    this.peer?.destroy();
    this.conn = null;
    this.peer = null;
  }

  get connected() { return !!this.conn?.open; }
}

// ---------------------------------------------------------------------------
// Video-Qualität: Erkennung hat Vorrang
// ---------------------------------------------------------------------------

/**
 * Begrenzt das gesendete Video (Bitrate, Auflösung) – nur für die Übertragung. Die Erkennung arbeitet
 * weiter mit dem vollen Kamerabild, weil der Encoder eine verkleinerte Kopie erzeugt
 * (scaleResolutionDownBy). Bei schwachem Netz regelt WebRTC die Bitrate zusätzlich selbst herunter.
 */
export const VIDEO_LIMITS = { primary: { maxBitrate: 1_500_000, maxWidth: 1280 }, secondary: { maxBitrate: 600_000, maxWidth: 640 } };
export function encodingFor(trackWidth, primary) {
  const lim = primary ? VIDEO_LIMITS.primary : VIDEO_LIMITS.secondary;
  return { maxBitrate: lim.maxBitrate, scaleResolutionDownBy: Math.max(1, (trackWidth || lim.maxWidth) / lim.maxWidth) };
}
function limitVideo(call, primary) {
  const apply = async () => {
    const pc = call.peerConnection;
    if (!pc) return;
    for (const sender of pc.getSenders()) {
      if (sender.track?.kind !== 'video') continue;
      try {
        const p = sender.getParameters();
        if (!p.encodings?.length) p.encodings = [{}];
        Object.assign(p.encodings[0], encodingFor(sender.track.getSettings?.().width, primary));
        p.degradationPreference = 'maintain-resolution'; // lieber weniger Bilder/s als unscharfe Darts
        await sender.setParameters(p);
      } catch { /* Browser unterstützt es nicht – dann regelt WebRTC allein */ }
    }
  };
  setTimeout(apply, 500);
  setTimeout(apply, 3000);
}

// ---------------------------------------------------------------------------
// Zuschauer-Link: Gegner (ohne DartKamm) sieht Scheibe und Spielstand im Browser
// ---------------------------------------------------------------------------

export const MAX_VIEWERS = 3; // jeder Zuschauer kostet Upload-Bandbreite (alle Perspektiven einzeln)

/** Läuft auf dem iPad. Events: open(code), viewers(n), status(text) */
export class WatchHub extends Emitter {
  constructor(settings) {
    super();
    this.settings = settings;
    this.viewers = new Map(); // peerId → { conn, calls: Map }
    this.streams = [];
    this.lastState = null;
  }

  async open() {
    for (let i = 0; i < 4; i++) {
      const code = randomCode(10); // 10 Zeichen ≈ 50 Bit: nicht zu erraten
      const peer = makePeer(PREFIX + 'watch-' + code, this.settings);
      try {
        await onceOpen(peer);
        this.peer = peer;
        this.code = code;
        break;
      } catch (err) { peer.destroy(); if (err.type !== 'unavailable-id') throw err; }
    }
    if (!this.peer) throw new Error('Kein Zuschauer-Link möglich');
    this.peer.on('connection', (conn) => this.accept(conn));
    this.peer.on('disconnected', () => setTimeout(() => !this.peer?.destroyed && this.peer.reconnect(), 2000));
    this.emit('open', this.code);
    return this.code;
  }

  accept(conn) {
    if (this.viewers.size >= MAX_VIEWERS) {
      conn.on('open', () => { conn.send({ t: 'full' }); setTimeout(() => conn.close(), 300); });
      return;
    }
    conn.on('open', () => {
      const v = { conn, calls: new Map() };
      this.viewers.set(conn.peer, v);
      conn.send({ t: 'hello', app: 'DartKamm', v: 1, sentAt: Date.now() });
      if (this.lastState) conn.send({ t: 'state', state: this.lastState, sentAt: Date.now() });
      this.callViewer(v);
      this.emit('viewers', this.viewers.size);
    });
    conn.on('data', (m) => { if (m?.t === 'ping') conn.send({ t: 'pong', a: m.a, b: Date.now() }); });
    conn.on('close', () => { this.drop(conn.peer); });
  }

  drop(peerId) {
    const v = this.viewers.get(peerId);
    if (!v) return;
    for (const c of v.calls.values()) { try { c.call.close(); } catch { /* egal */ } }
    this.viewers.delete(peerId);
    this.emit('viewers', this.viewers.size);
  }

  callViewer(v) {
    const want = new Map(this.streams.map((s) => [s.id, s]));
    for (const [id, c] of v.calls) if (!want.has(id) || want.get(id).stream !== c.stream) { try { c.call.close(); } catch { /* egal */ } v.calls.delete(id); }
    for (const s of this.streams) {
      if (v.calls.has(s.id)) continue;
      try {
        const call = this.peer.call(v.conn.peer, s.stream, { metadata: { camId: s.id, label: s.label, primary: !!s.primary } });
        v.calls.set(s.id, { call, stream: s.stream });
        limitVideo(call, s.primary);
      } catch (e) { console.warn('Zuschauer-Video fehlgeschlagen', e); }
    }
  }

  setStreams(list) {
    this.streams = (list || []).filter((s) => s?.stream);
    for (const v of this.viewers.values()) this.callViewer(v);
  }

  /** Spielstand an alle Zuschauer (mit Zeitstempel für die Synchronisation mit dem Video). */
  publish(state) {
    this.lastState = state;
    for (const v of this.viewers.values()) if (v.conn.open) v.conn.send({ t: 'state', state, sentAt: Date.now() });
  }

  /** Einzelnes Ereignis (Dart, Aufnahme) an alle Zuschauer. */
  event(ev) {
    for (const v of this.viewers.values()) if (v.conn.open) v.conn.send({ t: 'event', ev, sentAt: Date.now() });
  }

  close() {
    for (const id of [...this.viewers.keys()]) this.drop(id);
    this.peer?.destroy();
    this.peer = null;
  }
}

/** Läuft im Browser des Zuschauers. Events: status(text, ok), state(st, msg), event(ev, msg), stream(stream, meta), streamEnded(meta), closed(reason) */
export class WatchClient extends Emitter {
  constructor(settings) { super(); this.settings = settings; }

  async connect(code) {
    this.peer = makePeer(null, this.settings);
    await onceOpen(this.peer);
    this.peer.on('call', (call) => {
      call.answer();
      const meta = call.metadata || {};
      call.on('stream', (s) => this.emit('stream', s, meta, call));
      call.on('close', () => this.emit('streamEnded', meta));
    });
    this.peer.on('error', (err) => this.emit('status', err.type === 'peer-unavailable' ? 'Spiel nicht gefunden – Link abgelaufen?' : `Netzwerkfehler: ${err.type || err.message}`, false));
    const conn = this.peer.connect(PREFIX + 'watch-' + String(code).toUpperCase(), { reliable: true });
    this.conn = conn;
    conn.on('open', () => this.emit('status', 'Verbunden', true));
    conn.on('data', (m) => {
      if (!m || typeof m !== 'object') return;
      if (m.t === 'full') this.emit('status', 'Zu viele Zuschauer – bitte später erneut versuchen', false);
      if (m.t === 'state') this.emit('state', m.state, m);
      if (m.t === 'event') this.emit('event', m.ev, m);
    });
    conn.on('close', () => this.emit('closed', 'Übertragung beendet'));
  }

  close() { try { this.conn?.close(); } catch { /* egal */ } this.peer?.destroy(); }
}
