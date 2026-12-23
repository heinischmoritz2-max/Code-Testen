// Bluetooth-Backends mit gleicher Schnittstelle:
//   availability() → {ok, reason}
//   request(kind) → Gerätegriff {id, name, services}     (öffnet die Geräteauswahl – nur nach Antippen)
//   known() → bereits erlaubte Gerätegriffe (für Wiederverbinden ohne neue Auswahl, falls unterstützt)
//   connect(handle, onDisconnect) → link {read, write, notify, disconnect}
//   forget(handle)
//
// 1. WebBluetoothBackend: navigator.bluetooth (Chrome/Edge auf Android, Windows, macOS, ChromeOS; auf iOS nur in
//    Browsern mit eigenem Web-Bluetooth wie Bluefy). Safari (iPad/iPhone) hat kein Web Bluetooth.
// 2. NativeBridgeBackend: für eine spätere native iPad-/iPhone-Hülle (WKWebView + CoreBluetooth). Die App schickt
//    JSON-Nachrichten an window.webkit.messageHandlers.dartkammBle; die Hülle antwortet über
//    window.dartkammBle.receive({...}) und meldet Ereignisse über window.dartkammBle.event({...}).
//    Protokoll: docs/BLUETOOTH.md. Diese Hülle gibt es noch nicht – ohne sie bleibt das Backend inaktiv.

import { GOPRO } from './gopro.js';
import { STD } from './standard.js';

const u8 = (dv) => new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength).slice();

/** Was für eine Geräteauswahl je Suchart angefragt wird – nur die Dienste, die wir wirklich brauchen. */
export function requestOptions(kind) {
  if (kind === 'gopro') {
    return { filters: [{ services: [GOPRO.service] }, { namePrefix: 'GoPro ' }], optionalServices: [GOPRO.service, STD.battery, STD.deviceInfo] };
  }
  // anderes Zubehör: Auswahl aller Geräte im Browser-Dialog; die App erfährt nur vom ausgewählten Gerät
  return { acceptAllDevices: true, optionalServices: [STD.battery, STD.deviceInfo] };
}

/** Fehler einer Bluetooth-Operation einordnen (Meldungen der Browser sind nicht genormt – nur Name und Stichworte). */
export function classifyError(e) {
  const name = e?.name || '', msg = String(e?.message || e || '').toLowerCase();
  if (e?.code === 'lost') return 'lost';
  if (e?.code === 'timeout' || /timeout|timed out/.test(msg)) return 'timeout';
  if (name === 'NotFoundError' && /adapter|not available|unavailable|bluetooth is (off|disabled)/.test(msg)) return 'unavailable';
  if (name === 'NotFoundError' || name === 'AbortError' || /cancel/.test(msg)) return 'cancelled';
  if (/encrypt|authenticat|authoriz|insufficient|bond|pair/.test(msg)) return 'pairing';
  if (name === 'SecurityError' || name === 'NotAllowedError') return 'denied';
  if (name === 'NetworkError' || /connection|disconnected|out of range|gatt server is disconnected/.test(msg)) return 'network';
  if (name === 'NotSupportedError') return 'unsupported';
  return 'error';
}

export class WebBluetoothBackend {
  static detect(nav = globalThis.navigator) { return nav?.bluetooth ? new WebBluetoothBackend(nav.bluetooth) : null; }
  constructor(bt) {
    this.bt = bt;
    this.name = 'Web Bluetooth';
    this.devices = new Map(); // id → BluetoothDevice (nur ausgewählte/erlaubte)
    this.listening = new WeakSet();
  }

  async availability() {
    try { return (this.bt.getAvailability ? await this.bt.getAvailability() : true) ? { ok: true } : { ok: false, reason: 'adapter' }; }
    catch { return { ok: true }; }
  }

  handle(dev) { this.devices.set(dev.id, dev); return { id: dev.id, name: dev.name || '', services: [] }; }

  async request(kind) { return this.handle(await this.bt.requestDevice(requestOptions(kind))); }

  async known() {
    if (!this.bt.getDevices) return [];
    try { return (await this.bt.getDevices()).map((d) => this.handle(d)); } catch { return []; }
  }

  /** Wartet (falls vom Browser unterstützt) auf ein Lebenszeichen des Geräts, bevor verbunden wird – spart Fehlversuche. */
  async seen(handle, ms = 5000) {
    const dev = this.devices.get(handle.id);
    if (!dev?.watchAdvertisements) return { supported: false };
    const ac = new AbortController();
    try {
      const got = new Promise((resolve) => dev.addEventListener('advertisementreceived', (e) => resolve({ supported: true, inRange: true, rssi: e.rssi ?? null }), { once: true }));
      await dev.watchAdvertisements({ signal: ac.signal });
      return await Promise.race([got, new Promise((r) => setTimeout(() => r({ supported: true, inRange: false }), ms))]);
    } catch { return { supported: false }; } finally { ac.abort(); }
  }

  async connect(handle, onDisconnect) {
    const dev = this.devices.get(handle.id);
    if (!dev) throw Object.assign(new Error('Gerät nicht mehr erlaubt'), { name: 'NotFoundError' });
    if (!this.listening.has(dev)) {
      dev.addEventListener('gattserverdisconnected', () => dev.__onDisc?.());
      this.listening.add(dev);
    }
    dev.__onDisc = onDisconnect;
    const server = await dev.gatt.connect();
    const chars = new Map();
    const ch = (svc, c) => {
      const k = `${svc}|${c}`;
      if (!chars.has(k)) {
        const p = server.getPrimaryService(svc).then((s) => s.getCharacteristic(c));
        p.catch(() => chars.delete(k)); // einen Fehlschlag nicht merken – beim nächsten Mal neu fragen
        chars.set(k, p);
      }
      return chars.get(k);
    };
    return {
      async read(svc, c) { return u8(await (await ch(svc, c)).readValue()); },
      async write(svc, c, data) { const x = await ch(svc, c); return x.writeValueWithResponse ? x.writeValueWithResponse(data) : x.writeValue(data); },
      async notify(svc, c, cb) {
        const x = await ch(svc, c);
        x.addEventListener('characteristicvaluechanged', (e) => cb(u8(e.target.value)));
        await x.startNotifications();
      },
      disconnect() { dev.__onDisc = null; try { dev.gatt.disconnect(); } catch { /* schon getrennt */ } },
    };
  }

  async forget(handle) {
    const dev = this.devices.get(handle.id);
    this.devices.delete(handle.id);
    try { if (dev?.gatt?.connected) dev.gatt.disconnect(); } catch { /* egal */ }
    try { await dev?.forget?.(); } catch { /* ältere Browser: Erlaubnis bleibt bis zum Zurücksetzen in den Website-Einstellungen */ }
  }
}

/** Brücke zu einer nativen Hülle (CoreBluetooth). Nur aktiv, wenn die Hülle window.webkit.messageHandlers.dartkammBle bereitstellt. */
export class NativeBridgeBackend {
  static detect(win = globalThis) {
    const h = win?.webkit?.messageHandlers?.dartkammBle;
    return h ? new NativeBridgeBackend(h, win) : null;
  }
  constructor(handler, win, { timeoutMs = 15000 } = {}) {
    this.h = handler;
    this.win = win;
    this.name = 'CoreBluetooth (native App)';
    this.timeoutMs = timeoutMs;
    this.seq = 0;
    this.wait = new Map();
    this.notifyCbs = new Map(); // deviceId|svc|ch → cb
    this.discCbs = new Map(); // deviceId → cb
    win.dartkammBle = {
      receive: (m) => { const w = this.wait.get(m.id); if (!w) return; this.wait.delete(m.id); clearTimeout(w.t); m.ok ? w.resolve(m.result) : w.reject(Object.assign(new Error(m.error?.message || 'Fehler'), { name: m.error?.name || 'Error', code: m.error?.code })); },
      event: (e) => {
        if (e.type === 'notify') this.notifyCbs.get(`${e.deviceId}|${e.service}|${e.characteristic}`)?.(Uint8Array.from(e.data || []));
        if (e.type === 'disconnected') this.discCbs.get(e.deviceId)?.();
      },
    };
  }
  call(op, args = {}) {
    const id = `n${++this.seq}`;
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { this.wait.delete(id); reject(Object.assign(new Error('timeout'), { code: 'timeout' })); }, this.timeoutMs);
      this.wait.set(id, { resolve, reject, t });
      this.h.postMessage({ id, op, ...args });
    });
  }
  async availability() { try { const r = await this.call('availability'); return r?.ok ? { ok: true } : { ok: false, reason: r?.reason || 'adapter' }; } catch { return { ok: false, reason: 'adapter' }; } }
  async request(kind) { const o = requestOptions(kind); return this.call('request', { kind, services: o.optionalServices, namePrefix: kind === 'gopro' ? 'GoPro ' : null }); }
  async known() { try { return (await this.call('known')) || []; } catch { return []; } }
  async connect(handle, onDisconnect) {
    this.discCbs.set(handle.id, onDisconnect);
    await this.call('connect', { deviceId: handle.id });
    const id = handle.id, self = this;
    return {
      async read(service, characteristic) { return Uint8Array.from((await self.call('read', { deviceId: id, service, characteristic })) || []); },
      async write(service, characteristic, data) { return self.call('write', { deviceId: id, service, characteristic, data: Array.from(data), withResponse: true }); },
      async notify(service, characteristic, cb) { self.notifyCbs.set(`${id}|${service}|${characteristic}`, cb); return self.call('notify', { deviceId: id, service, characteristic }); },
      disconnect() { self.discCbs.delete(id); self.call('disconnect', { deviceId: id }).catch(() => {}); },
    };
  }
  async forget(handle) { this.discCbs.delete(handle.id); try { await this.call('forget', { deviceId: handle.id }); } catch { /* egal */ } }
}

/** Bestes verfügbares Backend oder null (dann: „Nicht unterstützt“, Tasten/Fußpedale gehen trotzdem). */
export function detectBackend(win = globalThis) {
  return NativeBridgeBackend.detect(win) || WebBluetoothBackend.detect(win?.navigator);
}
