// Mehrere Kameras an einem Gerät (USB-Hub): Zuordnung, Abstecken/Anstecken, Ein-Kamera-Grenze.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { matchDevices, LocalCamSet, LIMIT_MSG, isBuiltin } from '../js/localcams.js';

const dev = (deviceId, label) => ({ deviceId, label, kind: 'videoinput' });

test('matchDevices: gemerkte Kennung zuerst, keine Kamera doppelt', () => {
  const devices = [dev('a', 'Logitech BRIO'), dev('b', 'Logitech BRIO'), dev('c', 'Rückkamera')];
  const m = matchDevices([{ id: '1', deviceId: 'b', label: 'Logitech BRIO', labelIdx: 1 }, { id: '2', deviceId: 'b', label: 'Logitech BRIO', labelIdx: 1 }], devices);
  assert.equal(m.get('1'), 'b');
  assert.equal(m.get('2'), 'a', 'zweiter Platz bekommt die andere gleichnamige Kamera');
});

test('matchDevices: neue Kennungen nach dem Wiederanstecken → über Namen und Reihenfolge', () => {
  const devices = [dev('x1', 'C920'), dev('x2', 'C920'), dev('x3', 'USB Capture HDMI')];
  const slots = [
    { id: 'links', deviceId: 'alt1', label: 'C920', labelIdx: 0 },
    { id: 'rechts', deviceId: 'alt2', label: 'C920', labelIdx: 1 },
    { id: 'gopro', deviceId: 'alt3', label: 'USB Capture HDMI', labelIdx: 0 },
  ];
  const m = matchDevices(slots, devices);
  assert.deepEqual([...m.entries()], [['links', 'x1'], ['rechts', 'x2'], ['gopro', 'x3']]);
});

test('matchDevices: fehlende Kamera → null, nie auf eine fremde ausweichen', () => {
  const m = matchDevices([{ id: '1', deviceId: 'weg', label: 'Logitech BRIO', labelIdx: 0 }], [dev('c', 'Rückkamera'), dev('d', 'C920')]);
  assert.equal(m.get('1'), null);
});

test('matchDevices: neuer Platz nimmt freie externe Kamera vor eingebauter, belegte bleiben frei', () => {
  const devices = [dev('f', 'Frontkamera'), dev('r', 'Rückkamera'), dev('u', 'Logitech C920'), dev('v', 'Logitech C922')];
  const m = matchDevices([{ id: 'n1' }, { id: 'n2' }], devices, ['u']);
  assert.equal(m.get('n1'), 'v');
  assert.ok(['f', 'r'].includes(m.get('n2')));
  assert.equal(isBuiltin('Back Ultra Wide Camera'), true);
  assert.equal(isBuiltin('Logitech BRIO'), false);
});

// ---------------------------------------------------------------- Fakes
class FakeTrack {
  constructor(deviceId, label) { this.deviceId = deviceId; this.label = label; this.readyState = 'live'; this.muted = false; this.listeners = {}; }
  getSettings() { return { deviceId: this.deviceId }; }
  addEventListener(t, f) { (this.listeners[t] ||= []).push(f); }
  stop() { this.readyState = 'ended'; }
  end() { this.readyState = 'ended'; for (const f of this.listeners.ended || []) f(); }
}

class FakeMedia {
  constructor(devices, { single = false } = {}) { this.devices = devices; this.single = single; this.live = []; this.l = {}; }
  async enumerateDevices() { return this.devices.map((d) => ({ ...d })); }
  addEventListener(t, f) { (this.l[t] ||= []).push(f); }
  open(deviceId) {
    const d = this.devices.find((x) => x.deviceId === deviceId);
    if (!d) { const e = new Error('nicht da'); e.name = 'NotFoundError'; throw e; }
    if (this.single) for (const t of this.live) if (t.readyState === 'live') t.end();
    const t = new FakeTrack(d.deviceId, d.label);
    this.live.push(t);
    return t;
  }
  unplug(ids) {
    this.devices = this.devices.filter((d) => !ids.includes(d.deviceId));
    for (const t of this.live) if (ids.includes(t.deviceId) && t.readyState === 'live') t.end();
    for (const f of this.l.devicechange || []) f();
  }
  plug(devs) { this.devices.push(...devs); for (const f of this.l.devicechange || []) f(); }
}

class FakeNode {
  constructor(slot, media, onEvent) { this.slot = slot; this.media = media; this.onEvent = onEvent; this.running = false; this.track = null; this.H = null; this.refs = 0; }
  async start(deviceId, { allowFallback }) {
    assert.equal(allowFallback, false, 'USB-Kameras dürfen nicht auf die eingebaute Kamera ausweichen');
    this.stop();
    this.track = this.media.open(deviceId);
    this.track.addEventListener('ended', () => { if (this.running) this.onEvent({ type: 'ended', camId: this.camId }); });
    this.stream = { id: deviceId };
    this.running = true;
  }
  stop() { this.running = false; this.track?.stop(); }
  setCalibration(p) { this.H = p ? 'H' : null; this.calibration = p; }
  setSensitivity(v) { this.sens = v; }
  setResolution(v) { this.res = v; }
  resetReference() { this.refs++; }
}

const created = [];
afterEach(() => { while (created.length) created.pop().destroy(); });

function setup({ devices, single = false, saved = null, mainTrack = null } = {}) {
  const data = new Map(saved ? [['usbCams', saved]] : []);
  const store = { get: (k, d) => (data.has(k) ? data.get(k) : d), set: (k, v) => data.set(k, v), remove: (k) => data.delete(k) };
  const media = new FakeMedia(devices, { single });
  const cams = new Map();
  const toasts = [];
  let set;
  const hooks = {
    camId: (s) => `dev-usb-${s.id}`,
    register: (s, node, info) => cams.set(`dev-usb-${s.id}`, { ...(cams.get(`dev-usb-${s.id}`) || {}), node, name: s.name, ...info }),
    unregister: (s) => cams.delete(`dev-usb-${s.id}`),
    calibrate: async () => ({ points: [[1, 2], [3, 4], [5, 6], [7, 8]], lens: null }),
    loadCalib: (k) => store.get(`calib.${k}`, null),
    saveCalib: (k, v) => store.set(`calib.${k}`, v),
    removeCalib: (k) => store.remove(`calib.${k}`),
    mainTrack: () => mainTrack,
    mainDeviceId: () => mainTrack?.deviceId || null,
    toast: (m) => toasts.push(m),
    settings: () => ({ sensitivity: 3, resolution: 'hd' }),
  };
  set = new LocalCamSet({
    store, hooks, mediaDevices: media, win: { document: { visibilityState: 'visible' } },
    limitCheckMs: 5, deviceDebounceMs: 5, retryMs: 20,
    makeNode: (s) => { const n = new FakeNode(s, media, (ev) => { if (ev.type === 'ended') set.onEnded(ev.camId); }); n.camId = hooks.camId(s); return n; },
  });
  created.push(set);
  return { set, media, cams, store, toasts };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('drei Webcams am Hub: alle laufen gleichzeitig, jede meldet sich bei der Auswertung an', async () => {
  const { set, cams, store } = setup({ devices: [dev('r', 'Rückkamera'), dev('a', 'C920'), dev('b', 'C920'), dev('c', 'USB Capture')] });
  const ids = [set.add(), set.add(), set.add()].map((s) => s.id);
  await set.startAll();
  assert.equal(cams.size, 3);
  const used = ids.map((id) => set.slot(id).deviceId);
  assert.deepEqual(used.slice().sort(), ['a', 'b', 'c'], 'externe Kameras, jede genau einmal, die eingebaute bleibt frei');
  assert.equal(set.anyRunning(), true);
  assert.equal(set.streams().length, 3);
  assert.equal(set.nodes()[0].res, 'hd', 'Einstellungen der App werden übernommen');
  assert.equal(set.nodes()[0].sens, 3);
  // gemerkt
  const saved = store.get('usbCams').slots;
  assert.equal(saved.length, 3);
  assert.deepEqual(saved.map((s) => s.labelIdx), [0, 1, 0]);
});

test('Kalibrierung je Kamera wird gespeichert und beim nächsten Start geladen', async () => {
  const { set, cams, store } = setup({ devices: [dev('a', 'C920')] });
  const s = set.add();
  await set.start(s.id);
  assert.equal(cams.get(`dev-usb-${s.id}`).calibrated, false);
  await set.calibrate(s.id);
  assert.equal(cams.get(`dev-usb-${s.id}`).calibrated, true);
  assert.ok(store.get(`calib.usb.${s.id}`).points);
  set.calibRef(`dev-usb-${s.id}`, 'BILD');
  assert.equal(store.get(`calib.usb.${s.id}`).ref, 'BILD');
  set.stop(s.id);
  assert.equal(cams.size, 0);
  await set.start(s.id);
  assert.equal(cams.get(`dev-usb-${s.id}`).calibrated, true);
  assert.equal(set.run(s.id).node.H, 'H');
  await set.remove(s.id);
  assert.equal(store.get(`calib.usb.${s.id}`, null), null, 'Entfernen löscht die Kalibrierung');
});

test('Hub abgezogen → Plätze warten; wieder angesteckt (neue Kennungen) → richtige Kamera je Platz, Kalibrierung bleibt', async () => {
  const { set, media, cams } = setup({ devices: [dev('a', 'C920'), dev('b', 'C920'), dev('c', 'USB Capture')] });
  const [s1, s2, s3] = [set.add(), set.add(), set.add()];
  await set.startAll();
  for (const s of [s1, s2, s3]) { await set.calibrate(s.id); }
  const before = [s1, s2, s3].map((s) => set.slot(s.id).deviceId);
  assert.deepEqual(before, ['a', 'b', 'c']);
  media.unplug(['a', 'b', 'c']);
  assert.equal(cams.size, 0, 'getrennte Kameras melden sich ab – keine Erkennung mit totem Bild');
  assert.deepEqual([s1, s2, s3].map((s) => set.run(s.id).state), ['waiting', 'waiting', 'waiting']);
  await wait(30);
  assert.equal(set.run(s1.id).state, 'waiting');
  media.plug([dev('c2', 'USB Capture'), dev('a2', 'C920'), dev('b2', 'C920')]);
  await wait(40);
  assert.deepEqual([s1, s2, s3].map((s) => set.run(s.id).state), ['running', 'running', 'running']);
  assert.deepEqual([s1, s2, s3].map((s) => set.slot(s.id).deviceId), ['a2', 'b2', 'c2']);
  assert.ok([...cams.values()].every((c) => c.calibrated), 'Kalibrierung gilt weiter');
});

test('eine einzelne Kamera fällt aus → nur dieser Platz wartet, die anderen laufen weiter', async () => {
  const { set, media, cams } = setup({ devices: [dev('a', 'C920'), dev('b', 'C922')] });
  const [s1, s2] = [set.add(), set.add()];
  await set.startAll();
  media.unplug(['b']);
  assert.equal(set.run(s1.id).state, 'running');
  assert.equal(set.run(s2.id).state, 'waiting');
  assert.equal(cams.size, 1);
});

test('Browser gibt nur eine Kamera frei → erkannt, neue Kamera aus, alte wieder an, klare Meldung', async () => {
  const { set, cams, toasts } = setup({ devices: [dev('a', 'C920'), dev('b', 'C920')], single: true });
  const s1 = set.add();
  assert.equal(await set.start(s1.id), true);
  const s2 = set.add();
  assert.equal(await set.start(s2.id), false);
  assert.equal(set.limit, true);
  assert.equal(set.run(s2.id).state, 'limit');
  assert.equal(set.run(s2.id).msg, LIMIT_MSG);
  assert.equal(set.run(s1.id).state, 'running', 'die angehaltene Kamera läuft wieder');
  assert.equal(cams.size, 1);
  assert.ok(toasts.includes(LIMIT_MSG));
  // weitere Versuche starten nichts mehr automatisch
  await set.startMany([s2.id], { auto: true });
  assert.equal(set.run(s2.id).state, 'limit');
});

test('Ein-Kamera-Grenze auch gegenüber der Hauptkamera des Geräts', async () => {
  const main = new FakeTrack('r', 'Rückkamera');
  const { set } = setup({ devices: [dev('r', 'Rückkamera'), dev('a', 'C920')], single: true, mainTrack: main });
  const s = set.add();
  // FakeMedia kennt die Hauptspur nicht → wie Safari: neue Kamera beendet die laufende
  set.md.live.push(main);
  assert.equal(await set.start(s.id), false);
  assert.equal(set.limit, true);
});

test('Hauptkamera ist reserviert, gespeicherte Plätze starten nach Neuladen wieder mit derselben Kamera', async () => {
  const main = new FakeTrack('u', 'C920');
  const saved = { slots: [{ id: 'k1', name: 'Links', deviceId: 'v', label: 'C920', labelIdx: 1, want: true }] };
  const { set } = setup({ devices: [dev('u', 'C920'), dev('v', 'C920'), dev('w', 'C920')], saved, mainTrack: main });
  set.revive();
  await wait(20);
  assert.equal(set.slot('k1').deviceId, 'v');
  assert.equal(set.run('k1').state, 'running');
  const s = set.add();
  await set.start(s.id);
  assert.equal(set.slot(s.id).deviceId, 'w', 'weder Hauptkamera (u) noch belegte (v)');
});

test('keine freie Kamera → Platz wartet mit Hinweis, Stoppen löscht den Wunsch', async () => {
  const { set } = setup({ devices: [] });
  const s = set.add();
  assert.equal(await set.start(s.id), false);
  assert.equal(set.run(s.id).state, 'waiting');
  assert.match(set.run(s.id).msg, /Keine Kamera/);
  set.stop(s.id);
  assert.equal(set.slot(s.id).want, false);
  assert.equal(set.run(s.id).state, 'off');
});

test('Name ändern, Referenz neu und Einstellungen an alle laufenden Kameras', async () => {
  const { set, cams } = setup({ devices: [dev('a', 'C920'), dev('b', 'C920')] });
  const [s1] = [set.add(), set.add()];
  await set.startAll();
  set.rename(s1.id, '  Links   oben ');
  assert.equal(set.slot(s1.id).name, 'Links oben');
  assert.equal(cams.get(`dev-usb-${s1.id}`).name, 'Links oben');
  set.resetReference();
  set.applySettings({ sensitivity: 5, resolution: '4k' });
  for (const n of set.nodes()) { assert.equal(n.refs, 1); assert.equal(n.sens, 5); assert.equal(n.res, '4k'); }
});

test('höchstens sechs weitere Kameras', () => {
  const { set, toasts } = setup({ devices: [] });
  for (let i = 0; i < 6; i++) assert.ok(set.add());
  assert.equal(set.add(), null);
  assert.equal(toasts.length, 1);
});

test('Ein-Kamera-Grenze mit mehreren Plätzen: keine Endlosschleife, genau eine Kamera läuft danach', async () => {
  const { set, media } = setup({ devices: [dev('a', 'C920'), dev('b', 'C920'), dev('c', 'C920')] });
  const [s1, s2, s3] = [set.add(), set.add(), set.add()];
  await set.startAll();
  assert.equal(set.nodes().length, 3);
  // Browser ändert sein Verhalten (z. B. anderes Gerät): ab jetzt beendet jede neue Kamera alle anderen
  media.single = true;
  media.plug([dev('d', 'C920')]);
  const s4 = set.add();
  assert.equal(await set.start(s4.id), false);
  await wait(60);
  const states = [s1, s2, s3, s4].map((s) => set.run(s.id).state);
  assert.equal(states.filter((x) => x === 'running').length, 1, states.join(','));
  assert.equal(set.run(s4.id).state, 'limit');
  assert.equal(media.live.filter((t) => t.readyState === 'live').length, 1);
});

test('Nur eine Kamera gleichzeitig: Umschalten A → B geht (Grenze sperrt nur, solange eine andere läuft)', async () => {
  const { set, cams } = setup({ devices: [dev('a', 'C920'), dev('b', 'C922')], single: true });
  const A = set.add();
  assert.equal(await set.start(A.id), true);
  const B = set.add();
  assert.equal(await set.start(B.id), false, 'B blockiert, solange A läuft');
  assert.equal(set.limit, true);
  // vorher: Sackgasse – B ließ sich danach nie mehr starten. Jetzt: A aus → B startet von selbst (wartete)
  // (bei hitLimit war B nicht „wartend“: erneuter Versuch des Nutzers, während A läuft)
  assert.equal(await set.start(B.id), false);
  assert.equal(set.run(B.id).queued, true);
  set.stop(A.id);
  await wait(20);
  assert.equal(set.run(B.id).state, 'running', 'B übernimmt den freien Platz');
  assert.equal(set.run(A.id).state, 'off');
  assert.equal(cams.size, 1);
  // und zurück: B aus, A von Hand an
  set.stop(B.id);
  assert.equal(await set.start(A.id), true);
  assert.equal(set.run(A.id).state, 'running');
});

test('Wartende Kamera, die der Nutzer selbst abschaltet, startet später nicht von allein', async () => {
  const { set } = setup({ devices: [dev('a', 'C920'), dev('b', 'C922')], single: true });
  const A = set.add(); await set.start(A.id);
  const B = set.add(); await set.start(B.id); await set.start(B.id);
  assert.equal(set.run(B.id).queued, true);
  set.stop(B.id); // Nutzer will B doch nicht
  set.stop(A.id);
  await wait(20);
  assert.equal(set.run(B.id).state, 'off');
});

test('Gerät kann mehrere Kameras: A abschalten, während B gerade startet → KEINE falsche Ein-Kamera-Grenze', async () => {
  const { set } = setup({ devices: [dev('a', 'C920'), dev('b', 'C922')], single: false });
  const A = set.add(); assert.equal(await set.start(A.id), true);
  const B = set.add();
  const starting = set.start(B.id);
  await wait(5);
  set.stop(A.id); // Nutzer schaltet A ab, während B noch startet
  assert.equal(await starting, true, 'B läuft');
  assert.equal(set.limit, false, 'vorher: hier wurde fälschlich „nur eine Kamera“ gemerkt');
  assert.equal(await set.start(A.id), true, 'A lässt sich wieder dazuschalten');
  assert.equal(set.run(A.id).state, 'running');
  assert.equal(set.run(B.id).state, 'running');
});

test('Manueller Dartmodus: suspend hält alle an, merkt die Auswahl, nichts startet von selbst; resume startet wieder', async () => {
  const { set, media, cams, store } = setup({ devices: [dev('a', 'C920'), dev('b', 'C920')] });
  const [s1, s2] = [set.add(), set.add()];
  await set.startAll();
  assert.equal(cams.size, 2);
  set.suspend();
  assert.equal(cams.size, 0, 'keine Kamera meldet sich mehr bei der Auswertung');
  assert.equal(set.anyRunning(), false);
  assert.deepEqual(store.get('usbCams').slots.map((s) => s.want), [true, true], 'Auswahl bleibt gespeichert');
  set.revive(); // Rückkehr in die App
  media.plug([dev('c', 'C922')]); // Hub-Ereignis
  await wait(40);
  assert.equal(set.anyRunning(), false, 'im manuellen Modus startet nichts von selbst');
  set.resume();
  await wait(20);
  assert.deepEqual([s1, s2].map((s) => set.run(s.id).state), ['running', 'running']);
});
