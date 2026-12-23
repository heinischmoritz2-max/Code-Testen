// Open GoPro über Bluetooth Low Energy (BLE): Steuerung, Status, Akku – kein Video.
//
// Grundlage ist die öffentliche Open-GoPro-Spezifikation (BLE, Version 2.0) und das offizielle Python-SDK/Tutorial
// von GoPro (github.com/gopro/OpenGoPro, demos/python/tutorial und sdk_wireless_camera_control):
//   • Dienst 0xFEA6 (wird beworben), Name „GoPro XXXX“ (letzte 4 Ziffern der Seriennummer)
//   • Merkmale auf Basis b5f9xxxx-aa8d-11e3-9046-0002a5d5c51b:
//       0072 Befehl (schreiben)          0073 Befehlsantwort (Benachrichtigung)
//       0074 Einstellung (schreiben)     0075 Einstellungsantwort (Benachrichtigung)
//       0076 Abfrage (schreiben)         0077 Abfrageantwort (Benachrichtigung)
//   • Alle Merkmale sind verschlüsselt → Kopplung (Bonding) mit der Kamera nötig.
//   • Pakete: 1. Byte ist der Kopf. Bit 7 = Fortsetzung. Sonst Bits 6–5 = Kopftyp:
//       00 allgemein (Bits 4–0 = Länge ≤ 31), 01 erweitert 13 Bit, 10 erweitert 16 Bit.
//     Antworten sind TLV: [ID, Status, Daten…]; Status 0 = Erfolg, 1 = Fehler, 2 = ungültiger Parameter.
//   • Befehle (an 0072): [ID, Länge, Parameter…], z. B. Aufnahme an = 01 01 01 (mit Kopf: 03 01 01 01).
//   • Abfragen (an 0076): 0x13 Statuswerte holen, 0x53 Statusänderungen abonnieren (Push mit ID 0x93).
//   • Statuswerte: 8 beschäftigt, 10 Aufnahme läuft, 70 Akku in %, 82 bereit.
//   • Wachhalten: Einstellung 91 (LED) auf 66 setzen – laut SDK alle 3 s, damit die BLE-Verbindung bestehen bleibt.
//
// Das Videobild der GoPro kommt nur über WLAN (Kamera-Hotspot/Heimnetz) oder USB – nie über Bluetooth.

export const GOPRO_BASE = (id) => `b5f9${id}-aa8d-11e3-9046-0002a5d5c51b`;
export const GOPRO = Object.freeze({
  service: '0000fea6-0000-1000-8000-00805f9b34fb',
  command: GOPRO_BASE('0072'),
  commandResp: GOPRO_BASE('0073'),
  setting: GOPRO_BASE('0074'),
  settingResp: GOPRO_BASE('0075'),
  query: GOPRO_BASE('0076'),
  queryResp: GOPRO_BASE('0077'),
  namePattern: /^GoPro [A-Z0-9]{4}$/,
});
export const CMD = Object.freeze({ SET_SHUTTER: 0x01, SET_PAIRING_COMPLETE: 0x03, POWER_DOWN: 0x04, SLEEP: 0x05, TAG_HILIGHT: 0x18, GET_HW_INFO: 0x3C });
export const QUERY = Object.freeze({ GET_STATUS_VAL: 0x13, REG_STATUS_VAL_UPDATE: 0x53, UNREG_STATUS_VAL_UPDATE: 0x73, STATUS_VAL_PUSH: 0x93 });
export const STATUS_ID = Object.freeze({ BUSY: 8, ENCODING: 10, BATTERY_PERCENT: 70, READY: 82 });
export const SETTING_ID = Object.freeze({ LED: 91 });
export const KEEP_ALIVE_VALUE = 66;
export const KEEP_ALIVE_MS = 3000;
export const RESULT = Object.freeze({ 0: 'Erfolg', 1: 'Fehler', 2: 'Ungültiger Parameter' });

/** Nutzdaten mit Kopf versehen und in BLE-Pakete (höchstens maxPacket Bytes) teilen. */
export function packetize(payload, maxPacket = 20) {
  const data = Uint8Array.from(payload);
  const len = data.length;
  let head;
  if (len < 32) head = [len];
  else if (len < 8192) head = [0x20 | (len >> 8), len & 0xff];
  else if (len < 65536) head = [0x40, len >> 8, len & 0xff];
  else throw new Error('Nachricht zu lang');
  const packets = [];
  let first = Uint8Array.from([...head, ...data.slice(0, maxPacket - head.length)]);
  packets.push(first);
  let pos = maxPacket - head.length;
  while (pos < len) {
    const chunk = data.slice(pos, pos + maxPacket - 1);
    packets.push(Uint8Array.from([0x80, ...chunk]));
    pos += maxPacket - 1;
  }
  return packets;
}

/**
 * Setzt eingehende Pakete wieder zusammen (wie Response.accumulate im offiziellen Tutorial).
 * push(bytes) liefert die vollständige Nachricht (Uint8Array) oder null, solange noch Teile fehlen.
 */
export class Reassembler {
  constructor() { this.buf = []; this.remaining = 0; }
  push(bytes) {
    const b = Array.from(bytes);
    if (!b.length) return null;
    if (b[0] & 0x80) {
      if (!this.buf.length && this.remaining === 0) return null; // Fortsetzung ohne Anfang → verwerfen
      b.shift();
    } else {
      this.buf = [];
      const type = (b[0] & 0x60) >> 5;
      if (type === 0) { this.remaining = b[0] & 0x1f; b.shift(); }
      else if (type === 1) { this.remaining = ((b[0] & 0x1f) << 8) + b[1]; b.splice(0, 2); }
      else if (type === 2) { this.remaining = (b[1] << 8) + b[2]; b.splice(0, 3); }
      else return null; // reserviert
    }
    this.buf.push(...b);
    this.remaining -= b.length;
    if (this.remaining <= 0) { const out = Uint8Array.from(this.buf); this.buf = []; this.remaining = 0; return out; }
    return null;
  }
}

/** Befehl [ID, Länge, Parameter…] bzw. ohne Parameter [ID]. */
export function buildCommand(id, params = null) {
  return params && params.length ? [id, params.length, ...params] : [id];
}
export const cmdShutter = (on) => buildCommand(CMD.SET_SHUTTER, [on ? 1 : 0]);
export const cmdHilight = () => buildCommand(CMD.TAG_HILIGHT);
export const cmdSleep = () => buildCommand(CMD.SLEEP);
export const cmdHardwareInfo = () => buildCommand(CMD.GET_HW_INFO);
export const settingKeepAlive = () => [SETTING_ID.LED, 1, KEEP_ALIVE_VALUE];
export const queryStatuses = (ids) => [QUERY.GET_STATUS_VAL, ...ids];
export const registerStatuses = (ids) => [QUERY.REG_STATUS_VAL_UPDATE, ...ids];

/** TLV-Antwort: [ID, Status, Daten…] */
export function parseTlvResponse(msg) {
  return { id: msg[0], status: msg[1], payload: msg.slice(2) };
}

/** Statuswerte aus einer Abfrage-/Push-Antwort: Folge von [StatusID, Länge, Wert…]. */
export function parseStatusValues(payload) {
  const out = {};
  let i = 0;
  while (i + 1 < payload.length) {
    const id = payload[i], len = payload[i + 1];
    const v = payload.slice(i + 2, i + 2 + len);
    if (v.length < len) break;
    out[id] = v.reduce((acc, x) => acc * 256 + x, 0); // Ganzzahl, big endian
    i += 2 + len;
  }
  return out;
}

/** Hardware-Info (Antwort auf 0x3C): Längenpräfixe für Modellnummer, Modellname, veraltet, Firmware, Seriennummer, SSID, MAC. */
export function parseHardwareInfo(payload) {
  const b = Array.from(payload);
  const take = () => { const n = b.shift() ?? 0; return b.splice(0, n); };
  const text = (bytes) => String.fromCharCode(...bytes);
  const num = take().reduce((a, x) => a * 256 + x, 0);
  const name = text(take());
  take(); // veraltet
  const firmware = text(take());
  const serial = text(take());
  const ssid = text(take());
  const mac = text(take());
  return { modelNumber: num, modelName: name, firmware, serial, apSsid: ssid, apMac: mac };
}

const hex = (a) => Array.from(a).map((x) => x.toString(16).padStart(2, '0')).join(' ');

/**
 * Treiber für eine verbundene GoPro. link ist die Verbindungsschnittstelle des Backends:
 *   link.write(serviceUuid, charUuid, Uint8Array) · link.notify(serviceUuid, charUuid, (Uint8Array) => void)
 *   link.read(serviceUuid, charUuid) (optional)
 * emit(update) meldet Änderungen: { battery, recording, ready, busy, info }.
 */
export class GoProDriver {
  static kind = 'gopro';
  static displayName = 'GoPro (Open GoPro BLE)';
  static matches(info) { return GOPRO.namePattern.test(info?.name || '') || (info?.services || []).includes(GOPRO.service); }

  constructor(link, emit, { keepAlive = true, timeoutMs = 3000, timers = globalThis } = {}) {
    this.link = link;
    this.emit = emit;
    this.keepAlive = keepAlive;
    this.timeoutMs = timeoutMs;
    this.timers = timers;
    this.state = { battery: null, recording: null, ready: null, busy: null };
    this.info = null;
    this.pending = new Map(); // Antwort-ID → {resolve, reject, timer}
    this.queue = Promise.resolve(); // Schreibvorgänge nacheinander
    this.asm = { [GOPRO.commandResp]: new Reassembler(), [GOPRO.settingResp]: new Reassembler(), [GOPRO.queryResp]: new Reassembler() };
    this.kaTimer = null;
    this.closed = false;
  }

  get features() { return ['shutter', 'highlight', 'sleep', 'keepAlive', 'battery', 'cameraStatus', 'deviceInfo']; }
  get video() { return null; } // kein Video über Bluetooth

  async init() {
    for (const ch of [GOPRO.commandResp, GOPRO.settingResp, GOPRO.queryResp]) {
      await this.link.notify(GOPRO.service, ch, (bytes) => this.onPacket(ch, bytes));
    }
    try {
      const r = await this.request(GOPRO.command, cmdHardwareInfo(), CMD.GET_HW_INFO);
      if (r.status === 0) this.info = parseHardwareInfo(r.payload);
    } catch { /* ältere Firmware ohne Hardware-Info: Name bleibt der beworbene */ }
    // Status abonnieren: liefert sofort die aktuellen Werte und danach jede Änderung (Push 0x93)
    const ids = [STATUS_ID.BATTERY_PERCENT, STATUS_ID.ENCODING, STATUS_ID.BUSY, STATUS_ID.READY];
    try {
      const r = await this.request(GOPRO.query, registerStatuses(ids), QUERY.REG_STATUS_VAL_UPDATE);
      if (r.status === 0) this.applyStatus(parseStatusValues(r.payload));
    } catch {
      try { const r = await this.request(GOPRO.query, queryStatuses(ids), QUERY.GET_STATUS_VAL); if (r.status === 0) this.applyStatus(parseStatusValues(r.payload)); } catch { /* ohne Status weiter */ }
    }
    this.emit({ info: this.info, ...this.state });
    if (this.keepAlive) this.startKeepAlive();
    return { model: this.info ? `${this.info.modelName}` : 'GoPro', firmware: this.info?.firmware || null, serial: this.info?.serial || null };
  }

  startKeepAlive() {
    this.stopKeepAlive();
    if (this.closed) return; // Verbindung riss schon beim Einrichten ab
    let open = false;
    this.kaTimer = this.timers.setInterval(() => {
      if (open) return; // vorige Meldung noch unbeantwortet – sonst staut es sich vor den Befehlen des Nutzers
      open = true;
      this.request(GOPRO.setting, settingKeepAlive(), SETTING_ID.LED).catch(() => {}).finally(() => { open = false; });
    }, KEEP_ALIVE_MS);
  }
  stopKeepAlive() { if (this.kaTimer) this.timers.clearInterval(this.kaTimer); this.kaTimer = null; }

  applyStatus(values) {
    let changed = false;
    if (values[STATUS_ID.BATTERY_PERCENT] !== undefined) { this.state.battery = values[STATUS_ID.BATTERY_PERCENT]; changed = true; }
    if (values[STATUS_ID.ENCODING] !== undefined) { this.state.recording = values[STATUS_ID.ENCODING] === 1; changed = true; }
    if (values[STATUS_ID.BUSY] !== undefined) { this.state.busy = values[STATUS_ID.BUSY] === 1; changed = true; }
    if (values[STATUS_ID.READY] !== undefined) { this.state.ready = values[STATUS_ID.READY] === 1; changed = true; }
    if (changed) this.emit({ ...this.state });
  }

  onPacket(ch, bytes) {
    const msg = this.asm[ch]?.push(bytes);
    if (!msg) return;
    const r = parseTlvResponse(msg);
    if (ch === GOPRO.queryResp && r.id === QUERY.STATUS_VAL_PUSH) { this.applyStatus(parseStatusValues(r.payload)); return; }
    const key = `${ch}:${r.id}`;
    const p = this.pending.get(key);
    if (p) { this.pending.delete(key); this.timers.clearTimeout(p.timer); p.resolve(r); }
  }

  /** Schreibt eine Nachricht und wartet auf die Antwort mit der passenden ID (eine zur Zeit je ID). */
  request(charUuid, payload, responseId) {
    const respCh = { [GOPRO.command]: GOPRO.commandResp, [GOPRO.setting]: GOPRO.settingResp, [GOPRO.query]: GOPRO.queryResp }[charUuid];
    const run = () => new Promise((resolve, reject) => {
      if (this.closed) return reject(new Error('getrennt'));
      const key = `${respCh}:${responseId}`;
      const old = this.pending.get(key);
      if (old) { this.timers.clearTimeout(old.timer); old.reject(new Error('ersetzt')); }
      const timer = this.timers.setTimeout(() => { this.pending.delete(key); reject(Object.assign(new Error('timeout'), { code: 'timeout' })); }, this.timeoutMs);
      this.pending.set(key, { resolve, reject, timer });
      (async () => {
        for (const pkt of packetize(payload)) await this.link.write(GOPRO.service, charUuid, pkt);
      })().catch((e) => { this.timers.clearTimeout(timer); this.pending.delete(key); reject(e); });
    });
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => {});
    return p;
  }

  /** Kamera-Befehl; liefert {ok, status, text}. Aufnahme wird als Zielzustand gesendet (an/aus), nie blind umgeschaltet. */
  async command(type, params = {}) {
    let r;
    if (type === 'shutter') r = await this.request(GOPRO.command, cmdShutter(!!params.on), CMD.SET_SHUTTER);
    else if (type === 'highlight') r = await this.request(GOPRO.command, cmdHilight(), CMD.TAG_HILIGHT);
    else if (type === 'sleep') r = await this.request(GOPRO.command, cmdSleep(), CMD.SLEEP);
    else if (type === 'refreshStatus') {
      r = await this.request(GOPRO.query, queryStatuses([STATUS_ID.BATTERY_PERCENT, STATUS_ID.ENCODING, STATUS_ID.BUSY, STATUS_ID.READY]), QUERY.GET_STATUS_VAL);
      if (r.status === 0) this.applyStatus(parseStatusValues(r.payload));
    } else throw new Error(`Nicht unterstützt: ${type}`);
    if (type === 'shutter' && r.status === 0) this.applyStatus({ [STATUS_ID.ENCODING]: params.on ? 1 : 0 });
    return { ok: r.status === 0, status: r.status, text: RESULT[r.status] || `Status ${r.status}` };
  }

  close() {
    this.closed = true;
    this.stopKeepAlive();
    for (const [, p] of this.pending) { this.timers.clearTimeout(p.timer); p.reject(Object.assign(new Error('getrennt'), { code: 'lost' })); }
    this.pending.clear();
  }
}

export const debugHex = hex;
