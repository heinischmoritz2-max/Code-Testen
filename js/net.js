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
    o.secure = settings.peerSecure ?? (location.protocol === 'https:');
  }
  return o;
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
        this.emit('camera', msg.camId, { name: msg.name, calibrated: msg.calibrated, calib: msg.calib || null, moved: !!msg.moved, size: msg.size || null });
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
    this.localStream = null;
    this.calledWith = null;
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
      call.on('stream', (s) => this.emit('remoteStream', s));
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
      this.startCall();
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

  setLocalStream(stream) {
    this.localStream = stream;
    this.startCall();
  }

  startCall() {
    if (!this.conn || !this.localStream || this.calledWith === this.localStream) return;
    this.calledWith = this.localStream;
    try { this.peer.call(this.conn.peer, this.localStream); } catch (e) { console.warn('Video-Anruf fehlgeschlagen', e); }
  }

  send(msg) { if (this.conn?.open) this.conn.send(msg); }

  close() {
    this.cancelled = true;
    clearInterval(this.hbTimer);
    try { this.conn?.close(); } catch { /* egal */ }
    this.peer?.destroy();
    this.conn = null;
    this.peer = null;
  }

  get connected() { return !!this.conn?.open; }
}
