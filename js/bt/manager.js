// Bluetooth-Geräteverwaltung: Geräteliste, Verbindungszustände, Wiederverbinden, Befehle mit eindeutigen IDs.
//
// Grundsätze:
//   • Strikt getrennt vom Video: kein Import aus Kamera, Erkennung, Fusion oder Spiel. Die App bekommt nur
//     Ereignisse (onChange) und ruft Methoden auf. Jeder Fehler wird hier abgefangen – nichts wirft nach außen.
//   • Verbunden wird nur mit Geräten, die der Nutzer selbst ausgewählt hat. Kein Dauer-Scan, keine Liste fremder Geräte.
//   • Befehle tragen eine eindeutige ID: dieselbe ID wird höchstens einmal ausgeführt. Nach einem Verbindungsabbruch
//     wird nichts automatisch wiederholt – der Zustand wird nach dem Wiederverbinden neu abgefragt.

import { GoProDriver } from './gopro.js';
import { StandardDriver } from './standard.js';
import { classifyError } from './backends.js';
import { STATUS, CONN_TEXT, MSG, ROLES } from './strings.js';

export const DRIVERS = [GoProDriver, StandardDriver];
export const RECONNECT_DELAYS_MS = [1000, 2000, 4000, 8000, 15000, 30000, 30000, 30000, 30000, 30000];
const CMD_LOG_MAX = 200;
const CMD_LOG_MS = 10 * 60 * 1000;
let idSeq = 0;
export const newCommandId = (prefix = 'cmd') => `${prefix}-${Date.now().toString(36)}-${(++idSeq).toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

const DEFAULT_CONFIG = Object.freeze({ keepAlive: true, autoReconnect: true, autoRecord: false, videoCamId: '' });

export class BluetoothManager {
  /**
   * @param {object} o
   * @param {object|null} o.backend Backend (js/bt/backends.js) oder null, wenn der Browser kein Bluetooth anbietet
   * @param {{load:()=>any, save:(d:any)=>void}} [o.storage]
   * @param {object} [o.timers] setTimeout/clearTimeout/setInterval/clearInterval (für Tests ersetzbar)
   * @param {()=>boolean} [o.isHidden] Seite im Hintergrund? Dann wird nicht wiederverbunden (Akku).
   */
  constructor({ backend = null, storage = null, timers = globalThis, isHidden = () => false, now = () => Date.now() } = {}) {
    this.backend = backend;
    this.storage = storage;
    this.timers = timers;
    this.isHidden = isHidden;
    this.now = now;
    this.listeners = new Set();
    this.devices = new Map(); // id → gespeicherter Eintrag
    this.rt = new Map(); // id → Laufzeit {conn, battery, recording, ready, busy, error, rssi, driver, link, handle, attempts, timer, userDisconnect}
    this.cmdLog = new Map(); // Befehls-ID → {promise, at}
    this.scanning = false;
    this.available = { ok: !!backend, reason: backend ? null : 'browser' };
    this.message = '';
    let saved = null;
    try { saved = storage?.load?.(); } catch { saved = null; }
    for (const d of saved?.devices || []) {
      if (!d?.id || this.devices.has(d.id)) continue; // keine doppelten Einträge
      this.devices.set(d.id, { ...d, config: { ...DEFAULT_CONFIG, ...(d.config || {}) }, roles: Array.isArray(d.roles) ? d.roles.filter((r) => r !== 'video') : [] });
    }
  }

  // ---------------------------------------------------------------- Ereignisse / Speicher
  onChange(cb) { this.listeners.add(cb); return () => this.listeners.delete(cb); }
  changed() { for (const cb of this.listeners) { try { cb(this.snapshot()); } catch { /* Anzeige darf nie stören */ } } }
  persist() {
    try { this.storage?.save?.({ devices: [...this.devices.values()].map((d) => ({ ...d })) }); } catch { /* Speicher voll/privat: weiter ohne */ }
  }
  runtime(id) {
    if (!this.rt.has(id)) this.rt.set(id, { conn: 'disconnected', battery: null, recording: null, ready: null, busy: null, error: '', rssi: null, attempts: 0, features: null });
    return this.rt.get(id);
  }
  setConn(id, conn, error = undefined) {
    const r = this.runtime(id);
    r.conn = conn;
    if (error !== undefined) r.error = error;
    this.changed();
  }

  /** Alles, was die Oberfläche braucht – in deutschen Texten. */
  snapshot() {
    const list = [...this.devices.values()].map((d) => {
      const r = this.runtime(d.id);
      const features = r.features || d.features || [];
      const badges = [];
      if (features.includes('shutter')) badges.push(STATUS.control);
      if (d.kind === 'ble' && d.driver === 'gopro') badges.push(STATUS.videoSeparate);
      return {
        id: d.id, kind: d.kind, driver: d.driver || null,
        name: d.customName || d.name || 'Unbenanntes Gerät', advertisedName: d.name || '', customName: d.customName || '',
        model: d.model || null, firmware: d.firmware || null, serial: d.serial || null,
        roles: d.roles || [], config: { ...DEFAULT_CONFIG, ...(d.config || {}) }, features, keys: d.keys || {},
        conn: r.conn, statusText: CONN_TEXT[r.conn] || STATUS.disconnected,
        battery: r.battery, batteryText: Number.isFinite(r.battery) ? `${r.battery} %` : STATUS.noBattery,
        recording: r.recording, ready: r.ready, busy: r.busy, rssi: r.rssi,
        signalText: Number.isFinite(r.rssi) ? `${r.rssi} dBm` : (r.conn === 'connected' ? 'Signalstärke wird vom Browser nicht gemeldet' : '–'),
        error: r.error || '', badges, video: false, lastPressAt: r.lastPressAt || null,
        reconnecting: r.conn === 'lost' && !!r.timer,
      };
    });
    return {
      available: this.available, backend: this.backend?.name || null, scanning: this.scanning,
      scanText: this.scanning ? STATUS.scanning : '', message: this.message, devices: list,
    };
  }

  // ---------------------------------------------------------------- Start / Suche
  async init() {
    if (!this.backend) { this.available = { ok: false, reason: 'browser' }; this.changed(); return this.snapshot(); }
    try { this.available = await this.backend.availability(); } catch { this.available = { ok: false, reason: 'adapter' }; }
    if (!this.available.ok) this.message = MSG.adapterOff;
    this.changed();
    // Wiederverbinden mit erlaubten, gespeicherten Geräten – nur wenn der Browser die Erlaubnis behalten hat
    if (this.available.ok) {
      try {
        const known = await this.backend.known();
        for (const h of known) {
          const d = this.devices.get(h.id);
          if (!d) continue; // nur Geräte, die der Nutzer hier hinzugefügt hat
          const rt = this.runtime(h.id);
          rt.handle = h;
          // beim Start genau ein Versuch: Gerät aus → „Nicht verbunden“ (nicht „Verbindung verloren“)
          if (d.config?.autoReconnect) { rt.startup = true; this.scheduleReconnect(h.id, 0); }
        }
      } catch { /* ohne Wiederverbinden weiter */ }
    }
    return this.snapshot();
  }

  /** Geräteauswahl öffnen (nur nach Antippen aufrufen). kind: 'gopro' | 'other' */
  async search(kind = 'gopro') {
    if (!this.backend) { this.message = MSG.noWebBluetooth; this.changed(); return { ok: false, reason: 'browser' }; }
    if (this.scanning) return { ok: false, reason: 'busy' };
    this.scanning = true; this.message = STATUS.scanning; this.changed();
    let handle;
    try {
      handle = await this.backend.request(kind);
    } catch (e) {
      const c = classifyError(e);
      this.scanning = false;
      this.message = c === 'cancelled' ? MSG.cancelled : c === 'unavailable' ? MSG.adapterOff : c === 'denied' ? MSG.denied : `Suche fehlgeschlagen: ${e?.message || e}`;
      if (c === 'unavailable') this.available = { ok: false, reason: 'adapter' };
      this.changed();
      return { ok: false, reason: c };
    }
    this.scanning = false;
    const id = handle.id;
    const isNew = !this.devices.has(id);
    const prev = this.devices.get(id) || {};
    const drv = (kind === 'gopro' || GoProDriver.matches(handle)) ? 'gopro' : 'standard';
    this.devices.set(id, {
      roles: drv === 'gopro' ? ['control', 'status', 'shutter'] : ['sensor'], config: { ...DEFAULT_CONFIG }, addedAt: this.now(),
      ...prev, id, kind: 'ble', driver: prev.driver || drv, name: handle.name || prev.name || '',
    });
    this.persist();
    const rt = this.runtime(id);
    rt.handle = handle;
    this.message = isNew ? `${STATUS.found}: ${handle.name || 'Unbenanntes Gerät'}` : `${STATUS.found}: ${handle.name || 'Gerät'} (schon in der Liste)`;
    if (rt.conn !== 'connected') this.setConn(id, 'found');
    else this.changed();
    if (rt.conn !== 'connected') await this.connect(id);
    return { ok: true, id, isNew };
  }

  // ---------------------------------------------------------------- Verbinden / Trennen
  driverFor(d) { return d.driver === 'gopro' ? GoProDriver : StandardDriver; }

  async connect(id, { auto = false } = {}) {
    const d = this.devices.get(id);
    if (!d || d.kind !== 'ble') return { ok: false, reason: 'unknown' };
    if (!this.backend) { this.setConn(id, 'unsupported', MSG.noWebBluetooth); return { ok: false, reason: 'browser' }; }
    const rt = this.runtime(id);
    if (rt.conn === 'connected' || rt.connecting) return { ok: rt.conn === 'connected' };
    // Nummer des Versuchs: „Abbrechen“ und „Vergessen“ erhöhen sie – ein überholter Versuch ändert dann nichts mehr
    const no = rt.connectNo = (rt.connectNo || 0) + 1;
    const stale = () => rt.connectNo !== no;
    const check = () => { if (stale()) throw new Error('abgebrochen'); };
    let link = null, drv = null, gone = false;
    rt.connecting = true;
    rt.userDisconnect = false;
    if (!auto) this.cancelReconnect(id);
    this.setConn(id, 'connecting', '');
    try {
      if (!rt.handle) {
        const known = await this.backend.known();
        rt.handle = known.find((h) => h.id === id) || null;
        if (!rt.handle) throw Object.assign(new Error('Der Browser hat die Erlaubnis für dieses Gerät nicht behalten. Bitte erneut suchen und das Gerät auswählen.'), { name: 'PermissionLost' });
      }
      check();
      link = await this.backend.connect(rt.handle, () => {
        gone = true;
        if (stale()) return;
        if (rt.connecting) drv?.close(); // Abriss beim Einrichten: offene Anfragen beenden, den Rest macht dieser Versuch
        else this.onDisconnected(id);
      });
      check();
      rt.link = link;
      const Drv = this.driverFor(d);
      drv = new Drv(link, (u) => { if (!stale()) this.onUpdate(id, u); }, { keepAlive: d.config?.keepAlive !== false, timers: this.timers });
      rt.driver = drv;
      const meta = await drv.init();
      check();
      if (gone) throw Object.assign(new Error('Das Gerät hat die Verbindung wieder getrennt'), { code: 'lost' });
      Object.assign(d, { model: meta?.model || d.model || null, firmware: meta?.firmware || d.firmware || null, serial: meta?.serial || d.serial || null, features: drv.features, lastConnectedAt: this.now() });
      rt.features = drv.features;
      rt.attempts = 0;
      rt.connecting = false;
      this.persist();
      this.setConn(id, 'connected', '');
      return { ok: true };
    } catch (e) {
      try { drv?.close(); } catch { /* egal */ }
      // Nicht trennen, wenn schon ein neuerer Versuch dasselbe Gerät benutzt
      const cur = this.rt.get(id);
      const inUse = stale() && (cur?.connecting || cur?.conn === 'connected');
      if (!inUse) { try { link?.disconnect(); } catch { /* egal */ } }
      if (stale()) return { ok: false, reason: 'aborted' };
      rt.connecting = false;
      const c = classifyError(e);
      rt.driver = null; rt.link = null;
      if (c === 'pairing') { this.setConn(id, 'pairing', d.driver === 'gopro' ? MSG.pairingHintGoPro : MSG.pairingHint); return { ok: false, reason: c }; }
      if (e?.name === 'PermissionLost') { rt.handle = null; this.setConn(id, 'disconnected', e.message); return { ok: false, reason: 'permission' }; }
      if (c === 'denied') { this.setConn(id, 'disconnected', MSG.denied); return { ok: false, reason: c }; }
      if (c === 'unavailable') { this.available = { ok: false, reason: 'adapter' }; this.setConn(id, 'disconnected', MSG.adapterOff); return { ok: false, reason: c }; }
      // nicht in Reichweite / Verbindung abgelehnt: beim automatischen Versuch weiter „Verbindung verloren“ –
      // ebenso, wenn sie schon stand und beim Einrichten abriss (kommt beim ersten Koppeln vor)
      this.setConn(id, auto || gone ? 'lost' : 'disconnected', auto || gone ? '' : `Verbindung fehlgeschlagen: ${e?.message || e}`);
      if (gone && d.config?.autoReconnect !== false) this.scheduleReconnect(id);
      return { ok: false, reason: c };
    }
  }

  onUpdate(id, u) {
    const rt = this.runtime(id);
    for (const k of ['battery', 'recording', 'ready', 'busy']) if (u[k] !== undefined) rt[k] = u[k];
    if (u.info && this.devices.get(id)) {
      const d = this.devices.get(id);
      d.model = u.info.modelName || d.model; d.firmware = u.info.firmware || d.firmware; d.serial = u.info.serial || d.serial;
      this.persist();
    }
    this.changed();
  }

  /** Verbindung unerwartet weg (außer Reichweite, Kamera aus, Akku leer) → „Verbindung verloren“, später neu versuchen. */
  onDisconnected(id) {
    const rt = this.runtime(id);
    try { rt.driver?.close(); } catch { /* egal */ }
    rt.driver = null; rt.link = null;
    if (rt.userDisconnect || !this.devices.has(id)) return;
    this.setConn(id, 'lost', '');
    const d = this.devices.get(id);
    if (d.config?.autoReconnect !== false) this.scheduleReconnect(id);
  }

  scheduleReconnect(id, delay = null) {
    const rt = this.runtime(id);
    if (rt.timer) return;
    const n = rt.attempts || 0;
    if (n >= RECONNECT_DELAYS_MS.length) {
      rt.attempts = 0;
      this.setConn(id, rt.conn === 'connected' ? 'connected' : 'disconnected', 'Automatisches Wiederverbinden beendet – Gerät außer Reichweite oder ausgeschaltet. „Neu verbinden“ tippen.');
      return;
    }
    const no = rt.reconnectNo || 0;
    // inzwischen getrennt, vergessen, von Hand verbunden oder automatisches Wiederverbinden abgeschaltet
    const off = () => (rt.reconnectNo || 0) !== no || !this.devices.has(id) || rt.userDisconnect || rt.connecting || rt.conn === 'connected';
    rt.timer = this.timers.setTimeout(async () => {
      rt.timer = null;
      if (off()) return;
      if (this.isHidden()) { this.scheduleReconnect(id, 5000); return; } // im Hintergrund nicht funken
      rt.attempts = n + 1;
      const startup = rt.startup; rt.startup = false;
      const giveUpAtStart = () => { this.cancelReconnect(id); this.setConn(id, 'disconnected', 'Beim Start nicht erreichbar – „Verbinden“ tippen, sobald das Gerät eingeschaltet und in der Nähe ist.'); };
      if (this.backend?.seen && rt.handle) {
        const s = await this.backend.seen(rt.handle).catch(() => ({ supported: false }));
        if (off()) return;
        if (s.supported && !s.inRange) { if (startup) giveUpAtStart(); else { this.changed(); this.scheduleReconnect(id); } return; }
        if (Number.isFinite(s.rssi)) rt.rssi = s.rssi;
      }
      const res = await this.connect(id, { auto: true });
      if (res.reason === 'aborted') return; // vom Nutzer abgebrochen
      if (!res.ok && startup && rt.conn !== 'pairing') { giveUpAtStart(); return; }
      if (!res.ok && ['network', 'timeout', 'error', 'lost', 'cancelled'].includes(res.reason)) this.scheduleReconnect(id);
    }, delay ?? RECONNECT_DELAYS_MS[n]);
    this.changed();
  }

  cancelReconnect(id) {
    const rt = this.runtime(id);
    if (rt.timer) this.timers.clearTimeout(rt.timer);
    rt.timer = null;
    rt.attempts = 0;
    rt.reconnectNo = (rt.reconnectNo || 0) + 1; // auch einen gerade laufenden Versuch beenden
  }

  /** Vom Nutzer getrennt: kein automatisches Wiederverbinden. */
  disconnect(id) {
    const rt = this.runtime(id);
    rt.connectNo = (rt.connectNo || 0) + 1; // ein laufender Verbindungsversuch gilt nicht mehr
    rt.connecting = false;
    rt.userDisconnect = true;
    this.cancelReconnect(id);
    try { rt.driver?.close(); } catch { /* egal */ }
    try { rt.link?.disconnect(); } catch { /* egal */ }
    rt.driver = null; rt.link = null;
    this.setConn(id, 'disconnected', '');
  }

  async forget(id) {
    const d = this.devices.get(id);
    if (!d) return;
    this.disconnect(id);
    if (d.kind === 'ble' && this.backend) { try { await this.backend.forget(this.runtime(id).handle || { id }); } catch { /* egal */ } }
    this.devices.delete(id);
    this.rt.delete(id);
    this.persist();
    this.message = `„${d.customName || d.name || 'Gerät'}“ entfernt.`;
    this.changed();
  }

  // ---------------------------------------------------------------- Namen, Rollen, Einstellungen
  rename(id, name) {
    const d = this.devices.get(id);
    if (!d) return false;
    d.customName = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    this.persist(); this.changed();
    return true;
  }

  /** Rollen setzen. „video“ nur, wenn das Gerät wirklich ein Videobild über eine unterstützte Verbindung liefert. */
  setRoles(id, roles) {
    const d = this.devices.get(id);
    if (!d) return { ok: false };
    const valid = roles.filter((r) => ROLES[r]);
    const drv = this.runtime(id).driver;
    if (valid.includes('video') && !drv?.video) { this.message = MSG.videoRoleBlocked; this.changed(); return { ok: false, reason: 'video' }; }
    d.roles = [...new Set(valid)];
    this.persist(); this.changed();
    return { ok: true };
  }

  setConfig(id, patch) {
    const d = this.devices.get(id);
    if (!d) return false;
    d.config = { ...DEFAULT_CONFIG, ...(d.config || {}), ...patch };
    if (patch.keepAlive !== undefined && this.runtime(id).driver?.startKeepAlive) {
      const drv = this.runtime(id).driver;
      patch.keepAlive ? drv.startKeepAlive() : drv.stopKeepAlive();
    }
    if (patch.autoReconnect === false) this.cancelReconnect(id); // laufende Versuche sofort beenden
    this.persist(); this.changed();
    return true;
  }

  // ---------------------------------------------------------------- Befehle
  pruneLog() {
    const t = this.now();
    for (const [k, v] of this.cmdLog) if (t - v.at > CMD_LOG_MS) this.cmdLog.delete(k);
    while (this.cmdLog.size > CMD_LOG_MAX) this.cmdLog.delete(this.cmdLog.keys().next().value);
  }

  /**
   * Führt einen Kamera-Befehl aus. Dieselbe Befehls-ID wird höchstens einmal gesendet (zweiter Aufruf liefert das
   * erste Ergebnis mit duplicate: true). Nicht verbunden → nicht senden, nicht vormerken.
   * @returns {Promise<{ok:boolean, text:string, cmdId:string, duplicate?:boolean, reason?:string}>}
   */
  command(id, type, params = {}, { cmdId = newCommandId() } = {}) {
    this.pruneLog();
    const prev = this.cmdLog.get(cmdId);
    if (prev) return prev.promise.then((r) => ({ ...r, duplicate: true }));
    const run = (async () => {
      const rt = this.runtime(id);
      if (rt.conn !== 'connected' || !rt.driver) return { ok: false, text: MSG.notConnected, cmdId, reason: 'notConnected' };
      if (!(rt.features || []).includes(type) && type !== 'refreshStatus') return { ok: false, text: STATUS.unsupported, cmdId, reason: 'unsupported' };
      try {
        const r = await rt.driver.command(type, params);
        if (type === 'sleep' && r.ok) {
          // schlafende Kamera trennt Bluetooth – das ist gewollt, kein „Verbindung verloren“ mit Dauerversuchen
          this.disconnect(id);
          this.runtime(id).error = 'Kamera schläft. Zum Aufwecken eine Taste an der Kamera drücken, dann „Verbinden“.';
          this.changed();
        }
        return { ok: r.ok, text: r.ok ? 'Erledigt' : `Kamera meldet: ${r.text}`, cmdId };
      } catch (e) {
        const c = classifyError(e);
        if (c === 'lost' || c === 'network') return { ok: false, text: MSG.lostDuring, cmdId, reason: 'lost' };
        if (c === 'timeout') return { ok: false, text: MSG.timeout, cmdId, reason: 'timeout' };
        return { ok: false, text: `Befehl fehlgeschlagen: ${e?.message || e}`, cmdId, reason: c };
      }
    })();
    this.cmdLog.set(cmdId, { promise: run, at: this.now() });
    return run;
  }

  /** Alle verbundenen Geräte mit dieser Rolle und Funktion. */
  targets(role, feature) {
    return [...this.devices.values()].filter((d) => (d.roles || []).includes(role) && this.runtime(d.id).conn === 'connected' && (this.runtime(d.id).features || []).includes(feature));
  }

  /** Aufnahme auf allen Fernauslöser-Kameras umschalten – als Zielzustand je Kamera, mit gemeinsamer Auslöse-ID. */
  async toggleRecording(triggerId = newCommandId('toggle')) {
    const out = [];
    for (const d of this.targets('shutter', 'shutter')) {
      const on = !this.runtime(d.id).recording;
      out.push(await this.command(d.id, 'shutter', { on }, { cmdId: `${triggerId}:${d.id}` }));
    }
    return out;
  }

  async highlight(triggerId = newCommandId('hl')) {
    const out = [];
    for (const d of this.targets('shutter', 'highlight')) out.push(await this.command(d.id, 'highlight', {}, { cmdId: `${triggerId}:${d.id}` }));
    return out;
  }

  /** Spielbeginn/-ende: Aufnahme an/aus bei Kameras mit „Aufnahme mit dem Spiel“. Die Spiel-ID verhindert Doppelungen. */
  async matchEvent(kind, matchId) {
    const out = [];
    for (const d of this.targets('shutter', 'shutter')) {
      if (!d.config?.autoRecord) continue;
      out.push(await this.command(d.id, 'shutter', { on: kind === 'start' }, { cmdId: `match:${matchId}:${kind}:${d.id}` }));
    }
    return out;
  }

  // ---------------------------------------------------------------- Tasten / Fußpedale (Einträge; Logik in hid.js)
  addHid(name = 'Fußpedal') {
    const id = `hid-${newCommandId('p')}`;
    this.devices.set(id, { id, kind: 'hid', driver: null, name, customName: '', roles: ['button'], config: { ...DEFAULT_CONFIG, autoReconnect: false }, features: ['keys'], keys: {}, addedAt: this.now() });
    this.persist(); this.changed();
    return id;
  }

  setHidKey(id, code, action) {
    const d = this.devices.get(id);
    if (!d || d.kind !== 'hid') return { ok: false };
    // eine Taste gehört genau einem Gerät/einer Aktion
    for (const o of this.devices.values()) if (o.kind === 'hid' && o.keys?.[code]) delete o.keys[code];
    for (const k of Object.keys(d.keys || {})) if (d.keys[k] === action) delete d.keys[k];
    d.keys = { ...(d.keys || {}), [code]: action };
    this.persist(); this.changed();
    return { ok: true };
  }

  clearHidKey(id, code) {
    const d = this.devices.get(id);
    if (!d?.keys?.[code]) return;
    delete d.keys[code];
    this.persist(); this.changed();
  }

  /** Tastendruck eines HID-Geräts gesehen → gilt in dieser Sitzung als verbunden. */
  markPress(id) {
    const rt = this.runtime(id);
    rt.lastPressAt = this.now();
    if (rt.conn !== 'connected') rt.conn = 'connected';
    this.changed();
  }

  hidFor(code) {
    for (const d of this.devices.values()) if (d.kind === 'hid' && d.keys?.[code]) return { id: d.id, action: d.keys[code] };
    return null;
  }

  destroy() {
    for (const id of this.rt.keys()) { this.cancelReconnect(id); try { this.rt.get(id).driver?.close(); } catch { /* egal */ } }
    this.listeners.clear();
  }
}
