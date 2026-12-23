// Weitere Kameras an diesem Gerät – z. B. USB-Webcams oder Actioncams (Webcam-Modus/HDMI-Capture) an einem
// USB-Hub am iPad. Jede Kamera bekommt eine eigene Erkennung (CameraNode) und eine eigene Kalibrierung; alle
// Treffer laufen in dieselbe Auswertung wie die Hauptkamera und die Zusatzkameras (Fusion in app.js).
//
// Grundsätze:
//   • Jede Kamera ist ein „Platz“ (Slot) mit Name, gemerkter Kamera und Kalibrierung. Nach dem Abstecken und
//     Wiederanstecken des Hubs wird die Kamera wiedergefunden: zuerst über die Kennung des Browsers, sonst
//     über den Namen und die Reihenfolge gleichnamiger Kameras (z. B. drei gleiche Webcams).
//   • Fehlt eine Kamera, wird NICHT auf die eingebaute Kamera ausgewichen – der Platz wartet.
//   • Manche Browser geben nur eine Kamera gleichzeitig frei (Safari auf iPhone; beim iPad mit USB-Hub nicht
//     geprüft). Hält der Start einer weiteren Kamera eine laufende an, wird das erkannt und klar gemeldet.

export const MAX_SLOTS = 6;
export const LIMIT_MSG = 'Dieses Gerät gibt im Browser nur eine Kamera gleichzeitig frei – beim Start dieser Kamera wurde eine andere angehalten. Mehrere Kameras an einem Gerät gehen hier nicht. Ausweg: weitere Kameras als Zusatzkamera (z. B. alte iPhones) per WLAN koppeln.';
const BUILTIN = /front|back|rück|face ?time|integriert|built-?in|ultra ?wide|weitwinkel|dual|triple|tele|lidar|true ?depth/i;

const STATE_TEXT = {
  off: 'Aus',
  starting: 'Startet …',
  running: 'Läuft',
  waiting: 'Nicht angeschlossen – wartet auf die Kamera',
  error: 'Fehler',
  limit: 'Nur eine Kamera gleichzeitig möglich',
};

export const isBuiltin = (label) => BUILTIN.test(label || '');

/**
 * Ordnet Plätzen Kameras zu – ohne eine Kamera doppelt zu vergeben.
 * 1. gemerkte Kennung, 2. gleicher Name (möglichst gleiche Reihenfolge), 3. neue Plätze: erste freie Kamera,
 * externe vor eingebauten.
 * @param {{id:string, deviceId?:string, label?:string, labelIdx?:number}[]} slots
 * @param {{deviceId:string, label:string}[]} devices
 * @param {string[]} reserved bereits belegte Kennungen (Hauptkamera, laufende Plätze)
 * @returns {Map<string, string|null>}
 */
export function matchDevices(slots, devices, reserved = []) {
  const used = new Set(reserved.filter(Boolean));
  const out = new Map();
  const ids = new Set(devices.map((d) => d.deviceId));
  for (const s of slots) {
    if (s.deviceId && ids.has(s.deviceId) && !used.has(s.deviceId)) { out.set(s.id, s.deviceId); used.add(s.deviceId); }
  }
  for (const s of slots) {
    if (out.has(s.id) || !s.label) continue;
    const same = devices.filter((d) => d.label === s.label);
    const pref = same[s.labelIdx ?? 0];
    const pick = pref && !used.has(pref.deviceId) ? pref : same.find((d) => !used.has(d.deviceId));
    if (pick) { out.set(s.id, pick.deviceId); used.add(pick.deviceId); }
  }
  const free = () => devices.filter((d) => !used.has(d.deviceId)).sort((a, b) => isBuiltin(a.label) - isBuiltin(b.label));
  for (const s of slots) {
    if (out.has(s.id) || s.deviceId || s.label) continue;
    const pick = free()[0];
    if (pick) { out.set(s.id, pick.deviceId); used.add(pick.deviceId); }
  }
  for (const s of slots) if (!out.has(s.id)) out.set(s.id, null);
  return out;
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let seq = 0;
const newSlotId = () => `${Date.now().toString(36).slice(-4)}${(++seq).toString(36)}${Math.random().toString(36).slice(2, 4)}`;

export class LocalCamSet {
  /**
   * @param {object} o
   * @param {{get:Function, set:Function, remove?:Function}} o.store
   * @param {(slot:object, video:HTMLVideoElement) => object} o.makeNode erzeugt eine CameraNode für den Platz
   * @param {object} o.hooks Verbindung zur App:
   *   camId(slot) · register(slot, node, info) · unregister(slot) · calibrate(node) → Promise<{points, lens}|null>
   *   loadCalib(key) · saveCalib(key, rec) · removeCalib(key) · mainTrack() → laufende Spur der Hauptkamera
   *   mainDeviceId() · drawOverlay(canvas, video, node) · color(camId) · toast(msg, ms) · settings() → {sensitivity, resolution}
   * @param {MediaDevices} [o.mediaDevices]
   */
  constructor({ store, makeNode, hooks, mediaDevices = globalThis.navigator?.mediaDevices, win = globalThis, limitCheckMs = 1200, deviceDebounceMs = 800, retryMs = 5000 }) {
    this.ms = { limit: limitCheckMs, device: deviceDebounceMs, retry: retryMs };
    this.store = store;
    this.makeNode = makeNode;
    this.h = hooks;
    this.md = mediaDevices;
    this.win = win;
    const saved = store.get('usbCams', null);
    this.slots = Array.isArray(saved?.slots) ? saved.slots.filter((s) => s?.id).slice(0, MAX_SLOTS) : [];
    this.rt = new Map(); // id → {node, state, msg, tile, loop, timer}
    this.limit = false; // Browser gibt nur eine Kamera frei
    this.ownStops = new WeakSet(); // von der App selbst beendete Kameraspuren (kein Zeichen für die Ein-Kamera-Grenze)
    this.devices = [];
    this.unlocked = false; // Kameraerlaubnis schon einmal eingeholt (siehe prepare)
    this.root = null;
    this.deviceTimer = null;
    this.retryTimer = null;
    if (this.md?.addEventListener) this.md.addEventListener('devicechange', () => this.onDeviceChange());
  }

  /** Timer beenden (Seite verlassen, Tests). */
  destroy() {
    this.destroyed = true;
    clearTimeout(this.deviceTimer); clearTimeout(this.retryTimer);
    this.retryTimer = null;
    for (const s of this.slots) { const r = this.run(s.id); try { r.node?.stop(); } catch { /* egal */ } }
  }

  persist() { this.store.set('usbCams', { slots: this.slots.map((s) => ({ ...s })) }); }
  calibKey(slot) { return `usb.${slot.id}`; }
  /** Laufzeitdaten eines Platzes. startNo zählt Starts und Stopps: daran erkennt ein Start, dass er überholt wurde. */
  run(id) { if (!this.rt.has(id)) this.rt.set(id, { node: null, state: 'off', msg: '', tile: null, startNo: 0 }); return this.rt.get(id); }
  slot(id) { return this.slots.find((s) => s.id === id); }
  slotByCam(camId) { return this.slots.find((s) => this.h.camId(s) === camId); }

  async listDevices() {
    try { this.devices = (await this.md.enumerateDevices()).filter((d) => d.kind === 'videoinput').map((d) => ({ deviceId: d.deviceId, label: d.label || '' })); }
    catch { this.devices = []; }
    return this.devices;
  }

  /** Ohne Kameraerlaubnis nennt der Browser weder Kennung noch Namen der Kameras – Plätze lassen sich nicht zuordnen. */
  get namesHidden() { return this.devices.length > 0 && this.devices.every((d) => !d.deviceId || !d.label); }

  /** Darf ohne Rückfrage auf die Kamera zugegriffen werden? (nicht feststellbar → nein) */
  async allowed() {
    try { return (await this.win.navigator?.permissions?.query({ name: 'camera' }))?.state === 'granted'; } catch { return false; }
  }

  /**
   * Kameraliste holen. Sind die Namen noch verborgen (Safari: nach jedem Öffnen der Seite), einmal kurz eine
   * beliebige Kamera öffnen – sonst fände eine USB-Kamera nie ihren Platz, solange die Hauptkamera nicht lief.
   * Von selbst (auto) nur mit bereits erteilter Erlaubnis, sonst braucht es einen Tipp.
   * @returns {Promise<Error|null>} Hindernis (z. B. Erlaubnis verweigert) oder null
   */
  async prepare(auto) {
    await this.listDevices();
    if (!this.namesHidden || this.unlocked || this.anyRunning() || this.h.mainTrack?.()) return null;
    if (auto && !(await this.allowed())) return Object.assign(new Error('Tipp nötig'), { name: 'NotAllowedError' });
    try {
      const stream = await this.md.getUserMedia({ video: true, audio: false });
      this.unlocked = true;
      try { await this.listDevices(); } finally { stream.getTracks().forEach((t) => t.stop()); }
      return null;
    } catch (e) { return e; }
  }

  /** Kennungen, die schon in Benutzung sind (Hauptkamera, laufende und gerade startende Plätze außer exceptId). */
  reserved(exceptId = null) {
    const out = [this.h.mainDeviceId?.()];
    for (const s of this.slots) {
      if (s.id === exceptId) continue;
      const r = this.run(s.id);
      if (r.state === 'running') out.push(s.deviceId);
      else if (r.state === 'starting') out.push(r.pending);
    }
    return out.filter(Boolean);
  }

  liveTracks(exceptId) {
    const out = [];
    const main = this.h.mainTrack?.();
    if (main && main.readyState === 'live' && !main.muted) out.push(main);
    for (const s of this.slots) {
      if (s.id === exceptId) continue;
      const t = this.run(s.id).node?.track;
      if (t && t.readyState === 'live' && !t.muted) out.push(t);
    }
    return out;
  }

  // ---------------------------------------------------------------- Plätze
  add() {
    if (this.slots.length >= MAX_SLOTS) { this.h.toast(`Höchstens ${MAX_SLOTS} weitere Kameras`); return null; }
    const n = this.slots.length + 1;
    const slot = { id: newSlotId(), name: `USB-Kamera ${n}`, deviceId: '', label: '', labelIdx: 0, want: true };
    this.slots.push(slot);
    this.persist();
    this.render();
    return slot;
  }

  async remove(id) {
    const s = this.slot(id);
    if (!s) return;
    this.stop(id);
    this.slots = this.slots.filter((x) => x.id !== id);
    this.h.removeCalib?.(this.calibKey(s));
    this.rt.get(id)?.tile?.el.remove();
    this.rt.delete(id);
    this.persist();
    this.render();
  }

  rename(id, name) {
    const s = this.slot(id);
    if (!s) return;
    s.name = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 30) || s.name;
    this.persist();
    const r = this.run(id);
    if (r.state === 'running') this.h.register(s, r.node, { name: s.name });
    this.render();
  }

  async setDevice(id, deviceId) {
    const s = this.slot(id);
    if (!s) return;
    const d = this.devices.find((x) => x.deviceId === deviceId);
    s.deviceId = deviceId; s.label = d?.label || ''; s.labelIdx = d ? this.devices.filter((x) => x.label === d.label).indexOf(d) : 0;
    this.persist();
    if (this.run(id).state === 'starting') this.stop(id, { user: false }); // Start der bisherigen Kamera abbrechen
    if (this.run(id).state === 'running' || s.want) await this.start(id);
  }

  // ---------------------------------------------------------------- Starten / Stoppen
  /** Mehrere Plätze gemeinsam starten (gemeinsame Zuordnung, damit gleiche Webcams nicht vertauscht werden). */
  async startMany(ids, { auto = false } = {}) {
    if (auto && this.suspended) return; // manueller Dartmodus: nichts startet von selbst
    const problem = await this.prepare(auto);
    const slots = ids.map((id) => this.slot(id)).filter((s) => s && !['running', 'starting'].includes(this.run(s.id).state));
    const marks = new Map(slots.map((s) => [s.id, this.run(s.id).startNo]));
    const assign = matchDevices(slots, this.devices, this.reserved());
    for (const s of slots) {
      if (this.suspended) break; // inzwischen in den manuellen Modus gewechselt
      // Inzwischen entfernt, gestoppt oder schon einzeln gestartet? Dann gilt diese spätere Entscheidung.
      if (this.slot(s.id) !== s || this.run(s.id).startNo !== marks.get(s.id)) continue;
      if (problem) this.fail(s, problem, auto);
      else await this.start(s.id, { auto, deviceId: assign.get(s.id) });
    }
  }

  async start(id, { auto = false, deviceId, force = false } = {}) {
    const s = this.slot(id);
    if (!s || (auto && this.suspended)) return false; // im manuellen Dartmodus startet nichts von selbst
    const r = this.run(id);
    if (r.state === 'starting') return false;
    // Gerät gibt nur eine Kamera gleichzeitig frei: nur blockieren, solange wirklich eine andere läuft.
    // Die Kamera wartet dann und startet, sobald der Platz frei wird (Umschalten A ↔ B).
    if (this.limit && !force && this.othersLive(id)) { r.state = 'limit'; r.msg = LIMIT_MSG; r.queued = true; this.render(); return false; }
    r.queued = false;
    s.want = true;
    // Während des Starts gestoppt, entfernt oder in den manuellen Modus gewechselt → dieser Start gilt nicht mehr
    const no = ++r.startNo;
    const stale = () => r.startNo !== no || this.slot(id) !== s;
    if (deviceId === undefined) {
      r.state = 'starting'; r.msg = ''; r.pending = null; this.render();
      const problem = await this.prepare(auto);
      if (stale()) return false;
      if (problem) return this.fail(s, problem, auto);
      deviceId = matchDevices([s], this.devices, this.reserved(id)).get(id);
    }
    if (!deviceId) {
      this.halt(s);
      r.state = 'waiting';
      r.msg = this.devices.length ? 'Keine freie Kamera gefunden – USB-Kamera anschließen oder im Auswahlfeld wählen.' : 'Keine Kamera gefunden.';
      this.persist(); this.render(); this.scheduleRetry();
      return false;
    }
    r.state = 'starting'; r.msg = ''; r.pending = deviceId; this.render();
    const before = force ? [] : this.liveTracks(id);
    try {
      if (!r.node) r.node = this.makeNode(s, this.root ? this.makeTile(s).video : null);
      const st = this.h.settings?.(s) || {};
      if (st.resolution) r.node.setResolution?.(st.resolution);
      this.noteStopped(r.node.track); // Neustart beendet die eigene bisherige Spur
      await r.node.start(deviceId, { allowFallback: false });
      if (stale()) return false;
      if (st.sensitivity) r.node.setSensitivity?.(st.sensitivity);
      const set = r.node.track?.getSettings?.() || {};
      const d = this.devices.find((x) => x.deviceId === (set.deviceId || deviceId));
      s.deviceId = set.deviceId || deviceId;
      s.label = r.node.track?.label || d?.label || s.label;
      const same = this.devices.filter((x) => x.label === s.label);
      s.labelIdx = Math.max(0, same.findIndex((x) => x.deviceId === s.deviceId));
      const calib = this.h.loadCalib(this.calibKey(s));
      r.node.setCalibration(calib?.points || null, calib?.ref || null, calib?.lens || null);
      r.state = 'running';
      this.persist();
      this.h.register(s, r.node, { name: s.name, calibrated: !!calib });
      this.startOverlay(id);
      this.render();
      // Hat das eine andere Kamera angehalten? Dann gibt der Browser nur eine Kamera gleichzeitig frei.
      if (before.length) {
        await new Promise((res) => setTimeout(res, this.ms.limit));
        if (stale()) return false;
        // Nur Spuren zählen, die noch laufen SOLLTEN: hat die App/der Nutzer eine Kamera in der Zwischenzeit
        // selbst gestoppt (schnelles Umschalten, „Alle trennen“), ist das KEIN Zeichen für eine Gerätegrenze.
        const hit = before.filter((t) => (t.readyState === 'ended' || t.muted) && !this.ownStops.has(t));
        if (hit.length) { await this.hitLimit(id, hit); return false; }
      }
      if (!calib && !auto) this.h.toast(`${s.name}: bitte kalibrieren`);
      return true;
    } catch (e) {
      return stale() ? false : this.fail(s, e, auto);
    }
  }

  /** Start fehlgeschlagen: Kamera freigeben, abmelden und verständlich melden. */
  fail(s, e, auto) {
    const r = this.run(s.id);
    this.halt(s);
    const name = e?.name || '';
    if (name === 'NotFoundError' || name === 'OverconstrainedError') { r.state = 'waiting'; r.msg = 'Kamera nicht angeschlossen.'; this.scheduleRetry(); }
    else if (name === 'NotAllowedError') {
      r.state = 'error';
      r.msg = auto ? 'Zum Fortsetzen „Alle Kameras starten“ tippen (der Browser verlangt einen Tipp).' : 'Kamerazugriff nicht erlaubt.';
      if (auto) this.h.needsTap?.();
    }
    else if (name === 'NotReadableError' || name === 'AbortError') { r.state = 'error'; r.msg = 'Kamera ist belegt oder nicht lesbar (andere App? zu wenig USB-Bandbreite?).'; }
    else { r.state = 'error'; r.msg = e?.message || String(e); }
    this.persist();
    this.render();
    return false;
  }

  /** Kamera dieses Platzes anhalten und bei der Auswertung abmelden. own: die App stoppt sie selbst (siehe noteStopped). */
  halt(s, own = true) {
    const r = this.run(s.id);
    r.startNo++; // ein noch laufender Start gilt nicht mehr
    r.pending = null;
    if (r.loop) this.win.cancelAnimationFrame?.(r.loop);
    r.loop = null;
    if (own) this.noteStopped(r.node?.track);
    try { r.node?.stop(); } catch { /* egal */ }
    this.h.unregister(s);
  }

  /** Die neue Kamera hat eine laufende angehalten: neue wieder aus, die angehaltene wieder an. */
  async hitLimit(id, hitTracks = []) {
    this.limit = true;
    const s = this.slot(id);
    this.stop(id, { user: false });
    if (s) s.want = false;
    const r = this.run(id);
    r.state = 'limit'; r.msg = LIMIT_MSG;
    this.persist();
    this.h.toast(LIMIT_MSG, 8000);
    this.h.onLimit?.();
    this.render();
    // Eine angehaltene Kamera wieder starten – nur eine, mehr gibt der Browser ja nicht frei.
    // (War es die Hauptkamera, startet die App sie selbst neu.)
    const mainHit = hitTracks.includes(this.h.mainTrack?.());
    const victim = mainHit ? null : this.slots.find((v) => v.id !== id && v.want && this.run(v.id).state !== 'running' && hitTracks.includes(this.run(v.id).node?.track));
    if (victim) await this.start(victim.id, { auto: true, deviceId: victim.deviceId, force: true });
    for (const v of this.slots) {
      const rv = this.run(v.id);
      if (v !== victim && v.id !== id && rv.state === 'waiting') { rv.state = 'limit'; rv.msg = LIMIT_MSG; }
    }
    this.render();
  }

  /** Die App beendet diese Spur selbst (auch die Kamera des Geräts) → nicht als Ein-Kamera-Grenze deuten. */
  noteStopped(track) { if (track) this.ownStops.add(track); }

  /** Läuft gerade eine andere Kamera an diesem Gerät (USB-Platz oder Kamera des Geräts)? */
  othersLive(id) {
    return this.slots.some((v) => v.id !== id && ['running', 'starting'].includes(this.run(v.id).state)) || !!this.h.mainTrack?.();
  }

  /** Platz frei geworden: eine Kamera, die wegen der Ein-Kamera-Grenze wartet, jetzt starten. */
  startQueued(freedId) {
    const q = this.slots.find((v) => v.id !== freedId && this.run(v.id).queued);
    if (!q) return;
    this.run(q.id).queued = false;
    Promise.resolve().then(() => this.start(q.id, { auto: true })).catch(() => {});
  }

  stop(id, { user = true } = {}) {
    const s = this.slot(id);
    if (!s) return;
    const r = this.run(id);
    const wasLive = ['running', 'starting'].includes(r.state);
    r.queued = false;
    this.halt(s);
    if (user) s.want = false;
    r.state = 'off'; r.msg = '';
    if (user) this.persist();
    this.render();
    if (user && wasLive && this.limit) this.startQueued(id);
  }

  /** Kamerabild ist weg (Hub abgezogen, Kamera aus, iPad abgesteckt) → Platz wartet und startet von selbst wieder. */
  onEnded(camId) {
    const s = this.slotByCam(camId);
    if (!s) return false;
    const r = this.run(s.id);
    this.halt(s, false);
    r.state = 'waiting'; r.msg = 'Kamera getrennt – startet automatisch wieder, sobald sie angeschlossen ist.';
    this.render();
    this.scheduleRetry();
    return true;
  }

  onDeviceChange() {
    clearTimeout(this.deviceTimer);
    if (this.destroyed) return;
    this.deviceTimer = setTimeout(async () => {
      await this.listDevices();
      const want = this.slots.filter((s) => s.want && ['waiting', 'error'].includes(this.run(s.id).state));
      if (want.length && this.visible()) await this.startMany(want.map((s) => s.id), { auto: true });
      else this.render();
    }, this.ms.device);
  }

  visible() { return this.win.document?.visibilityState !== 'hidden'; }

  /** Solange ein Platz wartet: alle 5 s nachsehen (falls der Browser kein devicechange meldet). */
  scheduleRetry() {
    if (this.retryTimer || this.destroyed) return;
    this.retryTimer = setTimeout(async () => {
      this.retryTimer = null;
      const waiting = this.slots.filter((s) => s.want && this.run(s.id).state === 'waiting');
      if (!waiting.length) return;
      if (this.visible()) await this.startMany(waiting.map((s) => s.id), { auto: true });
      if (this.slots.some((s) => s.want && this.run(s.id).state === 'waiting')) this.scheduleRetry();
    }, this.ms.retry);
  }

  /**
   * Manueller Dartmodus: alle laufenden Kameras anhalten, ohne die Auswahl („soll laufen“) zu vergessen.
   * Solange angehalten, startet nichts von selbst (Rückkehr in die App, Hub angesteckt, Wiederholung).
   */
  suspend() {
    this.suspended = true;
    clearTimeout(this.retryTimer); this.retryTimer = null;
    clearTimeout(this.deviceTimer);
    for (const s of this.slots) this.stop(s.id, { user: false }); // auch „aus“: bricht einen gerade geplanten Start ab
  }

  /** Zurück in den Kameramodus: gewünschte Kameras wieder starten. */
  resume() {
    this.suspended = false;
    this.revive();
  }

  /** Nach dem Zurückkehren in die App: gewünschte Kameras wieder starten. */
  revive() {
    const ids = this.slots.filter((s) => s.want && this.run(s.id).state !== 'running').map((s) => s.id);
    if (ids.length) this.startMany(ids, { auto: true });
  }

  /** „Alle Kameras starten“ (mit Tipp – erlaubt dem Browser den Kamerazugriff). */
  startAll() {
    this.limit = false;
    return this.startMany(this.slots.map((s) => s.id));
  }

  anyRunning() { return this.slots.some((s) => this.run(s.id).state === 'running'); }
  nodes() { return this.slots.map((s) => this.run(s.id)).filter((r) => r.state === 'running' && r.node).map((r) => r.node); }
  streams() {
    return this.slots.filter((s) => this.run(s.id).state === 'running' && this.run(s.id).node?.stream)
      .map((s) => ({ id: this.h.camId(s), label: s.name, stream: this.run(s.id).node.stream, primary: false }));
  }
  resetReference() { for (const n of this.nodes()) n.resetReference(); }
  applySettings({ sensitivity, resolution }) { for (const n of this.nodes()) { if (sensitivity) n.setSensitivity(sensitivity); if (resolution) n.setResolution(resolution); } }

  async calibrate(id) {
    const s = this.slot(id), r = this.run(id);
    if (!s || r.state !== 'running') return;
    const res = await this.h.calibrate(r.node);
    if (!res?.points || this.slot(id) !== s) return; // abgebrochen oder Kamera inzwischen entfernt
    this.h.saveCalib(this.calibKey(s), { points: res.points, lens: res.lens || null, at: Date.now(), size: r.node.vw ? { w: r.node.vw, h: r.node.vh } : null });
    // Inzwischen getrennt? Dann nicht wieder anmelden – die Kalibrierung wird beim nächsten Start geladen.
    if (r.state === 'running') {
      r.node.setCalibration(res.points, null, res.lens || null);
      this.h.register(s, r.node, { calibrated: true, moved: false });
    }
    this.h.toast(`${s.name}: Kalibrierung gespeichert`);
    this.render();
  }

  /** Fokus/Belichtung/Weißabgleich sperren – Webcams mit Autofokus stellen sonst auf den Dart scharf. */
  async lock(id) {
    const s = this.slot(id), r = this.run(id);
    if (!s || r.state !== 'running' || !r.node?.lockCameraSettings) return [];
    const locked = await r.node.lockCameraSettings();
    const names = { exposureMode: 'Belichtung', whiteBalanceMode: 'Weißabgleich', focusMode: 'Fokus' };
    this.h.toast(locked.length ? `${s.name}: gesperrt – ${locked.map((k) => names[k] || k).join(', ')}` : `${s.name}: Diese Kamera/dieser Browser erlaubt kein Sperren – Helligkeitsausgleich ist aktiv`, 4000);
    return locked;
  }

  /** Bild der leeren Scheibe nach der Kalibrierung (für „Kamera verschoben“) zur Kalibrierung legen. */
  calibRef(camId, image) {
    const s = this.slotByCam(camId);
    if (!s) return false;
    const rec = this.h.loadCalib(this.calibKey(s));
    if (rec) this.h.saveCalib(this.calibKey(s), { ...rec, ref: image });
    return true;
  }

  startOverlay(id) {
    const r = this.run(id);
    if (r.loop) this.win.cancelAnimationFrame?.(r.loop);
    if (!r.tile || typeof requestAnimationFrame !== 'function') return;
    const tick = () => {
      if (r.state !== 'running' || !r.tile) { r.loop = null; return; }
      this.h.drawOverlay(r.tile.canvas, r.tile.video, r.node);
      r.loop = requestAnimationFrame(tick);
    };
    r.loop = requestAnimationFrame(tick);
  }

  // ---------------------------------------------------------------- Oberfläche
  mount(root) {
    this.root = root;
    root.innerHTML = `
      <div class="usb-head">
        <strong>Weitere Kameras an diesem Gerät</strong>
        <div class="row wrap">
          <button class="btn small" data-usb="add">+ Kamera hinzufügen</button>
          <button class="btn small ghost" data-usb="startAll">Alle Kameras starten</button>
        </div>
      </div>
      <p class="muted small">USB-Webcams oder Actioncams (Webcam-Modus oder HDMI-Capture-Stick) am USB-Hub. Jede Kamera erkennt selbst und wird einzeln kalibriert; alle Treffer laufen zusammen in die Auswertung. Hub abgezogen → die Kameras warten und starten beim Wiederanstecken von selbst.</p>
      <p class="small usb-limit" hidden></p>
      <div class="usb-grid"></div>`;
    root.addEventListener('click', (e) => this.onClick(e));
    root.addEventListener('change', (e) => this.onChangeEv(e));
    this.listDevices().then(() => this.render());
    this.render();
  }

  makeTile(s) {
    const r = this.run(s.id);
    if (r.tile) return r.tile;
    const el = document.createElement('div');
    el.className = 'usb-cam';
    el.dataset.id = s.id;
    el.innerHTML = `<div class="usb-cam-head"><i></i><b></b><span class="usb-state"></span></div>
      <div class="video-box"><video playsinline muted autoplay></video><canvas></canvas><span class="video-hint">Kamera aus</span></div>
      <p class="small usb-msg"></p>
      <div class="row wrap">
        <select aria-label="Kamera wählen"></select>
        <button class="btn small" data-usb="toggle"></button>
        <button class="btn small" data-usb="calib">Kalibrieren</button>
        <button class="btn small ghost" data-usb="lock" title="Fokus, Belichtung und Weißabgleich festhalten (bei leerer Scheibe)">Fokus sperren</button>
      </div>
      <details class="usb-more"><summary>Name, Entfernen</summary>
        <div class="row"><input maxlength="30" aria-label="Name der Kamera"><button class="btn small ghost" data-usb="rename">Speichern</button></div>
        <button class="btn small danger" data-usb="remove">Kamera entfernen</button>
      </details>`;
    this.root?.querySelector('.usb-grid')?.appendChild(el);
    r.tile = { el, video: el.querySelector('video'), canvas: el.querySelector('canvas'), hint: el.querySelector('.video-hint') };
    return r.tile;
  }

  render() {
    if (!this.root) return;
    const lim = this.root.querySelector('.usb-limit');
    lim.hidden = !this.limit; lim.textContent = this.limit ? LIMIT_MSG : '';
    const mainId = this.h.mainDeviceId?.();
    for (const s of this.slots) {
      const r = this.run(s.id);
      const t = this.makeTile(s);
      const camId = this.h.camId(s);
      t.el.querySelector('i').style.borderColor = this.h.color?.(camId) || '#888';
      t.el.querySelector('b').textContent = s.name;
      const calibrated = r.state === 'running' && !!r.node?.H;
      t.el.querySelector('.usb-state').textContent = `${STATE_TEXT[r.state] || r.state}${r.state === 'running' ? (calibrated ? ' · kalibriert' : ' · nicht kalibriert') : ''}`;
      t.el.querySelector('.usb-state').className = `usb-state st-${r.state}`;
      t.el.querySelector('.usb-msg').textContent = r.msg || '';
      t.hint.hidden = r.state === 'running';
      t.hint.textContent = r.state === 'waiting' ? 'Wartet auf die Kamera …' : r.state === 'starting' ? 'Startet …' : 'Kamera aus';
      t.el.querySelector('[data-usb="toggle"]').textContent = r.state === 'running' ? 'Stoppen' : 'Starten';
      t.el.querySelector('[data-usb="toggle"]').disabled = r.state === 'starting';
      t.el.querySelector('[data-usb="calib"]').disabled = r.state !== 'running';
      t.el.querySelector('[data-usb="lock"]').disabled = r.state !== 'running';
      const inp = t.el.querySelector('input');
      if (document.activeElement !== inp) inp.value = s.name;
      const sel = t.el.querySelector('select');
      if (document.activeElement !== sel) {
        const busy = new Set(this.reserved(s.id));
        const opts = this.devices.map((d, i) => {
          const name = d.label || `Kamera ${i + 1}`;
          const tag = d.deviceId === mainId ? ' (Hauptkamera)' : busy.has(d.deviceId) ? ' (belegt)' : isBuiltin(d.label) ? ' (eingebaut)' : '';
          return `<option value="${esc(d.deviceId)}" ${d.deviceId === s.deviceId ? 'selected' : ''} ${busy.has(d.deviceId) && d.deviceId !== s.deviceId ? 'disabled' : ''}>${esc(name + tag)}</option>`;
        });
        if (!s.deviceId || !this.devices.some((d) => d.deviceId === s.deviceId)) opts.unshift(`<option value="" selected>${s.label ? esc(`${s.label} (nicht angeschlossen)`) : '– automatisch –'}</option>`);
        sel.innerHTML = opts.join('');
      }
    }
    // entfernte Plätze
    for (const el of [...this.root.querySelectorAll('.usb-cam')]) if (!this.slot(el.dataset.id)) el.remove();
    this.root.querySelector('[data-usb="startAll"]').hidden = !this.slots.length;
  }

  async onClick(e) {
    const b = e.target.closest('[data-usb]');
    if (!b) return;
    const act = b.dataset.usb;
    const id = b.closest('.usb-cam')?.dataset.id;
    try {
      if (act === 'add') { const s = this.add(); if (s) await this.start(s.id); }
      else if (act === 'startAll') { this.h.startMain?.(); await this.startAll(); }
      else if (act === 'toggle') { if (this.run(id).state === 'running') this.stop(id); else { this.limit = false; await this.start(id); } }
      else if (act === 'calib') await this.calibrate(id);
      else if (act === 'lock') await this.lock(id);
      else if (act === 'rename') this.rename(id, b.closest('.usb-cam').querySelector('input').value);
      else if (act === 'remove') { if (confirm('Kamera entfernen? Ihre Kalibrierung wird gelöscht.')) await this.remove(id); }
    } catch (err) {
      this.h.toast(`Kamera: ${err?.message || err}`, 4000);
    }
  }

  async onChangeEv(e) {
    const sel = e.target.closest('.usb-cam select');
    if (!sel) return;
    const id = sel.closest('.usb-cam').dataset.id;
    if (sel.value) await this.setDevice(id, sel.value);
  }
}
