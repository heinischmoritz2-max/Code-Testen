// Nachbau von PeerJS 1.5.4 für Tests – nur das Verhalten, auf das js/net.js angewiesen ist, am Quelltext abgeglichen:
//  • Vermittlungsserver mit Kennungen: belegt → Fehler „unavailable-id“; gleicher Schlüssel (token) → Übernahme,
//    die der Server aber NICHT bestätigt (kein „open“) – so steht es im Quelltext von peerjs-server 1.0.2
//  • destroy() → „disconnected“ und danach „close“; ohne Anmeldung liefern connect()/call() undefined (+ Fehler „disconnected“)
//  • close() meldet „close“ nur, wenn die Verbindung offen war – ein gescheiterter Versuch bleibt also stumm
//  • reconnect() wirft, wenn der Peer schon angemeldet oder zerstört ist
//  • ein Anruf gilt als „open“ und liefert ein Bild-Objekt, sobald er angenommen ist – auch wenn die Geräte dafür nie
//    zueinanderfinden (net.half). Dann erfährt auch keine Seite vom Ende der anderen
//  • Browser unter Last (in Chromium gemessen): Eine ankommende Verbindung meldet „open“ manchmal doppelt (net.doubleOpen), und was die
//    angerufene Seite schickt, bevor die anrufende offen ist, geht manchmal verloren (net.loseEarly)

class Ev {
  constructor() { this.h = new Map(); }
  on(ev, fn) { if (!this.h.has(ev)) this.h.set(ev, []); this.h.get(ev).push(fn); return this; }
  once(ev, fn) { const w = (...a) => { this.off(ev, w); fn(...a); }; return this.on(ev, w); }
  off(ev, fn) { this.h.set(ev, (this.h.get(ev) || []).filter((x) => x !== fn)); return this; }
  emit(ev, ...a) { for (const f of [...(this.h.get(ev) || [])]) f(...a); return true; }
}

/** Ein Netz mit Vermittlungsserver. Schalter: up (Server erreichbar), direct (Geräte erreichen sich direkt), half (neue Anrufe bleiben halb aufgebaut stecken). */
export function makeNet() {
  const net = { up: true, direct: true, half: false, doubleOpen: false, loseEarly: false, peers: new Map(), all: [], delay: 1 };
  const later = (fn) => setTimeout(fn, net.delay);
  let n = 0;

  class Conn extends Ev {
    constructor(owner, peer, opt = {}) { super(); this.owner = owner; this.peer = peer; this.metadata = opt.metadata; this.open = false; this.closed = false; this.other = null; }
    send(msg) {
      if (!this.open) { this.emit('error', { type: 'not-open-yet' }); return; }
      const copy = structuredClone(msg);
      if (net.loseEarly && !this.other?.open) return;
      later(() => { if (this.other?.open) this.other.emit('data', copy); });
    }
    _open() { if (this.closed) return; this.open = true; this.emit('open'); }
    close() {
      if (this.closed) return;
      this.closed = true;
      const was = this.open;
      this.open = false;
      if (was) this.emit('close');
      const o = this.other;
      if (was && o) later(() => o.close());
    }
    /** Das Netz zwischen den Geräten gibt auf (ICE „failed“): Fehler, dann close() – stumm, wenn nie offen. */
    fail() { this.emit('error', { type: 'negotiation-failed' }); this.close(); }
  }

  class Call extends Conn {
    constructor(owner, peer, stream, opt) { super(owner, peer, opt); this.stream = stream; this.half = net.half; this.peerConnection = { iceConnectionState: net.half ? 'new' : 'connected', getSenders: () => [] }; }
    answer() { this.open = true; if (this.other && !this.other.closed) this.other.open = true; later(() => { if (this.open) this.emit('stream', this.other.stream); }); }
    close() {
      if (this.closed) return;
      this.closed = true;
      const was = this.open;
      this.open = false;
      if (was) this.emit('close');
      const o = this.other;
      if (was && o && !this.half) (net.lateClose || later)(() => o.close());
    }
  }

  class Peer extends Ev {
    constructor(id, options) {
      super();
      if (typeof id === 'object') { options = id; id = undefined; }
      this.options = { token: `t${++n}`, ...options };
      this.id = id || `zufall-${++n}`;
      this.destroyed = false;
      this.disconnected = false;
      this.open = false;
      this.reconnects = 0;
      this.conns = [];
      net.all.push(this);
      this._register(this.id);
    }
    _register(id) {
      later(() => {
        if (this.destroyed || this.disconnected || !net.up) return; // Server antwortet nicht
        const taken = net.peers.get(id);
        if (taken && taken.options.token !== this.options.token) { this._abort('unavailable-id'); return; }
        net.peers.set(id, this);
        this.id = id;
        if (taken) return; // eigener alter Eintrag übernommen: keine Bestätigung
        this.lastId = id; this.open = true;
        this.emit('open', id);
      });
    }
    _abort(type) { this.emit('error', { type }); if (this.lastId) this.disconnect(); else this.destroy(); }
    /** Verbindung zum Vermittlungsserver weg (WLAN-Wackler). stale: der Server hat es noch nicht bemerkt. */
    loseServer({ stale = false } = {}) {
      this.emit('error', { type: 'network' });
      this.disconnect(stale);
    }
    disconnect(stale = false) {
      if (this.disconnected) return;
      if (!stale && net.peers.get(this.id) === this) net.peers.delete(this.id);
      this.disconnected = true; this.open = false; this.lastId = this.id;
      this.emit('disconnected', this.id);
    }
    reconnect() {
      if (this.destroyed) throw new Error('This peer cannot reconnect to the server. It has already been destroyed.');
      if (!this.disconnected) throw new Error('cannot reconnect because it is not disconnected from the server!');
      this.reconnects++;
      this.disconnected = false;
      this._register(this.lastId);
    }
    destroy() {
      if (this.destroyed) return;
      this.disconnect();
      for (const c of this.conns) c.close();
      this.destroyed = true;
      this.emit('close');
    }
    _reach(id, make) {
      if (this.disconnected) { this.emit('error', { type: 'disconnected' }); return undefined; }
      const mine = make(this, id);
      this.conns.push(mine);
      later(() => {
        const target = net.peers.get(id);
        if (!target) { this.emit('error', { type: 'peer-unavailable' }); return; }
        if (mine.closed) return;
        const theirs = make(target, this.id);
        theirs.other = mine; mine.other = theirs;
        target.conns.push(theirs);
        target.emit(theirs instanceof Call ? 'call' : 'connection', theirs);
        if (theirs instanceof Call || !net.direct) return;
        later(() => { if (mine.closed || theirs.closed) return; theirs._open(); if (net.doubleOpen) theirs._open(); mine._open(); });
      });
      return mine;
    }
    connect(id, opt) { return this._reach(id, (o, p) => new Conn(o, p, opt)); }
    call(id, stream, opt) { return this._reach(id, (o, p) => new Call(o, p, stream, opt)); }
  }
  net.Peer = Peer;
  net.byId = (id) => net.peers.get(id);
  return net;
}

const flush = () => new Promise((r) => { setImmediate(r); });
/** Zeit vergehen lassen (mit den nachgestellten Zeitgebern von node:test). */
export async function pass(timers, ms, step = 100) {
  for (let t = 0; t < ms; t += step) { timers.tick(Math.min(step, ms - t)); await flush(); }
}
