// Bluetooth-Schicht: Open-GoPro-Protokoll, Geräteverwaltung, Wiederverbinden, Befehls-IDs, Tasten/Fußpedale.
import test from 'node:test';
import assert from 'node:assert/strict';
import { packetize, Reassembler, cmdShutter, parseStatusValues, parseHardwareInfo, GOPRO, settingKeepAlive, registerStatuses, GoProDriver, KEEP_ALIVE_MS } from '../js/bt/gopro.js';
import { BluetoothManager, RECONNECT_DELAYS_MS } from '../js/bt/manager.js';
import { WebBluetoothBackend, classifyError, requestOptions, detectBackend, NativeBridgeBackend } from '../js/bt/backends.js';
import { PedalController } from '../js/bt/hid.js';
import { STATUS, ROLES } from '../js/bt/strings.js';
import { STD } from '../js/bt/standard.js';
import { FakeTimers, FakeGoPro, FakeBackend, fakeNavigatorBluetooth, flush } from './bt-fakes.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const mem = () => { let data = null; return { load: () => data, save: (d) => { data = JSON.parse(JSON.stringify(d)); }, get data() { return data; } }; };

// ------------------------------------------------------------------ Protokoll (offizielle Beispiele)
test('Open GoPro: Aufnahme an/aus ergibt genau die Bytes aus dem offiziellen Tutorial', () => {
  assert.deepEqual([...packetize(cmdShutter(true))[0]], [3, 1, 1, 1]);
  assert.deepEqual([...packetize(cmdShutter(false))[0]], [3, 1, 1, 0]);
  assert.deepEqual([...packetize(settingKeepAlive())[0]], [3, 91, 1, 66]);
  assert.deepEqual([...packetize(registerStatuses([70, 10]))[0]], [3, 0x53, 70, 10]);
  assert.equal(GOPRO.command, 'b5f90072-aa8d-11e3-9046-0002a5d5c51b');
  assert.equal(GOPRO.service, '0000fea6-0000-1000-8000-00805f9b34fb');
});

test('Open GoPro: Pakete mit allgemeinem, 13-Bit- und 16-Bit-Kopf werden geteilt und wieder zusammengesetzt', () => {
  for (const len of [5, 19, 31, 40, 300, 9000]) {
    const msg = Array.from({ length: len }, (_, i) => i % 251);
    const pkts = packetize(msg);
    assert.ok(pkts.every((p) => p.length <= 20));
    assert.ok(pkts.slice(1).every((p) => p[0] === 0x80), 'Fortsetzungspakete beginnen mit 0x80');
    const r = new Reassembler();
    let out = null;
    for (const p of pkts) out = r.push(p) || out;
    assert.deepEqual([...out], msg, `Länge ${len}`);
  }
  // Fortsetzung ohne Anfang wird verworfen
  assert.equal(new Reassembler().push([0x80, 1, 2]), null);
});

test('Open GoPro: Statuswerte und Hardware-Info werden gelesen', () => {
  assert.deepEqual(parseStatusValues([70, 1, 85, 10, 1, 1, 8, 1, 0]), { 70: 85, 10: 1, 8: 0 });
  assert.deepEqual(parseStatusValues([70, 1]), {}, 'abgeschnittene Werte ignorieren');
  const cam = new FakeGoPro();
  const hw = parseHardwareInfo(cam.hwInfo());
  assert.equal(hw.modelName, 'HERO12 Black'); assert.equal(hw.firmware, 'H23.01.02.32.00'); assert.equal(hw.modelNumber, 62);
});

// ------------------------------------------------------------------ Treiber
test('GoPro-Treiber: verbindet, liest Modell/Firmware/Akku, Aufnahme als Zielzustand, Wachhalten alle 3 s', async () => {
  const cam = new FakeGoPro({ battery: 77 }), timers = new FakeTimers(), ups = [];
  const drv = new GoProDriver(cam.link(), (u) => ups.push(u), { timers });
  const meta = await drv.init();
  assert.equal(meta.model, 'HERO12 Black'); assert.equal(meta.firmware, 'H23.01.02.32.00');
  assert.equal(drv.state.battery, 77); assert.equal(drv.state.recording, false); assert.equal(drv.video, null, 'kein Video über Bluetooth');
  const r = await drv.command('shutter', { on: true });
  assert.ok(r.ok); assert.equal(cam.encoding, 1); assert.equal(drv.state.recording, true);
  cam.push({ encoding: 0, battery: 76 }); await wait(5);
  assert.equal(drv.state.recording, false); assert.equal(drv.state.battery, 76, 'Push 0x93 wird übernommen');
  for (let i = 0; i < 2; i++) { await timers.advance(KEEP_ALIVE_MS + 5); await wait(10); } // die Kamera antwortet in echter Zeit
  assert.ok(cam.keepAlives >= 2, `Wachhalten gesendet: ${cam.keepAlives}`);
  drv.close();
});

test('GoPro-Treiber: keine Antwort → Zeitüberschreitung, nicht ewig hängen', async () => {
  const cam = new FakeGoPro(), timers = new FakeTimers();
  const drv = new GoProDriver(cam.link(), () => {}, { timers, keepAlive: false });
  await drv.init();
  cam.silent = true;
  const p = assert.rejects(drv.command('highlight'), (e) => e.code === 'timeout');
  await timers.advance(3100);
  await p;
  drv.close();
});

// ------------------------------------------------------------------ Verwaltung
async function setup(opts = {}) {
  const backend = new FakeBackend(), timers = new FakeTimers(), storage = mem();
  const cam = new FakeGoPro(opts.cam);
  backend.add('gp1', 'GoPro 1234', cam);
  const m = new BluetoothManager({ backend, storage, timers, ...opts.m });
  await m.init();
  return { backend, timers, storage, cam, m };
}
const dev = (m, id = 'gp1') => m.snapshot().devices.find((d) => d.id === id);

test('Suche → Gerät gefunden → verbunden; deutsche Statustexte, Akku, Funktionen, kein Video', async () => {
  const { m, backend } = await setup();
  const seen = [];
  m.onChange((s) => { seen.push(s.scanText); for (const d of s.devices) seen.push(d.statusText); });
  backend.nextPick = 'gp1';
  const r = await m.search('gopro');
  assert.ok(r.ok && r.isNew);
  for (const t of [STATUS.scanning, STATUS.found, STATUS.connecting, STATUS.connected]) assert.ok(seen.includes(t), `Status „${t}“ angezeigt`);
  const d = dev(m);
  assert.equal(d.statusText, 'Verbunden'); assert.equal(d.model, 'HERO12 Black'); assert.equal(d.batteryText, '85 %');
  assert.ok(d.badges.includes('Kamerasteuerung verfügbar')); assert.ok(d.badges.includes('Videoverbindung separat erforderlich'));
  assert.equal(d.video, false);
  assert.deepEqual(d.roles, ['control', 'status', 'shutter']);
  m.destroy();
});

test('Abgebrochene Auswahl, verweigerte Erlaubnis, Bluetooth aus: klare Meldung, kein Eintrag', async () => {
  const { m, backend } = await setup();
  backend.nextPick = null;
  assert.equal((await m.search()).reason, 'cancelled'); assert.match(m.message, /abgebrochen/);
  backend.nextPick = Object.assign(new Error('Origin is not allowed to access Bluetooth.'), { name: 'SecurityError' });
  assert.equal((await m.search()).reason, 'denied'); assert.match(m.message, /nicht erlaubt/);
  backend.nextPick = Object.assign(new Error('Bluetooth adapter not available.'), { name: 'NotFoundError' });
  assert.equal((await m.search()).reason, 'unavailable'); assert.equal(m.snapshot().available.ok, false);
  assert.equal(m.snapshot().devices.length, 0);
  assert.equal(m.snapshot().scanning, false);
});

test('Kein Bluetooth im Browser (Safari): „Nicht unterstützt“, nichts wirft', async () => {
  const m = new BluetoothManager({ backend: null, storage: mem() });
  const s = await m.init();
  assert.equal(s.available.ok, false);
  const r = await m.search();
  assert.equal(r.ok, false); assert.match(m.message, /kein Bluetooth für Webseiten/);
  assert.equal(detectBackend({ navigator: {} }), null);
});

test('Kopplung fehlt (verschlüsselte Merkmale) → „Kopplung erforderlich“ mit GoPro-Hinweis', async () => {
  const { m, backend } = await setup({ cam: { needsPairing: true } });
  backend.nextPick = 'gp1';
  await m.search('gopro');
  const d = dev(m);
  assert.equal(d.statusText, 'Kopplung erforderlich'); assert.match(d.error, /Kopplungsmodus/);
  m.destroy();
});

test('Gleiches Gerät zweimal ausgewählt → kein doppelter Eintrag; Name und Einstellungen bleiben', async () => {
  const { m, backend, storage } = await setup();
  backend.nextPick = 'gp1'; await m.search('gopro');
  m.rename('gp1', '  Decke  rechts ');
  m.setConfig('gp1', { autoRecord: true });
  m.disconnect('gp1');
  backend.nextPick = 'gp1'; await m.search('gopro');
  const s = m.snapshot();
  assert.equal(s.devices.length, 1);
  assert.equal(s.devices[0].name, 'Decke rechts'); assert.equal(s.devices[0].config.autoRecord, true);
  // nach Neustart der App: aus dem Speicher, ohne Duplikate
  const m2 = new BluetoothManager({ backend, storage, timers: new FakeTimers() });
  assert.equal(m2.snapshot().devices.length, 1); assert.equal(m2.snapshot().devices[0].name, 'Decke rechts');
  m.destroy(); m2.destroy();
});

test('Unerwartete Trennung → „Verbindung verloren“ → Wiederverbinden mit Backoff; außer Reichweite → später aufgeben', async () => {
  const { m, backend, timers, cam } = await setup();
  backend.nextPick = 'gp1'; await m.search('gopro');
  // Kamera kurz weg, kommt nach dem 2. Versuch wieder
  backend.devices.get('gp1').inRange = false;
  backend.drop('gp1');
  assert.equal(dev(m).statusText, 'Verbindung verloren');
  await timers.advance(RECONNECT_DELAYS_MS[0] + 5); await wait(10);
  assert.equal(dev(m).statusText, 'Verbindung verloren', 'noch außer Reichweite');
  backend.devices.get('gp1').inRange = true;
  await timers.advance(RECONNECT_DELAYS_MS[1] + 5); await wait(20);
  assert.equal(dev(m).statusText, 'Verbunden');
  // dauerhaft weg → nach allen Versuchen „Nicht verbunden“ mit Hinweis
  backend.devices.get('gp1').inRange = false;
  backend.drop('gp1');
  for (const d of RECONNECT_DELAYS_MS) { await timers.advance(d + 5); await wait(5); }
  await timers.advance(10); await wait(5);
  assert.equal(dev(m).statusText, 'Nicht verbunden'); assert.match(dev(m).error, /Neu verbinden/);
  assert.ok(cam);
  m.destroy();
});

test('Vom Nutzer getrennt → kein automatisches Wiederverbinden; Hintergrund → kein Funken', async () => {
  let hidden = false;
  const { m, backend, timers } = await setup({ m: { isHidden: () => hidden } });
  backend.nextPick = 'gp1'; await m.search('gopro');
  const n = backend.connects;
  m.disconnect('gp1');
  await timers.advance(60000); await wait(5);
  assert.equal(backend.connects, n); assert.equal(dev(m).statusText, 'Nicht verbunden');
  await m.connect('gp1');
  hidden = true;
  backend.drop('gp1');
  const n2 = backend.connects;
  await timers.advance(20000); await wait(5);
  assert.equal(backend.connects, n2, 'im Hintergrund keine Versuche');
  hidden = false;
  await timers.advance(6000); await wait(20);
  assert.equal(dev(m).statusText, 'Verbunden');
  m.destroy();
});

test('Befehls-IDs: dieselbe ID wird nur einmal gesendet; nach Abbruch nichts automatisch wiederholt', async () => {
  const { m, backend, cam, timers } = await setup();
  backend.nextPick = 'gp1'; await m.search('gopro');
  const shutters = () => cam.writes.filter(([ch, p]) => ch === GOPRO.command && p[0] === 1).length;
  const a = await m.command('gp1', 'shutter', { on: true }, { cmdId: 'X1' });
  const b = await m.command('gp1', 'shutter', { on: true }, { cmdId: 'X1' });
  assert.ok(a.ok && b.duplicate); assert.equal(shutters(), 1);
  // Verbindung reißt während eines Befehls ab
  cam.silent = true;
  const p = m.command('gp1', 'shutter', { on: false }, { cmdId: 'X2' });
  await wait(5);
  backend.drop('gp1');
  const r = await p;
  assert.equal(r.reason, 'lost'); assert.match(r.text, /nicht automatisch wiederholt/);
  cam.silent = false;
  await timers.advance(RECONNECT_DELAYS_MS[0] + 5); await wait(30);
  assert.equal(dev(m).statusText, 'Verbunden');
  await wait(20);
  const offWrites = cam.writes.filter(([ch, pl]) => ch === GOPRO.command && pl[0] === 1 && pl[2] === 0).length;
  assert.equal(offWrites, 1, 'Befehl X2 wurde nach dem Wiederverbinden nicht erneut gesendet');
  // erneuter Aufruf mit derselben ID nach dem Wiederverbinden → kein neuer Versand
  await m.command('gp1', 'shutter', { on: false }, { cmdId: 'X2' });
  assert.equal(cam.writes.filter(([ch, pl]) => ch === GOPRO.command && pl[0] === 1 && pl[2] === 0).length, 1);
  // nicht verbunden → nicht senden
  m.disconnect('gp1');
  const r3 = await m.command('gp1', 'highlight');
  assert.equal(r3.reason, 'notConnected');
  m.destroy();
});

test('Rollen: „Videokamera“ nur mit echter Videoverbindung – GoPro über Bluetooth abgelehnt', async () => {
  const { m, backend } = await setup();
  backend.nextPick = 'gp1'; await m.search('gopro');
  const r = m.setRoles('gp1', ['control', 'video']);
  assert.equal(r.ok, false); assert.match(m.message, /Videoverbindung separat erforderlich/);
  assert.ok(!dev(m).roles.includes('video'));
  assert.ok(m.setRoles('gp1', ['shutter', 'unsinn']).ok);
  assert.deepEqual(dev(m).roles, ['shutter']);
  assert.ok(ROLES.video && ROLES.button && ROLES.sensor);
  m.destroy();
});

test('Spielbeginn/-ende: Aufnahme nur bei „Aufnahme mit dem Spiel“, je Spiel höchstens einmal', async () => {
  const { m, backend, cam } = await setup();
  backend.nextPick = 'gp1'; await m.search('gopro');
  await m.matchEvent('start', 'M1');
  assert.equal(cam.encoding, 0, 'ohne Einstellung keine Aufnahme');
  m.setConfig('gp1', { autoRecord: true });
  await m.matchEvent('start', 'M1'); await m.matchEvent('start', 'M1');
  assert.equal(cam.writes.filter(([ch, p]) => ch === GOPRO.command && p[0] === 1 && p[2] === 1).length, 1);
  assert.equal(cam.encoding, 1);
  await m.matchEvent('end', 'M1');
  assert.equal(cam.encoding, 0);
  m.destroy();
});

test('Vergessen: Eintrag weg, Erlaubnis beim Browser zurückgegeben', async () => {
  const { m, backend, storage } = await setup();
  backend.nextPick = 'gp1'; await m.search('gopro');
  await m.forget('gp1');
  assert.equal(m.snapshot().devices.length, 0); assert.deepEqual(backend.forgotten, ['gp1']);
  assert.equal(storage.data.devices.length, 0);
});

test('App-Start: erlaubtes Gerät aus → einmal versucht, dann „Nicht verbunden“ (nicht „verloren“)', async () => {
  const backend = new FakeBackend(), timers = new FakeTimers(), storage = mem();
  backend.add('gp1', 'GoPro 1234', new FakeGoPro());
  storage.save({ devices: [{ id: 'gp1', kind: 'ble', driver: 'gopro', name: 'GoPro 1234', roles: ['shutter', 'video'], config: { autoReconnect: true } }] });
  backend.knownIds = ['gp1'];
  backend.devices.get('gp1').inRange = false;
  const m = new BluetoothManager({ backend, storage, timers });
  assert.deepEqual(m.snapshot().devices[0].roles, ['shutter'], 'gespeicherte Rolle „video“ wird verworfen');
  await m.init();
  await timers.advance(10); await wait(10);
  assert.equal(backend.connects, 1);
  assert.equal(m.snapshot().devices[0].statusText, 'Nicht verbunden');
  await timers.advance(120000); await wait(5);
  assert.equal(backend.connects, 1, 'kein Dauerversuch beim Start');
  // eingeschaltet → Verbinden tippen
  backend.devices.get('gp1').inRange = true;
  await m.connect('gp1');
  assert.equal(m.snapshot().devices[0].statusText, 'Verbunden');
  m.destroy();
});

test('Ein Fehler im Listener oder Speicher bringt nichts zum Stehen', async () => {
  const backend = new FakeBackend();
  backend.add('gp1', 'GoPro 1234', new FakeGoPro());
  const m = new BluetoothManager({ backend, timers: new FakeTimers(), storage: { load: () => { throw new Error('kaputt'); }, save: () => { throw new Error('voll'); } } });
  m.onChange(() => { throw new Error('Anzeige kaputt'); });
  await m.init();
  backend.nextPick = 'gp1';
  const r = await m.search('gopro');
  assert.ok(r.ok); assert.equal(dev(m).statusText, 'Verbunden');
  m.destroy();
});

// ------------------------------------------------------------------ Web-Bluetooth-Adapter
test('Web-Bluetooth-Adapter: Auswahl nur mit GoPro-Filter, verbinden, Benachrichtigungen, vergessen', async () => {
  const cam = new FakeGoPro({ battery: 64 });
  const { bt, device } = fakeNavigatorBluetooth(cam);
  const backend = WebBluetoothBackend.detect({ bluetooth: bt });
  const m = new BluetoothManager({ backend, storage: mem(), timers: new FakeTimers() });
  await m.init();
  await m.search('gopro');
  assert.deepEqual(bt.lastOptions.filters, [{ services: [GOPRO.service] }, { namePrefix: 'GoPro ' }]);
  assert.equal(bt.lastOptions.acceptAllDevices, undefined, 'keine Liste aller Geräte bei der GoPro-Suche');
  const d = dev(m, 'dev-1');
  assert.equal(d.statusText, 'Verbunden'); assert.equal(d.batteryText, '64 %');
  assert.ok((await m.command('dev-1', 'shutter', { on: true })).ok); assert.equal(cam.encoding, 1);
  device.gatt.disconnect();
  assert.equal(dev(m, 'dev-1').statusText, 'Verbindung verloren');
  await m.forget('dev-1');
  assert.equal(device.forgotten, true);
  m.destroy();
});

test('Standardgeräte: Akku aus dem Battery Service; ohne Akkudienst „Batteriestand nicht verfügbar“', async () => {
  const backend = new FakeBackend();
  const withBatt = { link: () => ({ async read(svc, ch) { if (svc.startsWith('0000180f')) return Uint8Array.from([42]); throw Object.assign(new Error('No Services matching UUID'), { name: 'NotFoundError' }); }, async notify() {}, async write() {}, disconnect() {} }) };
  const noBatt = { link: () => ({ async read() { throw Object.assign(new Error('No Services matching UUID'), { name: 'NotFoundError' }); }, async notify() { throw new Error('no'); }, async write() {}, disconnect() {} }) };
  backend.add('s1', 'Sensor', withBatt); backend.add('s2', 'Pedal-BLE', noBatt);
  const m = new BluetoothManager({ backend, storage: mem(), timers: new FakeTimers() });
  await m.init();
  backend.nextPick = 's1'; await m.search('other');
  backend.nextPick = 's2'; await m.search('other');
  assert.equal(dev(m, 's1').batteryText, '42 %');
  assert.equal(dev(m, 's2').batteryText, 'Batteriestand nicht verfügbar');
  assert.ok(!dev(m, 's1').badges.includes('Kamerasteuerung verfügbar'));
  assert.equal(requestOptions('other').acceptAllDevices, true);
  m.destroy();
});

test('Fehler werden richtig eingeordnet', () => {
  assert.equal(classifyError(Object.assign(new Error('User cancelled the requestDevice() chooser.'), { name: 'NotFoundError' })), 'cancelled');
  assert.equal(classifyError(Object.assign(new Error('Bluetooth adapter not available.'), { name: 'NotFoundError' })), 'unavailable');
  assert.equal(classifyError(Object.assign(new Error('GATT operation not authorized.'), { name: 'NotSupportedError' })), 'pairing');
  assert.equal(classifyError(Object.assign(new Error('Origin is not allowed'), { name: 'SecurityError' })), 'denied');
  assert.equal(classifyError(Object.assign(new Error('Connection failed for unknown reason.'), { name: 'NetworkError' })), 'network');
});

test('Native Brücke (CoreBluetooth-Hülle): Nachrichten und Ereignisse nach dokumentiertem Protokoll', async () => {
  const sent = [];
  const win = { webkit: { messageHandlers: { dartkammBle: { postMessage: (m) => { sent.push(m); setTimeout(() => win.dartkammBle.receive({ id: m.id, ok: true, result: m.op === 'request' ? { id: 'ios-1', name: 'GoPro 9999' } : m.op === 'availability' ? { ok: true } : m.op === 'read' ? [50] : null }), 1); } } } } };
  assert.ok(detectBackend({ webkit: { messageHandlers: { dartkammBle: { postMessage() {} } } } }) instanceof NativeBridgeBackend, 'native Hülle hat Vorrang');
  const b = NativeBridgeBackend.detect(win);
  assert.equal((await b.availability()).ok, true);
  const h = await b.request('gopro');
  assert.equal(h.id, 'ios-1');
  let lost = 0, got = null;
  const link = await b.connect(h, () => { lost++; });
  await link.notify('svc', 'ch', (d) => { got = [...d]; });
  win.dartkammBle.event({ type: 'notify', deviceId: 'ios-1', service: 'svc', characteristic: 'ch', data: [2, 1, 0] });
  win.dartkammBle.event({ type: 'disconnected', deviceId: 'ios-1' });
  assert.deepEqual(got, [2, 1, 0]); assert.equal(lost, 1);
  assert.deepEqual([...(await link.read('svc', 'ch'))], [50]);
  assert.deepEqual(sent.map((m) => m.op), ['availability', 'request', 'connect', 'notify', 'read']);
});

// ------------------------------------------------------------------ Tasten / Fußpedale
function keyTarget() {
  const fns = [];
  return { addEventListener: (t, f) => fns.push(f), removeEventListener: () => {}, fire: (e) => fns.forEach((f) => f({ preventDefault() { this.prevented = true; }, stopPropagation() {}, repeat: false, target: { tagName: 'BODY' }, ...e })) };
}

test('Fußpedal: Taste lernen, Aktion genau einmal, Wiederholung/Entprellung/Eingabefelder ignoriert', async () => {
  let t = 1000;
  const m = new BluetoothManager({ backend: null, storage: mem(), now: () => t });
  const target = keyTarget(), actions = [];
  const pc = new PedalController(m, (a, info) => actions.push([a, info.pressId]), { target, now: () => t });
  const id = m.addHid('Fußpedal links');
  assert.equal(dev(m, id).statusText, 'Nicht verbunden');
  const learned = pc.learnKey(id, 'next');
  target.fire({ code: 'PageDown', key: 'PageDown' });
  assert.equal(await learned, 'PageDown');
  target.fire({ code: 'PageDown', key: 'PageDown' });
  assert.equal(actions.length, 1); assert.equal(actions[0][0], 'next');
  assert.equal(dev(m, id).statusText, 'Verbunden', 'Tastendruck gesehen');
  target.fire({ code: 'PageDown', key: 'PageDown', repeat: true }); // gedrückt gehalten
  t += 100; target.fire({ code: 'PageDown', key: 'PageDown' }); // zu schnell
  target.fire({ code: 'PageDown', key: 'PageDown', target: { tagName: 'INPUT' } }); // Tippen im Feld
  target.fire({ code: 'PageDown', key: 'PageDown', metaKey: true }); // Tastenkürzel
  assert.equal(actions.length, 1);
  t += 400; target.fire({ code: 'PageDown', key: 'PageDown' });
  assert.equal(actions.length, 2); assert.notEqual(actions[0][1], actions[1][1], 'eindeutige Druck-IDs');
  // gleiche Taste einer anderen Aktion zuordnen → wandert
  const l2 = pc.learnKey(id, 'undo'); target.fire({ code: 'PageDown', key: 'PageDown' }); await l2;
  assert.deepEqual(dev(m, id).keys, { PageDown: 'undo' });
  // Lernen mit Esc abbrechen
  const l3 = pc.learnKey(id, 'commit'); target.fire({ code: 'Escape', key: 'Escape' });
  assert.equal(await l3, null);
  // Umschalttaste allein löst nichts aus
  t += 400; target.fire({ code: 'ShiftLeft', key: 'Shift' });
  assert.equal(actions.length, 2);
  pc.destroy();
});

test('Fußpedal steuert Kamera-Aufnahme über die Fernauslöser-Rolle (Zielzustand je Kamera)', async () => {
  const { m, backend, cam } = await setup();
  backend.nextPick = 'gp1'; await m.search('gopro');
  await m.toggleRecording('press-1');
  assert.equal(cam.encoding, 1);
  await m.toggleRecording('press-1'); // gleicher Druck (z. B. doppelt gemeldet) → nicht nochmal
  assert.equal(cam.encoding, 1);
  await m.toggleRecording('press-2');
  assert.equal(cam.encoding, 0);
  await flush();
  m.destroy();
});

// ------------------------------------------------------------------ Trennung von Video und Erkennung
test('Strikte Trennung: Erkennung, Video, Fusion und Spiel laden kein Bluetooth – und umgekehrt', async () => {
  const fs = await import('node:fs');
  const imports = (f) => [...fs.readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8').matchAll(/^\s*import\s[^'"]*['"]([^'"]+)['"]/gm)].map((m) => m[1]);
  for (const f of ['camera.js', 'detector.js', 'fusion.js', 'calibration.js', 'calibrefine.js', 'game.js', 'net.js', 'videowall.js', 'videosync.js', 'commit.js', 'measure.js', 'board.js', 'homography.js']) {
    assert.ok(!imports(f).some((p) => p.includes('/bt/') || p.startsWith('./bt')), `${f} importiert Bluetooth`);
  }
  // app.js lädt Bluetooth nur dynamisch (Fehler beim Laden stoppen die App nicht)
  const app = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  assert.ok(!/^import .*\.\/bt\//m.test(app), 'app.js darf Bluetooth nicht statisch importieren');
  assert.ok(/await import\('\.\/bt\/ui\.js'\)/.test(app));
  // Bluetooth-Module importieren nur Bluetooth-Module
  for (const f of ['bt/strings.js', 'bt/gopro.js', 'bt/standard.js', 'bt/backends.js', 'bt/manager.js', 'bt/hid.js', 'bt/ui.js']) {
    assert.ok(imports(f).every((p) => p.startsWith('./') && !p.includes('..')), `${f} greift außerhalb von js/bt zu`);
  }
});

test('Alle vorgegebenen deutschen Statustexte sind vorhanden und unverändert', () => {
  const need = ['Suche nach Bluetooth-Geräten', 'Gerät gefunden', 'Kopplung erforderlich', 'Verbunden', 'Nicht verbunden', 'Verbindung wird hergestellt', 'Verbindung verloren', 'Nicht unterstützt', 'Kamerasteuerung verfügbar', 'Videoverbindung separat erforderlich', 'Batteriestand nicht verfügbar'];
  assert.deepEqual(Object.values(STATUS).sort(), [...need].sort());
});

test('Kamera schlafen legen → gewollt getrennt, keine Wiederverbindungsversuche', async () => {
  const { m, backend, timers } = await setup();
  backend.nextPick = 'gp1'; await m.search('gopro');
  const n = backend.connects;
  assert.ok((await m.command('gp1', 'sleep')).ok);
  backend.drop('gp1'); // Kamera trennt beim Einschlafen
  await timers.advance(60000); await wait(5);
  assert.equal(backend.connects, n);
  assert.equal(dev(m).statusText, 'Nicht verbunden'); assert.match(dev(m).error, /schläft/);
  m.destroy();
});

// ------------------------------------------------------------------ Gesamtkontrolle: Abbrechen, Abriss beim Verbinden
/** Hält den Verbindungsaufbau an, bis release() aufgerufen wird. */
function holdConnect(backend) {
  const orig = backend.connect.bind(backend), waiting = [];
  backend.connect = (h, cb) => new Promise((resolve, reject) => waiting.push(() => orig(h, cb).then(resolve, reject)));
  return { release: (i = 0) => waiting.splice(i, 1)[0]?.(), get count() { return waiting.length; }, restore: () => { backend.connect = orig; } };
}
const intervals = (timers) => timers.q.filter((x) => x.iv).length;

test('„Abbrechen“ während des Verbindens gilt: Der Versuch verbindet später nicht doch noch', async () => {
  const { m, backend, cam, timers } = await setup();
  const hold = holdConnect(backend);
  backend.nextPick = 'gp1';
  const p = m.search('gopro');
  await flush();
  assert.equal(dev(m).conn, 'connecting');
  m.disconnect('gp1');
  assert.equal(dev(m).conn, 'disconnected');
  hold.release(); await p; await wait(20);
  assert.equal(dev(m).conn, 'disconnected', 'bleibt getrennt');
  assert.ok(cam.disconnected, 'die späte Verbindung wird wieder beendet');
  assert.equal(intervals(timers), 0, 'kein Wachhalten');
  assert.equal(backend.connects, 1, 'kein automatischer neuer Versuch');
  m.destroy();
});

test('Abbrechen und sofort neu verbinden: Der alte Versuch stört die neue Verbindung nicht', async () => {
  const { m, backend, cam, timers } = await setup();
  const hold = holdConnect(backend);
  backend.nextPick = 'gp1';
  const p1 = m.search('gopro'); await flush();
  m.disconnect('gp1');
  const p2 = m.connect('gp1'); await flush();
  assert.equal(hold.count, 2, 'zweiter Versuch läuft wirklich');
  hold.release(1); assert.ok((await p2).ok);
  hold.release(0); await p1; await wait(20);
  assert.equal(dev(m).conn, 'connected');
  assert.ok(!cam.disconnected, 'gemeinsame Verbindung nicht getrennt');
  assert.ok((await m.command('gp1', 'shutter', { on: true })).ok, 'Steuerung geht');
  assert.equal(intervals(timers), 1);
  m.destroy();
});

test('Abriss beim Einrichten: nie „Verbunden“ ohne Verbindung, danach automatisch neu', async () => {
  const { m, backend, cam, timers } = await setup();
  const link = cam.link.bind(cam); let first = true;
  cam.link = () => { const l = link(); if (first) { first = false; const notify = l.notify; let n = 0; l.notify = async (...a) => { await notify(...a); if (++n === 3) { cam.silent = true; backend.drop('gp1'); } }; } return l; };
  backend.nextPick = 'gp1';
  const p = m.search('gopro');
  await timers.advance(900); await wait(10); await p;
  assert.equal(dev(m).conn, 'lost', 'der Abriss wird gezeigt');
  assert.equal(intervals(timers), 0, 'kein Wachhalten ohne Verbindung');
  cam.silent = false;
  await timers.advance(RECONNECT_DELAYS_MS[0] + 5); await wait(30);
  assert.equal(dev(m).conn, 'connected', 'verbindet von selbst neu');
  assert.ok((await m.command('gp1', 'shutter', { on: true })).ok, 'und lässt sich steuern');
  assert.equal(intervals(timers), 1);
  m.destroy();
});

test('Wiederverbinden: Trennen während der Suche nach dem Gerät und abgeschaltetes Wiederverbinden gelten sofort', async () => {
  const { m, backend, timers } = await setup();
  backend.nextPick = 'gp1'; await m.search('gopro');
  let found = null;
  backend.seen = () => new Promise((r) => { found = () => r({ supported: true, inRange: true, rssi: -50 }); });
  backend.drop('gp1');
  await timers.advance(RECONNECT_DELAYS_MS[0] + 5);
  m.disconnect('gp1');
  const n = backend.connects;
  found(); await wait(10);
  assert.equal(backend.connects, n, 'nach „Trennen“ kein Versuch mehr');
  assert.equal(dev(m).conn, 'disconnected');
  backend.seen = undefined;
  await m.connect('gp1');
  backend.devices.get('gp1').inRange = false;
  backend.drop('gp1');
  assert.equal(dev(m).reconnecting, true);
  m.setConfig('gp1', { autoReconnect: false });
  assert.equal(dev(m).reconnecting, false);
  const n2 = backend.connects;
  await timers.advance(120000); await wait(10);
  assert.equal(backend.connects, n2, 'abgeschaltet: keine weiteren Versuche');
  m.destroy();
});

test('Stumme Kamera: Wachhalten staut sich nicht vor den Befehlen des Nutzers', async () => {
  const cam = new FakeGoPro(), timers = new FakeTimers();
  const drv = new GoProDriver(cam.link(), () => {}, { timers, timeoutMs: 20000 });
  await drv.init();
  cam.silent = true; cam.writes.length = 0;
  await timers.advance(KEEP_ALIVE_MS * 5 + 10);
  const p = drv.command('shutter', { on: true }).catch(() => {});
  await timers.advance(20000 + KEEP_ALIVE_MS); await wait(5);
  const kinds = cam.writes.map(([, msg]) => (msg[0] === 1 ? 'Aufnahme' : 'wach'));
  assert.equal(kinds.indexOf('Aufnahme'), 1, `Reihenfolge: ${kinds.join(', ')}`);
  drv.close(); await p;
});

test('Web Bluetooth: Ein einmal nicht gefundener Dienst wird beim nächsten Mal neu gefragt', async () => {
  const cam = new FakeGoPro();
  const { bt, device } = fakeNavigatorBluetooth(cam);
  const connect = device.gatt.connect.bind(device.gatt); let fail = true;
  device.gatt.connect = async () => { const srv = await connect(); return { getPrimaryService: async (svc) => { const s = await srv.getPrimaryService(svc); return { getCharacteristic: async (u) => { if (fail) throw Object.assign(new Error('GATT operation failed'), { name: 'NetworkError' }); return s.getCharacteristic(u); } }; } }; };
  const be = new WebBluetoothBackend(bt);
  const link = await be.connect(await be.request('gopro'), () => {});
  await assert.rejects(link.read(STD.battery, STD.batteryLevel));
  fail = false;
  assert.deepEqual([...(await link.read(STD.battery, STD.batteryLevel))], [85]);
});
