// Peer-to-Peer-Verbindungen über WebRTC (PeerJS):
//  • DeviceHub/CameraLink: koppelt iPhone (Zusatzkamera) mit dem iPad (Hauptgerät)
//  • OnlineMatch: Spiel gegen Freunde (Code) oder Fremde (Schnellspiel-Lobby), inkl. Live-Video

/* global Peer */

const PREFIX = 'dartcam-v1-';
const LOBBY_SLOTS = 10;
// Zusatzkameras senden alle 3 s ihren Status. Bleibt er so lange aus, ist die Kamera weg
// (Akku leer, WLAN weg, App geschlossen) – WebRTC selbst merkt das oft erst nach Minuten.
export const CAMERA_TIMEOUT_MS = 15000;
const RECONNECT_MS = 2000;   // Pause vor dem erneuten Anmelden beim Vermittlungsserver
const RETRY_MS = 3000;       // Pause vor dem nächsten Verbindungsversuch der Zusatzkamera
const DIAL_MS = 12000;       // so lange darf ein Verbindungsversuch dauern
const HELLO_MS = 10000;      // so lange darf ein neuer Gegner brauchen, bis er sich vorstellt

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

/** @param {string} [token] fester Schlüssel zur Kennung: Damit übernimmt dieses Gerät seinen eigenen alten Eintrag sofort wieder. */
function makePeer(id, settings, token) {
  if (typeof Peer === 'undefined') throw new Error('PeerJS konnte nicht geladen werden');
  const options = peerOptions(settings);
  if (token) options.token = token;
  return id ? new Peer(id, options) : new Peer(options);
}

// ---------- Meldungen gekoppelter Kameras prüfen ----------
// Wer den Kopplungscode kennt, kann beliebige Daten schicken. Weitergegeben wird deshalb nur, was die App kennt, und nur in
// der erwarteten Form (Zahl bleibt Zahl, Text wird gekürzt). Alles andere fällt weg, statt in der Anzeige zu landen.
const num = (v) => (Number.isFinite(v) ? v : null);
const cut = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const point = (p) => (Number.isFinite(p?.x) && Number.isFinite(p?.y) ? { x: p.x, y: p.y } : null);
const sizeOf = (s) => (s?.w > 0 && s?.h > 0 && Number.isFinite(s.w) && Number.isFinite(s.h) ? { w: s.w, h: s.h } : null);
const validCamId = (id) => typeof id === 'string' && id.length > 0 && id.length <= 80;

/** Vorstellung einer Zusatzkamera; null, wenn sie keine gültige Kennung nennt. */
export function cleanCameraHello(msg) {
  if (!validCamId(msg?.camId)) return null;
  const pts = Array.isArray(msg.calib) && msg.calib.length === 4 ? msg.calib.map(point) : null;
  const { k1, k2, aspect } = msg.lens || {};
  return {
    name: cut(msg.name, 60), calibrated: !!msg.calibrated, moved: !!msg.moved,
    calib: pts?.every(Boolean) ? pts : null,
    lens: [k1, k2, aspect].every(Number.isFinite) ? { k1, k2, aspect } : null,
    size: sizeOf(msg.size), calibAt: num(msg.calibAt), calibSize: sizeOf(msg.calibSize),
  };
}

const EVENT_POINTS = ['tip', 'tail', 'imgTip', 'imgTail', 'at'];
const EVENT_NUMBERS = ['confidence', 'elongation', 'pixels', 'errMm', 'mmPerPx', 'motionAt', 'detectedAt'];
const EVENT_FLAGS = ['refined', 'cameraMoved', 'tipHidden'];

/** Laufende Meldung einer Zusatzkamera (Status, Erkennung, Hinweis, Uhr, Taste); null = unbekannt oder kaputt. */
export function cleanCameraMessage(msg) {
  switch (msg?.t) {
    case 'status': {
      const out = {
        t: 'status', fps: Math.max(0, Math.min(1000, num(msg.fps) ?? 0)), res: /^\d{1,5}×\d{1,5}$/.test(msg.res) ? String(msg.res) : '',
        calibrated: !!msg.calibrated, moved: !!msg.moved, hidden: !!msg.hidden, paused: !!msg.paused,
      };
      if (typeof msg.active === 'boolean') out.active = msg.active; // ältere Versionen melden es nicht
      return out;
    }
    case 'det': {
      const e = msg.ev;
      if (!e || !['dart', 'takeout', 'removal', 'moved', 'reset'].includes(e.type)) return null;
      const ev = { type: e.type };
      for (const k of EVENT_POINTS) if (point(e[k])) ev[k] = point(e[k]);
      for (const k of EVENT_NUMBERS) if (num(e[k]) != null) ev[k] = e[k];
      for (const k of EVENT_FLAGS) if (k in e) ev[k] = !!e[k];
      if (typeof e.id === 'string' || Number.isFinite(e.id)) ev.id = String(e.id).slice(0, 80);
      if (e.reason) ev.reason = cut(e.reason, 120);
      return ev.type === 'dart' && !ev.tip ? null : { t: 'det', ev };
    }
    case 'note': return { t: 'note', text: cut(msg.text, 120) };
    case 'pong': return num(msg.a) != null && num(msg.b) != null ? { t: 'pong', a: msg.a, b: msg.b } : null;
    case 'cmd': return ['next', 'undo'].includes(msg.cmd) ? { t: 'cmd', cmd: msg.cmd } : null;
    default: return null;
  }
}

const netError = (text, type) => Object.assign(new Error(text), { type });

/** PeerJS-Fehler verständlich machen (dessen eigene Meldungen sind englisch). */
function errorText(err) {
  if (['network', 'disconnected', 'server-error', 'socket-error', 'socket-closed'].includes(err.type)) return 'Vermittlungsserver nicht erreichbar – Internetverbindung prüfen';
  return `Netzwerkfehler: ${err.type || err.message}`;
}

function onceOpen(peer, timeout = 10000) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(netError('Zeitüberschreitung beim Verbinden', 'timeout')), timeout);
    peer.once('open', (id) => { clearTimeout(t); resolve(id); });
    peer.once('error', (err) => { clearTimeout(t); reject(netError(errorText(err), err.type)); });
    peer.once('close', () => { clearTimeout(t); reject(netError('Abgebrochen', 'closed')); }); // währenddessen beendet
  });
}

/**
 * Beim Vermittlungsserver angemeldet bleiben. PeerJS meldet sich nach einem Netzausfall nicht von selbst wieder an:
 * Bestehende Verbindungen laufen dann zwar weiter, aber niemand findet dieses Gerät mehr und neue Live-Bilder
 * kommen nicht zustande.
 * @param {() => boolean} inUse wird dieser Peer noch gebraucht?
 */
function keepSignalling(peer, inUse) {
  peer.on('disconnected', () => setTimeout(() => {
    if (!inUse() || peer.destroyed || !peer.disconnected) return;
    try { peer.reconnect(); } catch { /* inzwischen wieder angemeldet oder beendet */ }
  }, RECONNECT_MS));
}

/**
 * Ist der Aufbau eines Live-Bild-Anrufs stecken geblieben? PeerJS nennt ihn schon „open“ und liefert ein (schwarzes) Bild,
 * sobald er angenommen ist. Fällt der Vermittlungsserver genau dann aus, kommen nie Bilder – und weil die beiden Geräte
 * für diesen Anruf nie verbunden waren, erfährt keines, wenn das andere ihn beendet.
 */
const stuck = (call) => ['new', 'checking'].includes(call.peerConnection?.iceConnectionState);

/**
 * Eingehende Live-Bilder annehmen. Je Kamera gilt der neueste Anruf: Meldet sich das Ende eines alten Anrufs erst,
 * wenn der neue schon läuft (Kamera neu gestartet, neu verbunden), darf das den neuen nicht wegnehmen.
 * @param peer eigener Anschluss beim Vermittlungsserver
 * @param {{from?:(call)=>boolean, onStream:Function, onEnd:Function}} o from: Anrufe von anderen ablehnen
 * @returns {(camId:string)=>void} den laufenden Anruf einer Kamera beenden (will sie noch senden, ruft sie neu an)
 */
function takeCalls(peer, { from = () => true, onStream, onEnd }) {
  const current = new Map();
  peer.on('call', (call) => {
    if (!from(call)) { try { call.close(); } catch { /* egal */ } return; }
    const meta = call.metadata || {};
    current.set(meta.camId, call);
    call.answer(); // nur empfangen
    const timer = setTimeout(() => { if (stuck(call)) call.close(); }, DIAL_MS);
    call.on('stream', (s) => { if (current.get(meta.camId) === call) onStream(s, meta, call); });
    call.on('close', () => {
      clearTimeout(timer);
      if (current.get(meta.camId) !== call) return;
      current.delete(meta.camId);
      onEnd(meta);
    });
  });
  return (camId) => current.get(camId)?.close();
}

/**
 * Eigene Live-Bilder an EINEN Empfänger senden: set(Liste) ruft neue an und beendet weggefallene. Kommt ein Anruf nicht
 * zustande (eines der beiden Geräte gerade nicht beim Vermittlungsserver angemeldet), bleibt er halb aufgebaut stecken oder
 * reißt er ab, während die Verbindung sonst weiter besteht, meldet das niemand – er wird deshalb nach kurzer Pause wiederholt.
 */
class OutCalls {
  constructor(peer, to, onChange = () => {}) {
    Object.assign(this, { peer, to, onChange });
    this.streams = [];      // gewünscht: [{id, label, stream, primary}]
    this.calls = new Map(); // läuft: id → { call, stream, timer }
  }

  set(streams) { this.streams = streams; this.sync(); }

  sync() {
    for (const [id, c] of [...this.calls]) if (!this.streams.some((s) => s.id === id && s.stream === c.stream)) this.end(id);
    for (const s of this.streams) if (!this.calls.has(s.id)) this.place(s);
    this.onChange();
  }

  place({ id, label, stream, primary }) {
    let call = null;
    try { call = this.peer.call(this.to, stream, { metadata: { camId: id, label, primary: !!primary } }); } catch (e) { console.warn('Live-Bild konnte nicht gesendet werden', e); }
    if (!call) { this.retry(); return; } // dieses Gerät ist gerade selbst nicht angemeldet
    const c = { call, stream };
    this.calls.set(id, c);
    const lost = () => {
      if (this.calls.get(id) !== c) return;
      this.end(id);
      this.onChange();
      this.retry();
    };
    c.timer = setTimeout(() => { if (!call.open || stuck(call)) lost(); }, DIAL_MS);
    call.on('close', lost);
    limitVideo(call, primary); // Erkennung bleibt in voller Auflösung
  }

  end(id) {
    const c = this.calls.get(id);
    this.calls.delete(id); // zuerst abmelden: Das eigene Beenden ist kein Abriss
    clearTimeout(c.timer);
    try { c.call.close(); } catch { /* egal */ }
  }

  retry() { clearTimeout(this.timer); this.timer = setTimeout(() => this.sync(), RETRY_MS); }
  close() { this.set([]); clearTimeout(this.timer); }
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
    this.streams = new Map(); // camId → Live-Bild
    this.code = null;
  }

  /**
   * @param {string} [preferredCode] bisheriger Kopplungscode dieses Geräts
   * @param {string} [token] Schlüssel dazu. Ohne ihn gilt der Code nach einem Netzausfall noch bis zu 90 s als belegt –
   *   das Gerät bekäme einen neuen und die gekoppelten Kameras fänden es nicht mehr.
   */
  async open(preferredCode, token) {
    let code = preferredCode || randomCode();
    for (let attempt = 0; attempt < 4; attempt++) {
      const peer = makePeer(PREFIX + 'dev-' + code, this.settings, token);
      try {
        await onceOpen(peer, attempt ? 10000 : 5000);
        this.peer = peer;
        this.code = code;
        break;
      } catch (err) {
        peer.destroy();
        if (err.type === 'timeout' && !attempt) {
          // Steht der eigene alte Eintrag noch beim Server, übernimmt er ihn, antwortet aber nicht. Das Schließen
          // räumt den Eintrag ab – der nächste Versuch bekommt denselben Code.
          await new Promise((r) => { setTimeout(r, 500); });
          continue;
        }
        if (err.type !== 'unavailable-id') throw err;
        code = randomCode();
      }
    }
    if (!this.peer) throw new Error('Kein freier Kopplungscode gefunden');
    this.peer.on('connection', (conn) => this.accept(conn));
    this.endCall = takeCalls(this.peer, {
      onStream: (s, meta) => { this.streams.set(meta.camId, s); this.emit('stream', meta.camId, s); },
      onEnd: (meta) => { this.streams.delete(meta.camId); this.emit('stream', meta.camId, null); },
    });
    keepSignalling(this.peer, () => true);
    clearInterval(this.watchdog);
    this.watchdog = setInterval(() => this.dropSilent(), 3000);
    this.emit('open', this.code);
    return this.code;
  }

  /** Kameras, von denen zu lange nichts kam, abmelden (sie verbinden sich selbst neu, sobald sie wieder da sind). */
  dropSilent(now = Date.now()) {
    for (const [camId, conn] of this.conns) {
      if (now - (conn.lastSeen || 0) <= CAMERA_TIMEOUT_MS) continue;
      this.left(camId);
      try { conn.close(); } catch { /* egal */ }
    }
  }

  /** Kamera weg: abmelden, ihr Live-Bild gehört zu dieser Verbindung (nach dem Wiederverbinden kommt ein neues). */
  left(camId) {
    this.conns.delete(camId);
    this.emit('cameraLeft', camId);
    this.endCall?.(camId);
  }

  accept(conn) {
    conn.lastSeen = Date.now();
    conn.on('data', (raw) => {
      conn.lastSeen = Date.now();
      if (raw?.t === 'hello') {
        const info = cleanCameraHello(raw);
        if (!info) return;
        const { camId } = raw;
        conn.camId = camId;
        this.conns.set(camId, conn);
        // alles weitergeben, was die Kamera über sich meldet (Kalibrierung für die Ringe im Live-Bild,
        // „verschoben“, Bildgröße für den Aufstellungs-Check)
        this.emit('camera', camId, info);
        // Das Live-Bild kommt auf einem anderen Weg und kann die Vorstellung überholen (verlorenes WLAN-Paket) → nachreichen
        const early = this.streams.get(camId);
        if (early) this.emit('stream', camId, early);
        return;
      }
      if (!conn.camId) return;
      const msg = cleanCameraMessage(raw);
      if (!msg) return;
      if (msg.t === 'status' && msg.active === false) this.endCall?.(conn.camId); // Kamera dort aus: kein stehendes Bild
      this.emit('message', conn.camId, msg);
    });
    conn.on('close', () => {
      if (conn.camId && this.conns.get(conn.camId) === conn) this.left(conn.camId);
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
    this.conn = null;     // offene Verbindung zum Hauptgerät
    this.dialing = null;  // laufender Verbindungsversuch
    this.stopped = false;
  }

  async connect(code) {
    this.code = code.toUpperCase();
    if (!this.peer || this.peer.destroyed) {
      const peer = makePeer(null, this.settings);
      this.peer = peer;
      peer.on('error', (err) => this.failed(err.type === 'peer-unavailable' ? 'Hauptgerät nicht gefunden – Code prüfen' : errorText(err)));
      keepSignalling(peer, () => !this.stopped && this.peer === peer);
      try { await onceOpen(peer); } catch (e) {
        if (this.stopped) return; // inzwischen beendet (z. B. mit anderem Code neu verbunden)
        this.retry();
        throw e;
      }
    }
    this.emit('status', 'Verbinde …', false);
    try { this.dialing?.close(); } catch { /* egal */ }
    const conn = this.peer.connect(PREFIX + 'dev-' + this.code, { reliable: true });
    if (!conn) { this.retry(); return; } // gerade nicht am Vermittlungsserver angemeldet
    this.dialing = conn;
    // PeerJS meldet einen Versuch, der nie zustande kommt, nicht als beendet → selbst überwachen
    const timer = setTimeout(() => lost('Hauptgerät antwortet nicht – versuche erneut …'), DIAL_MS);
    const lost = (text) => {
      clearTimeout(timer);
      if (this.dialing !== conn && this.conn !== conn) return; // schon durch eine neuere Verbindung ersetzt
      this.dialing = null;
      this.conn = null;
      this.preview?.close();
      try { conn.close(); } catch { /* egal */ }
      this.failed(text);
    };
    conn.once('open', () => {
      clearTimeout(timer);
      if (this.dialing !== conn) { conn.close(); return; }
      this.dialing = null;
      this.conn = conn;
      conn.send({ t: 'hello', ...this.info });
      this.emit('status', 'Verbunden mit Hauptgerät', true);
      this.preview = new OutCalls(this.peer, conn.peer);
      this.sendPreview();
    });
    conn.on('data', (msg) => this.emit('message', msg));
    conn.on('error', () => { if (!conn.open) lost('Verbindung fehlgeschlagen – versuche erneut …'); });
    conn.on('close', () => lost('Verbindung getrennt – versuche erneut …'));
  }

  /** Versuch gescheitert oder Verbindung weg: melden und gleich noch einmal versuchen. */
  failed(text) {
    if (this.stopped || this.conn?.open) return; // eine bestehende Verbindung braucht den Vermittlungsserver nicht
    this.emit('status', text, false);
    this.retry();
  }

  retry() {
    if (this.stopped || this.retryTimer) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (!this.conn && !this.stopped) this.connect(this.code).catch(() => this.retry());
    }, RETRY_MS);
  }

  send(msg) { if (this.conn?.open) this.conn.send(msg); }
  updateInfo(info) { Object.assign(this.info, info); this.send({ t: 'hello', ...this.info }); }

  /** Live-Bild der Kamera ans Hauptgerät senden (Anzeige), null = Kamera aus. Wird nach jeder (Wieder-)Verbindung erneuert. */
  setPreviewStream(stream) {
    this.previewStream = stream;
    this.sendPreview();
  }

  sendPreview() {
    if (this.conn?.open) this.preview.set(this.previewStream ? [{ id: this.info.camId, stream: this.previewStream, primary: true }] : []);
  }

  close() {
    this.stopped = true;
    clearTimeout(this.retryTimer);
    this.preview?.close();
    this.peer?.destroy();
  }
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
    this.cancelled = false;
    this.streams = [];        // eigene Perspektiven: [{id, label, stream, primary}]
    this.out = null;          // Live-Bilder zum Gegner
  }

  /** Laufende Video-Anrufe zum Gegner: Perspektive → { call, stream } */
  get calls() { return this.out?.calls ?? new Map(); }

  /** Beim Vermittlungsserver anmelden. Wurde das Spiel währenddessen geschlossen, bleibt keine Anmeldung zurück. */
  async openPeer(id) {
    const peer = makePeer(id, this.settings);
    this.opening = peer;
    try { await onceOpen(peer); } catch (err) {
      peer.destroy();
      throw this.cancelled ? new Error('Abgebrochen') : err;
    } finally { this.opening = null; }
    if (this.cancelled) { peer.destroy(); throw new Error('Abgebrochen'); }
    return peer;
  }

  /** Privates Spiel: eigenen Code erzeugen und auf Gegner warten */
  async host(code = randomCode(5)) {
    for (let i = 0; i < 4; i++) {
      try {
        this.setupPeer(await this.openPeer(PREFIX + 'match-' + code), 'host');
        this.code = code;
        this.emit('status', `Warte auf Gegner … Code: ${code}`);
        return code;
      } catch (err) {
        if (err.type !== 'unavailable-id') throw err;
        code = randomCode(5);
      }
    }
    throw new Error('Konnte kein Spiel eröffnen');
  }

  /** Privates Spiel beitreten */
  async join(code) {
    this.setupPeer(await this.openPeer(null), 'guest');
    this.emit('status', 'Verbinde mit Gegner …');
    return this.dial(PREFIX + 'match-' + code.toUpperCase());
  }

  /** Schnellspiel gegen Fremde: freien Lobby-Platz belegen oder wartendem Spieler beitreten */
  async quickMatch(mode = '501') {
    for (let slot = 1; slot <= LOBBY_SLOTS && !this.cancelled; slot++) {
      const id = `${PREFIX}lobby-${mode}-${slot}`;
      this.emit('status', `Suche Gegner … (Platz ${slot})`);
      try {
        // Platz war frei → wir warten hier auf jemanden
        this.setupPeer(await this.openPeer(id), 'host');
        this.emit('status', 'Warte auf einen Gegner in der Lobby …');
        return 'waiting';
      } catch (err) { if (err.type !== 'unavailable-id') throw err; }
      // Platz ist belegt → dort wartet (vielleicht) jemand
      try {
        this.setupPeer(await this.openPeer(null), 'guest');
        if (await this.dial(id, 7000)) return 'joined';
      } catch { /* nächster Platz */ }
      const guest = this.peer;
      this.peer = null;
      guest?.destroy();
    }
    throw new Error(this.cancelled ? 'Abgebrochen' : 'Gerade kein Platz frei – bitte gleich nochmal versuchen');
  }

  setupPeer(peer, role) {
    this.peer = peer;
    this.role = role;
    // Erst eine offene Verbindung belegt den Platz: Ein Versuch, der nie zustande kommt, hielte sonst jeden weiteren Gegner fern.
    // once: Unter Last meldet der Browser „open“ manchmal doppelt – der Gegner fände sonst seinen eigenen Platz „besetzt“
    peer.on('connection', (conn) => conn.once('open', () => {
      if (this.conn) { conn.send({ t: 'busy' }); setTimeout(() => conn.close(), 300); return; }
      this.bindConn(conn);
    }));
    takeCalls(peer, {
      from: (call) => call.peer === (this.conn?.peer ?? this.remoteId), // nur Bilder des eigenen Gegners
      onStream: (s, meta, call) => this.emit('remoteStream', s, meta, call),
      onEnd: (meta) => this.emit('remoteStreamEnded', meta),
    });
    peer.on('error', (err) => {
      if (err.type === 'peer-unavailable') return; // wird in dial() behandelt
      if (this.connected) return; // das laufende Spiel braucht den Vermittlungsserver nicht
      this.emit('status', errorText(err));
    });
    keepSignalling(peer, () => this.peer === peer);
  }

  dial(remoteId, timeout = 10000) {
    this.remoteId = remoteId;
    return new Promise((resolve) => {
      const conn = this.peer.connect(remoteId, { reliable: true });
      if (!conn) { resolve(false); return; } // gerade nicht am Vermittlungsserver angemeldet
      let done = false;
      const peer = this.peer;
      const onErr = (err) => { if (err.type === 'peer-unavailable') finish(false); };
      const finish = (ok) => { if (!done) { done = true; clearTimeout(t); peer.off?.('error', onErr); resolve(ok); } };
      const t = setTimeout(() => { conn.close(); finish(false); }, timeout);
      peer.on('error', onErr);
      conn.once('open', () => {
        conn.send({ t: 'hello', name: this.name, app: 'dartcam', v: 1 });
      });
      conn.on('data', (msg) => {
        if (done) return;
        if (msg?.t === 'busy') { conn.close(); finish(false); return; }
        if (msg?.t === 'hello') { this.bindConn(conn, msg); finish(true); }
      });
      conn.on('close', () => finish(false)); // abgewiesen, aber „busy“ ging verloren
    });
  }

  bindConn(conn, helloMsg) {
    this.conn = conn;
    // Lebenszeichen: Schließt der Gegner die App oder verliert das Netz, merkt WebRTC das oft erst
    // nach Minuten. Wer selbst Lebenszeichen schickt, gilt nach 15 s Stille als getrennt.
    let lastSeen = Date.now(), peerBeats = false, greeted = false;
    const ended = (reason) => {
      if (this.conn !== conn) return; // selbst beendet oder schon ersetzt
      clearInterval(this.hbTimer);
      this.conn = null;
      this.out?.close();
      this.out = null;
      try { conn.close(); } catch { /* egal */ }
      if (!greeted) return; // hat nie mitgespielt → der Platz ist einfach wieder frei
      // Nur ein privates Spiel bleibt über seinen Code erreichbar. Auf dem Lobby-Platz stünde sonst später ein Fremder im Spiel
      if (!this.code) { const { peer } = this; this.peer = null; peer?.destroy(); }
      this.emit('closed', reason);
    };
    clearInterval(this.hbTimer);
    this.hbTimer = setInterval(() => {
      if (conn.open) conn.send({ t: 'hb' });
      if (peerBeats && Date.now() - lastSeen > HEARTBEAT_TIMEOUT_MS) ended('Verbindung zum Gegner verloren (keine Antwort)');
    }, 3000);
    const ready = (hello) => {
      greeted = true;
      this.remoteName = (typeof hello.name === 'string' && hello.name.trim().slice(0, 20)) || 'Gegner';
      this.out = new OutCalls(this.peer, conn.peer, () => this.emit('streaming', this.calls.size));
      this.emit('connected', { role: this.role, remoteName: this.remoteName });
      this.out?.set(this.streams);
    };
    setTimeout(() => { if (!greeted) ended(); }, HELLO_MS); // verbunden, stellt sich aber nicht vor (abgestürzt, kein DartKamm)
    conn.on('data', (msg) => {
      if (!msg || typeof msg !== 'object') return;
      lastSeen = Date.now();
      if (msg.t === 'hb') { peerBeats = true; return; }
      if (msg.t === 'hello') {
        if (this.role === 'host' && !greeted) { conn.send({ t: 'hello', name: this.name, app: 'dartcam', v: 1 }); ready(msg); }
        return;
      }
      this.emit('message', msg);
    });
    conn.on('close', () => ended('Gegner hat die Verbindung beendet'));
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
    this.out?.set(this.streams);
  }

  send(msg) { if (this.conn?.open) this.conn.send(msg); }

  close() {
    this.cancelled = true;
    clearInterval(this.hbTimer);
    // zuerst abmelden: Das eigene Schließen ist kein Verbindungsabbruch und meldet kein „closed“
    const { conn, peer, opening, out } = this;
    this.conn = null;
    this.peer = null;
    this.out = null;
    out?.close();
    try { conn?.close(); } catch { /* egal */ }
    peer?.destroy();
    opening?.destroy();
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
    this.viewers = new Map(); // peerId → { conn, out: OutCalls }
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
    const peer = this.peer;
    peer.on('connection', (conn) => this.accept(conn));
    keepSignalling(peer, () => this.peer === peer);
    this.emit('open', this.code);
    return this.code;
  }

  accept(conn) {
    conn.once('open', () => {
      if (this.viewers.size >= MAX_VIEWERS) { conn.send({ t: 'full' }); setTimeout(() => conn.close(), 300); return; }
      const v = { conn, out: new OutCalls(this.peer, conn.peer) };
      this.viewers.set(conn.peer, v);
      conn.send({ t: 'hello', app: 'DartKamm', v: 1, sentAt: Date.now() });
      if (this.lastState) conn.send({ t: 'state', state: this.lastState, sentAt: Date.now() });
      v.out.set(this.streams);
      this.emit('viewers', this.viewers.size);
    });
    conn.on('data', (m) => {
      if (m?.t === 'ping') conn.send({ t: 'pong', a: m.a, b: Date.now() });
      // Was direkt beim Öffnen gesendet wird, geht manchmal verloren → Spielstand noch einmal, sobald der Zuschauer sich meldet
      if (m?.t === 'hi' && this.lastState && this.viewers.get(conn.peer)?.conn === conn) conn.send({ t: 'state', state: this.lastState, sentAt: Date.now() });
    });
    conn.on('close', () => { if (this.viewers.get(conn.peer)?.conn === conn) this.drop(conn.peer); });
  }

  drop(peerId) {
    const v = this.viewers.get(peerId);
    if (!v) return;
    v.out.close();
    this.viewers.delete(peerId);
    this.emit('viewers', this.viewers.size);
  }

  setStreams(list) {
    this.streams = (list || []).filter((s) => s?.stream);
    for (const v of this.viewers.values()) v.out.set(this.streams);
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
    const id = PREFIX + 'watch-' + String(code).toUpperCase();
    const peer = makePeer(null, this.settings);
    this.peer = peer;
    await onceOpen(peer);
    takeCalls(peer, {
      from: (call) => call.peer === id,
      onStream: (s, meta, call) => this.emit('stream', s, meta, call),
      onEnd: (meta) => this.emit('streamEnded', meta),
    });
    peer.on('error', (err) => {
      if (this.conn?.open) return; // die laufende Übertragung braucht den Vermittlungsserver nicht
      clearTimeout(timer);
      this.emit('status', err.type === 'peer-unavailable' ? 'Spiel nicht gefunden – Link abgelaufen?' : errorText(err), false);
    });
    keepSignalling(peer, () => this.peer === peer);
    // PeerJS meldet einen Versuch, der nie zustande kommt, nicht als beendet
    const timer = setTimeout(() => this.emit('status', 'Keine Verbindung zum Spiel – bitte die Seite neu laden', false), DIAL_MS);
    const conn = peer.connect(id, { reliable: true });
    if (!conn) throw netError('Vermittlungsserver nicht erreichbar', 'disconnected');
    this.conn = conn;
    conn.once('open', () => { clearTimeout(timer); this.emit('status', 'Verbunden', true); conn.send({ t: 'hi' }); });
    conn.on('data', (m) => {
      if (!m || typeof m !== 'object') return;
      if (m.t === 'full') { this.close(); this.emit('status', 'Zu viele Zuschauer – bitte später erneut versuchen', false); }
      if (m.t === 'state') this.emit('state', m.state, m);
      if (m.t === 'event') this.emit('event', m.ev, m);
    });
    conn.on('close', () => { if (this.conn === conn) this.emit('closed', 'Übertragung beendet'); }); // nicht beim eigenen Schließen
  }

  close() {
    const { conn, peer } = this;
    this.conn = null;
    this.peer = null;
    try { conn?.close(); } catch { /* egal */ }
    peer?.destroy();
  }
}
