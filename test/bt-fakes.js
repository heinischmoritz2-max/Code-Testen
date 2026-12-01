// Testhilfen für die Bluetooth-Schicht: steuerbare Uhr, nachgebaute GoPro (Open-GoPro-Protokoll), Fake-Backend,
// Fake-navigator.bluetooth. Keine echte Hardware – das Protokoll folgt den offiziellen Open-GoPro-Beispielen.
import { GOPRO, Reassembler, packetize, CMD, QUERY, STATUS_ID, SETTING_ID } from '../js/bt/gopro.js';
import { STD } from '../js/bt/standard.js';

export class FakeTimers {
  constructor() { this.t = 0; this.q = []; this.id = 0; }
  setTimeout(fn, ms = 0) { const id = ++this.id; this.q.push({ id, at: this.t + ms, fn }); return id; }
  clearTimeout(id) { this.q = this.q.filter((x) => x.id !== id); }
  setInterval(fn, ms) { const id = ++this.id; const tick = () => { fn(); const e = { id, at: this.t + ms, fn: tick, iv: true }; this.q.push(e); }; this.q.push({ id, at: this.t + ms, fn: tick, iv: true }); return id; }
  clearInterval(id) { this.clearTimeout(id); }
  async advance(ms) {
    await flush(); // erst alles anstehende laufen lassen (setzt evtl. neue Zeitgeber)
    const end = this.t + ms;
    for (;;) {
      this.q.sort((a, b) => a.at - b.at);
      const n = this.q[0];
      if (!n || n.at > end) break;
      this.q.shift();
      this.t = n.at;
      n.fn();
      await flush();
    }
    this.t = end;
    await flush();
  }
}
export const flush = async (n = 8) => { for (let i = 0; i < n; i++) await Promise.resolve(); await new Promise((r) => setImmediate(r)); };

/** Nachgebaute GoPro: antwortet wie in der Open-GoPro-Spezifikation beschrieben. */
export class FakeGoPro {
  constructor({ battery = 85, needsPairing = false, model = 'HERO12 Black', firmware = 'H23.01.02.32.00' } = {}) {
    this.battery = battery; this.encoding = 0; this.needsPairing = needsPairing; this.model = model; this.firmware = firmware;
    this.writes = []; // [char, payload]
    this.asm = {};
    this.subs = {};
    this.keepAlives = 0;
    this.silent = false; // keine Antworten (für Zeitüberschreitung)
    this.failWrites = false;
  }
  hwInfo() {
    const s = (t) => [t.length, ...[...t].map((c) => c.charCodeAt(0))];
    return [4, 0, 0, 0, 62, ...s(this.model), ...s('x'), ...s(this.firmware), ...s('C3501325000001'), ...s('GP25000001'), ...s('aabbccddeeff')];
  }
  status(ids) { const v = { [STATUS_ID.BATTERY_PERCENT]: this.battery, [STATUS_ID.ENCODING]: this.encoding, [STATUS_ID.BUSY]: 0, [STATUS_ID.READY]: 1 }; return ids.flatMap((id) => [id, 1, v[id] ?? 0]); }
  send(ch, msg) { for (const p of packetize(msg)) this.subs[ch]?.(p); }
  /** Statusänderung an der Kamera (z. B. Aufnahme per Knopf an der Kamera) → Push 0x93 */
  push(values) { if (values.encoding !== undefined) this.encoding = values.encoding; if (values.battery !== undefined) this.battery = values.battery; this.send(GOPRO.queryResp, [QUERY.STATUS_VAL_PUSH, 0, ...this.status([STATUS_ID.BATTERY_PERCENT, STATUS_ID.ENCODING])]); }
  link() {
    const cam = this;
    return {
      async notify(svc, ch, cb) {
        if (cam.needsPairing) throw Object.assign(new Error('GATT operation not authorized (insufficient encryption)'), { name: 'NotSupportedError' });
        cam.subs[ch] = cb;
      },
      async read(svc, ch) { if (svc === STD.battery) return Uint8Array.from([cam.battery]); throw Object.assign(new Error('No Services matching UUID found'), { name: 'NotFoundError' }); },
      async write(svc, ch, pkt) {
        if (cam.failWrites) throw Object.assign(new Error('GATT Server is disconnected.'), { name: 'NetworkError' });
        const a = (cam.asm[ch] ||= new Reassembler());
        const msg = a.push(pkt);
        if (!msg) return;
        cam.writes.push([ch, Array.from(msg)]);
        if (cam.silent) return;
        setTimeout(() => cam.answer(ch, Array.from(msg)), 1);
      },
      disconnect() { cam.disconnected = true; },
    };
  }
  answer(ch, m) {
    if (ch === GOPRO.command) {
      const id = m[0];
      if (id === CMD.GET_HW_INFO) return this.send(GOPRO.commandResp, [id, 0, ...this.hwInfo()]);
      if (id === CMD.SET_SHUTTER) { this.encoding = m[2]; this.send(GOPRO.commandResp, [id, 0]); return; }
      return this.send(GOPRO.commandResp, [id, 0]);
    }
    if (ch === GOPRO.setting) { if (m[0] === SETTING_ID.LED && m[2] === 66) this.keepAlives++; return this.send(GOPRO.settingResp, [m[0], 0]); }
    if (ch === GOPRO.query) { const [id, ...ids] = m; return this.send(GOPRO.queryResp, [id, 0, ...this.status(ids)]); }
  }
}

/** Backend-Schnittstelle wie js/bt/backends.js – mit nachgebauten Geräten. */
export class FakeBackend {
  constructor() {
    this.name = 'Fake';
    this.avail = { ok: true };
    this.devices = new Map(); // id → {handle, cam, inRange}
    this.nextPick = null; // id oder Error
    this.knownIds = [];
    this.connects = 0;
    this.forgotten = [];
    this.disc = new Map();
  }
  add(id, name, cam) { this.devices.set(id, { handle: { id, name, services: [] }, cam, inRange: true }); }
  async availability() { return this.avail; }
  async request() {
    const p = this.nextPick; this.nextPick = null;
    if (p instanceof Error) throw p;
    if (!p) throw Object.assign(new Error('User cancelled the requestDevice() chooser.'), { name: 'NotFoundError' });
    return this.devices.get(p).handle;
  }
  async known() { return this.knownIds.map((id) => this.devices.get(id).handle); }
  async connect(handle, onDisc) {
    this.connects++;
    const d = this.devices.get(handle.id);
    if (!d || !d.inRange) throw Object.assign(new Error('Connection attempt failed.'), { name: 'NetworkError' });
    this.disc.set(handle.id, onDisc);
    return d.cam.link();
  }
  drop(id) { this.disc.get(id)?.(); }
  async forget(handle) { this.forgotten.push(handle.id); }
}

/** Minimaler navigator.bluetooth (Web Bluetooth), der auf eine FakeGoPro abbildet – prüft den echten Adapter-Code. */
export function fakeNavigatorBluetooth(cam, { name = 'GoPro 1234', id = 'dev-1' } = {}) {
  const listeners = {};
  const link = cam.link();
  const charObj = (svc, uuid) => {
    const evs = [];
    const c = {
      uuid,
      value: null,
      addEventListener(t, fn) { if (t === 'characteristicvaluechanged') evs.push(fn); },
      async startNotifications() { await link.notify(svc, uuid, (bytes) => { c.value = new DataView(Uint8Array.from(bytes).buffer); evs.forEach((fn) => fn({ target: c })); }); return c; },
      async writeValueWithResponse(data) { return link.write(svc, uuid, new Uint8Array(data)); },
      async readValue() { const b = await link.read(svc, uuid); return new DataView(Uint8Array.from(b).buffer); },
    };
    return c;
  };
  const chars = new Map();
  const device = {
    id, name,
    gatt: {
      connected: false,
      async connect() { this.connected = true; return { async getPrimaryService(svc) { return { async getCharacteristic(u) { const k = `${svc}|${u}`; if (!chars.has(k)) chars.set(k, charObj(svc, u)); return chars.get(k); } }; } }; },
      disconnect() { this.connected = false; (listeners.gattserverdisconnected || []).forEach((f) => f()); },
    },
    addEventListener(t, fn) { (listeners[t] ||= []).push(fn); },
    async forget() { device.forgotten = true; },
  };
  const bt = {
    lastOptions: null,
    async getAvailability() { return true; },
    async requestDevice(opts) { bt.lastOptions = opts; return device; },
    async getDevices() { return [device]; },
  };
  return { bt, device };
}
