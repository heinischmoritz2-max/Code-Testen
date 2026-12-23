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
  constructor(devices, { single = false, hidden = false, deny = false } = {}) { this.devices = devices; this.single = single; this.hidden = hidden; this.deny = deny; this.asked = 0; this.live = []; this.l = {}; }
  // hidden: wie Safari vor der Kameraerlaubnis – eine Kamera ohne Kennung und Namen
  async enumerateDevices() { return this.hidden && this.devices.length ? [dev('', '')] : this.devices.map((d) => ({ ...d })); }
  async getUserMedia() {
    this.asked++;
    if (this.deny) { const e = new Error('nein'); e.name = 'NotAllowedError'; throw e; }
    this.hidden = false;
    const t = this.open(this.devices[0].deviceId);
    return { getTracks: () => [t], getVideoTracks: () => [t] };
  }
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
  constructor(slot, media, onEvent) { this.slot = slot; this.media = media; this.onEvent = onEvent; this.running = false; this.track = null; this.H = null; this.refs = 0; this.startNo = 0; this.delay = 0; }
  // wie CameraNode: ein während des Starts gestoppter Start endet mit einem Fehler und gibt die Kamera frei
  async start(deviceId, { allowFallback }) {
    assert.equal(allowFallback, false, 'USB-Kameras dürfen nicht auf die eingebaute Kamera ausweichen');
    this.stop();
    const no = this.startNo;
    if (this.delay) await wait(this.delay);
    if (no !== this.startNo) { const e = new Error('abgebrochen'); e.name = 'StartCancelled'; throw e; }
    const track = this.media.open(deviceId);
    this.track = track;
    track.addEventListener('ended', () => { if (this.running && this.track === track) this.onEvent({ type: 'ended', camId: this.camId }); });
    this.stream = { id: deviceId };
    this.running = true;
  }
  stop() { this.startNo++; this.running = false; this.track?.stop(); }
  setCalibration(p) { this.H = p ? 'H' : null; this.calibration = p; }
  setSensitivity(v) { this.sens = v; }
  setResolution(v) { this.res = v; }
  resetReference() { this.refs++; }
}

const created = [];
afterEach(() => { while (created.length) created.pop().destroy(); });

function setup({ devices, single = false, saved = null, mainTrack = null, hidden = false, deny = false, permission = null, delay = 0 } = {}) {
  const data = new Map(saved ? [['usbCams', saved]] : []);
  const store = { get: (k, d) => (data.has(k) ? data.get(k) : d), set: (k, v) => data.set(k, v), remove: (k) => data.delete(k) };
  const media = new FakeMedia(devices, { single, hidden, deny });
  const cams = new Map();
  const toasts = [];
  const taps = [];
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
    needsTap: () => taps.push(1),
    settings: () => ({ sensitivity: 3, resolution: 'hd' }),
  };
  const win = { document: { visibilityState: 'visible' } };
  if (permission) win.navigator = { permissions: { query: async () => ({ state: permission }) } };
  set = new LocalCamSet({
    store, hooks, mediaDevices: media, win,
    limitCheckMs: 5, deviceDebounceMs: 5, retryMs: 20,
    makeNode: (s) => { const n = new FakeNode(s, media, (ev) => { if (ev.type === 'ended') set.onEnded(ev.camId); }); n.camId = hooks.camId(s); n.delay = delay; return n; },
  });
  created.push(set);
  return { set, media, cams, store, toasts, taps, hooks };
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
  await wait(20); // Anstecken ist verarbeitet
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

test('Anstecken und Starten im selben Moment (nur eine Kamera möglich): trotzdem läuft am Ende genau eine', async () => {
  const { set, media } = setup({ devices: [dev('a', 'C920'), dev('b', 'C920'), dev('c', 'C920')] });
  [set.add(), set.add(), set.add()];
  await set.startAll();
  media.single = true;
  media.plug([dev('d', 'C920')]);
  await set.start(set.add().id);
  await wait(80);
  assert.equal(set.slots.filter((s) => set.run(s.id).state === 'running').length, 1);
  assert.equal(set.limit, true);
  assert.equal(media.live.filter((t) => t.readyState === 'live').length, 1);
});

test('Hub fällt beim Start einer weiteren Kamera ganz aus → keine falsche Ein-Kamera-Grenze, alle kommen zurück', async () => {
  const { set, media } = setup({ devices: [dev('a', 'C920'), dev('b', 'C920')] });
  const A = set.add(); await set.start(A.id);
  const B = set.add();
  const starting = set.start(B.id);
  await wait(2);
  media.unplug(['a', 'b']); // zu wenig Strom am Hub: beide weg, während die Prüfung noch läuft
  assert.equal(await starting, false);
  assert.equal(set.limit, false, 'vorher: „nur eine Kamera gleichzeitig“, obwohl nur der Hub weg war');
  media.plug([dev('a', 'C920'), dev('b', 'C920')]);
  await wait(60);
  assert.deepEqual([A, B].map((s) => set.run(s.id).state), ['running', 'running']);
});

test('Stoppen, Entfernen oder manueller Modus während „Startet …“: die Kamera läuft danach nicht unsichtbar weiter', async () => {
  for (const how of ['stop', 'remove', 'suspend']) {
    const { set, media, cams } = setup({ devices: [dev('a', 'C920')], delay: 10 });
    const s = set.add();
    const p = set.start(s.id);
    await wait(2);
    assert.equal(set.run(s.id).state, 'starting');
    if (how === 'stop') set.stop(s.id);
    else if (how === 'remove') await set.remove(s.id);
    else set.suspend();
    assert.equal(await p, false, how);
    await wait(20);
    assert.equal(cams.size, 0, `${how}: nicht bei der Auswertung angemeldet`);
    assert.equal(media.live.filter((t) => t.readyState === 'live').length, 0, `${how}: Kamera ist aus`);
    if (how !== 'remove') assert.equal(set.run(s.id).state, 'off');
  }
});

test('Stoppen und gleich wieder starten: der neue Start gilt, der alte stört nicht', async () => {
  const { set, media, cams } = setup({ devices: [dev('a', 'C920')], delay: 8 });
  const s = set.add();
  const first = set.start(s.id);
  await wait(2);
  set.stop(s.id);
  const second = set.start(s.id);
  assert.equal(await first, false);
  assert.equal(await second, true);
  assert.equal(set.run(s.id).state, 'running');
  assert.equal(cams.size, 1);
  assert.equal(media.live.filter((t) => t.readyState === 'live').length, 1);
});

test('„Alle starten“, dann „Alle trennen“ während des Startens: danach läuft keine Kamera', async () => {
  const { set, media } = setup({ devices: [dev('a', 'C920'), dev('b', 'C922'), dev('c', 'C925')], delay: 6 });
  [set.add(), set.add(), set.add()];
  const p = set.startAll();
  await wait(2);
  for (const s of set.slots) set.stop(s.id);
  await p;
  await wait(30);
  assert.deepEqual(set.slots.map((s) => set.run(s.id).state), ['off', 'off', 'off']);
  assert.equal(media.live.filter((t) => t.readyState === 'live').length, 0);
});

test('Zwei Kameras schnell nacheinander hinzugefügt: jede bekommt eine eigene', async () => {
  const { set } = setup({ devices: [dev('a', 'C920'), dev('b', 'C922')], delay: 5 });
  const A = set.add(), B = set.add();
  await Promise.all([set.start(A.id), set.start(B.id)]);
  assert.deepEqual([A, B].map((s) => set.slot(s.id).deviceId).sort(), ['a', 'b']);
});

test('Kamera während der Kalibrierung getrennt oder entfernt: kein Geister-Eintrag in der Auswertung', async () => {
  const { set, media, cams, store, hooks } = setup({ devices: [dev('a', 'C920'), dev('b', 'C922')] });
  const A = set.add(), B = set.add();
  await set.startAll();
  let finish;
  hooks.calibrate = () => new Promise((res) => { finish = () => res({ points: [[1, 2], [3, 4], [5, 6], [7, 8]], lens: null }); });
  let p = set.calibrate(A.id);
  media.unplug(['a']);
  finish(); await p;
  assert.equal(cams.has(`dev-usb-${A.id}`), false, 'getrennte Kamera bleibt abgemeldet');
  assert.ok(store.get(`calib.usb.${A.id}`).points, 'Kalibrierung ist trotzdem gespeichert');
  p = set.calibrate(B.id);
  await set.remove(B.id);
  finish(); await p;
  assert.equal(cams.size, 0);
  assert.equal(store.get(`calib.usb.${B.id}`, null), null, 'entfernte Kamera hinterlässt keine Kalibrierung');
});

test('Vor der Kameraerlaubnis nennt der Browser keine Namen: ein Tipp auf „Starten“ holt sie ein', async () => {
  const { set, media } = setup({ devices: [dev('r', 'Rückkamera'), dev('a', 'C920')], hidden: true });
  const s = set.add();
  assert.equal(await set.start(s.id), true, 'vorher: „Keine freie Kamera gefunden“, bis die Hauptkamera einmal lief');
  assert.equal(set.slot(s.id).deviceId, 'a');
  assert.equal(media.asked, 1);
  assert.equal(media.live.filter((t) => t.readyState === 'live').length, 1, 'die Kamera zum Fragen ist wieder aus');
});

test('Keine Namen und kein Tipp (App geöffnet): nur mit erteilter Erlaubnis von selbst, sonst klarer Hinweis', async () => {
  const saved = { slots: [{ id: 'k1', name: 'Links', deviceId: 'a', label: 'C920', labelIdx: 0, want: true }] };
  const ok = setup({ devices: [dev('a', 'C920')], saved, hidden: true, permission: 'granted' });
  ok.set.revive();
  await wait(20);
  assert.equal(ok.set.run('k1').state, 'running');
  const ask = setup({ devices: [dev('a', 'C920')], saved, hidden: true, permission: 'prompt' });
  ask.set.revive();
  await wait(20);
  assert.equal(ask.media.asked, 0, 'ohne Tipp keine Rückfrage des Browsers');
  assert.equal(ask.set.run('k1').state, 'error');
  assert.match(ask.set.run('k1').msg, /tippen/);
  assert.equal(ask.taps.length, 1);
  assert.equal(ask.set.slot('k1').want, true, 'Auswahl bleibt');
  await ask.set.startAll(); // der Tipp
  assert.equal(ask.set.run('k1').state, 'running');
});

test('Kameraerlaubnis verweigert: klare Meldung statt endlosem Warten', async () => {
  const { set } = setup({ devices: [dev('a', 'C920')], hidden: true, deny: true });
  const s = set.add();
  assert.equal(await set.start(s.id), false);
  assert.equal(set.run(s.id).state, 'error');
  assert.match(set.run(s.id).msg, /nicht erlaubt/);
});

test('Ein-Kamera-Gerät: nach der Rückkehr in die App startet die gewählte Kamera wieder', async () => {
  const { set, media } = setup({ devices: [dev('a', 'C920'), dev('b', 'C922')], single: true });
  const A = set.add(); await set.start(A.id);
  const B = set.add(); await set.start(B.id);
  assert.equal(set.limit, true);
  assert.equal(set.run(A.id).state, 'running');
  clearTimeout(set.retryTimer); set.retryTimer = null;
  for (const t of media.live) if (t.readyState === 'live') t.end(); // iOS hält die Kamera im Hintergrund an
  assert.equal(set.run(A.id).state, 'waiting');
  set.revive();
  await wait(10);
  assert.equal(set.run(A.id).state, 'running', 'vorher: blieb für immer aus');
  assert.equal(set.anyRunning(), true);
});

test('Manueller Modus auf einem Ein-Kamera-Gerät: die wartende Kamera startet nicht nachträglich', async () => {
  const { set, media } = setup({ devices: [dev('a', 'C920'), dev('b', 'C922')], single: true });
  const A = set.add(); await set.start(A.id);
  const B = set.add(); await set.start(B.id);
  await set.start(B.id); // wartet in der Reihe, solange A läuft
  assert.equal(set.run(B.id).queued, true);
  // So hält app.js beim Wechsel an: Die Hauptkamera stoppt (die wartende Kamera soll übernehmen), dann alle USB-Kameras
  set.startQueued(A.id);
  set.suspend();
  await wait(40);
  assert.equal(media.live.filter((t) => t.readyState === 'live').length, 0, 'keine Kamera läuft im manuellen Modus');
  assert.equal(set.slot(A.id).want, true, 'die gewählte Kamera bleibt für den Kameramodus gemerkt');
});
