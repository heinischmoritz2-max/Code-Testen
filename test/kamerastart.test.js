// Kamerastart: Stoppen oder neu starten während „Startet …“, Kamera ohne Bild, verspätete Ereignisse alter Kameras.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));

class Track {
  constructor() { this.readyState = 'live'; this.l = []; }
  addEventListener(t, f) { if (t === 'ended') this.l.push(f); }
  stop() { this.readyState = 'ended'; }
  deviceEnded() { this.readyState = 'ended'; this.l.forEach((f) => f()); }
}
const stream = () => { const t = new Track(); return { track: t, getTracks: () => [t], getVideoTracks: () => [t] }; };

let requests; // offene Kamera-Anfragen in der Reihenfolge des Aufrufs
const ctx = new Proxy({}, { get: () => () => ({ data: new Uint8ClampedArray(4) }) });
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
globalThis.requestAnimationFrame = () => 0;
Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  value: { mediaDevices: { getUserMedia: () => new Promise((res, rej) => { requests.push({ res, rej }); }) } },
});
const { CameraNode, START_CANCELLED, cameraErrorText } = await import('../js/camera.js');

/** Video-Element: liefert ein Bild (picture) oder nie eines. */
function video({ picture = true } = {}) {
  const l = {};
  return {
    videoWidth: 0, videoHeight: 0, readyState: 0,
    setAttribute() {},
    addEventListener(t, f) { (l[t] ||= new Set()).add(f); },
    removeEventListener(t, f) { l[t]?.delete(f); },
    listeners: () => Object.values(l).reduce((a, x) => a + x.size, 0),
    set srcObject(v) { this.src = v; this.videoWidth = 0; this.readyState = 0; },
    play() {
      if (!picture) return new Promise(() => {}); // Kamera ohne Bild: play() antwortet nie
      return wait(1).then(() => { this.videoWidth = 1280; this.videoHeight = 720; this.readyState = 4; l.loadedmetadata?.forEach((f) => f()); });
    },
  };
}
const node = (o = {}) => { const events = []; const n = new CameraNode({ camId: 'c', video: video(o), onEvent: (e) => events.push(e) }); n.events = events; return n; };
beforeEach(() => { requests = []; });

test('Normaler Start: läuft, Bildgröße bekannt', async () => {
  const n = node();
  const p = n.start('a');
  const s = stream();
  requests[0].res(s);
  assert.equal(await p, s);
  assert.equal(n.running, true);
  assert.equal(n.vw, 1280);
  assert.equal(n.video.listeners(), 0, 'keine Ereignis-Reste am Video');
  n.stop();
  assert.equal(s.track.readyState, 'ended');
});

test('Stoppen während „Startet …“: die spät gelieferte Kamera wird sofort freigegeben', async () => {
  const n = node();
  const p = n.start('a');
  n.stop();
  const s = stream();
  requests[0].res(s);
  await assert.rejects(p, (e) => e.name === START_CANCELLED);
  assert.equal(s.track.readyState, 'ended', 'Kamera läuft nicht unsichtbar weiter');
  assert.equal(n.running, false);
  assert.equal(n.stream, null);
});

test('Zweiter Start überholt den ersten: nur eine Kamera läuft, egal in welcher Reihenfolge sie antworten', async () => {
  const n = node();
  const p1 = n.start('a');
  const p2 = n.start('b');
  const s1 = stream(), s2 = stream();
  requests[1].res(s2);
  await p2;
  requests[0].res(s1);
  await assert.rejects(p1, (e) => e.name === START_CANCELLED);
  assert.equal(s1.track.readyState, 'ended');
  assert.equal(s2.track.readyState, 'live');
  assert.equal(n.stream, s2);
  assert.equal(n.running, true);
});

test('Kamera ohne Bild: nach der Wartezeit klare Meldung statt endlosem „Startet …“, Kamera wird freigegeben', async () => {
  const n = node({ picture: false });
  n.pictureTimeoutMs = 15;
  const p = n.start('a');
  const s = stream();
  requests[0].res(s);
  await assert.rejects(p, /liefert kein Bild/);
  assert.equal(s.track.readyState, 'ended');
  assert.equal(n.running, false);
  assert.equal(n.video.listeners(), 0);
});

test('Stoppen, während auf das erste Bild gewartet wird: bricht sofort ab', async () => {
  const n = node({ picture: false });
  const p = n.start('a');
  const s = stream();
  requests[0].res(s);
  await wait(2);
  const t0 = Date.now();
  n.stop();
  await assert.rejects(p, (e) => e.name === START_CANCELLED);
  assert.ok(Date.now() - t0 < 500);
  assert.equal(s.track.readyState, 'ended');
});

test('Ersatz auf die Standardkamera, wenn die gemerkte fehlt – überholte Starts melden keinen Ersatz', async () => {
  const n = node();
  let p = n.start('weg');
  requests[0].rej(Object.assign(new Error('x'), { name: 'OverconstrainedError' }));
  await wait();
  const s = stream();
  requests[1].res(s);
  await p;
  assert.equal(n.usedFallback, true);
  p = n.start('weg', { allowFallback: false });
  requests[2].rej(Object.assign(new Error('x'), { name: 'NotFoundError' }));
  await assert.rejects(p, (e) => e.name === 'NotFoundError');
  assert.equal(n.usedFallback, false);
});

test('Ende-Meldung einer alten Kamera nach dem Umschalten zählt nicht als Ausfall der neuen', async () => {
  const n = node();
  let p = n.start('a');
  const s1 = stream();
  requests[0].res(s1);
  await p;
  p = n.start('b');
  const s2 = stream();
  requests[1].res(s2);
  await p;
  s1.track.deviceEnded();
  assert.deepEqual(n.events.filter((e) => e.type === 'ended'), []);
  s2.track.deviceEnded();
  assert.equal(n.events.filter((e) => e.type === 'ended').length, 1);
});

test('starting: wahr vom Aufruf bis zum ersten Bild, auch wenn ein neuer Start den alten überholt', async () => {
  const n = node();
  assert.equal(n.starting, false);
  const p1 = n.start('a');
  assert.equal(n.starting, true);
  const p2 = n.start('b');
  requests[0].res(stream());
  await assert.rejects(p1, (e) => e.name === START_CANCELLED);
  assert.equal(n.starting, true, 'der überholte Start setzt die Anzeige des neuen nicht zurück');
  requests[1].res(stream());
  await p2;
  assert.equal(n.starting, false);
  const p3 = n.start('c');
  requests[2].rej(Object.assign(new Error('x'), { name: 'NotReadableError' }));
  await assert.rejects(p3);
  assert.equal(n.starting, false, 'nach einem Fehler nicht hängen bleiben');
  const p4 = n.start('d');
  n.stop();
  assert.equal(n.starting, false);
  requests[3].res(stream());
  await assert.rejects(p4, (e) => e.name === START_CANCELLED);
});

test('Fehlertexte: verständliches Deutsch statt der englischen Browser-Meldung', () => {
  const e = (name, message = 'Requested device not found') => Object.assign(new Error(message), { name });
  assert.match(cameraErrorText(e('NotAllowedError')), /nicht erlaubt/);
  assert.match(cameraErrorText(e('NotFoundError')), /Keine passende Kamera/);
  assert.match(cameraErrorText(e('OverconstrainedError')), /Keine passende Kamera/);
  assert.match(cameraErrorText(e('NotReadableError')), /belegt/);
  assert.equal(cameraErrorText(e('Error', 'Die Kamera liefert kein Bild')), 'Die Kamera liefert kein Bild');
  assert.match(cameraErrorText(undefined), /konnte nicht gestartet werden/);
});
