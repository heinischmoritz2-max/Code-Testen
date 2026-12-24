// Spielerwechsel im manuellen Modus: Zustand, genau ein Zeitgeber, Abbruch; dazu die stille Sperre des Tastenfelds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TurnChange, CHANGE_MS, CHANGE_MS_REDUCED } from '../js/turnchange.js';
import { DartPad } from '../js/keypad.js';

function setup(durationMs) {
  let t = 0, nr = 0;
  const open = new Map(); // laufende Zeitgeber
  const timers = { setTimeout: (fn, ms) => { open.set(++nr, { fn, at: t + ms }); return nr; }, clearTimeout: (id) => { open.delete(id); } };
  const tick = (ms) => { t += ms; for (const [id, h] of [...open]) if (h.at <= t && open.delete(id)) h.fn(); };
  const log = [];
  const tc = new TurnChange({
    timers, durationMs,
    onShow: (c) => log.push(`zeigen ${c.name} ${c.ms}`), onHide: () => log.push('verbergen'), onDone: (c) => log.push(`fertig ${c.key} ${tc.active}`),
  });
  return { tc, tick, log, open };
}

test('Dauer liegt im vereinbarten Rahmen (800–1000 ms), reduziert deutlich kürzer', () => {
  assert.ok(CHANGE_MS >= 800 && CHANGE_MS <= 1000);
  assert.ok(CHANGE_MS_REDUCED < CHANGE_MS * 0.7);
});

test('Ein Übergang: zeigen, sperren, genau einmal fertig – die Sperre ist dann schon offen', () => {
  const { tc, tick, log, open } = setup();
  assert.equal(tc.start({ key: 'g:1', name: 'Ben' }), true);
  assert.equal(tc.active, true);
  tick(CHANGE_MS - 1);
  assert.equal(tc.active, true, 'bis zuletzt gesperrt');
  tick(1);
  assert.deepEqual(log, [`zeigen Ben ${CHANGE_MS}`, 'verbergen', 'fertig g:1 false']);
  tick(5000);
  assert.equal(log.length, 3);
  assert.equal(open.size, 0, 'kein Zeitgeber bleibt übrig');
});

test('Zweiter Start während des Übergangs: kein zweiter Übergang, kein zweiter Zeitgeber', () => {
  const { tc, tick, log, open } = setup();
  tc.start({ key: 'g:1', name: 'Ben' });
  tick(400);
  for (let i = 0; i < 20; i++) assert.equal(tc.start({ key: 'g:1', name: 'Ben' }), false);
  assert.equal(open.size, 1);
  tick(CHANGE_MS - 400);
  assert.equal(log.filter((x) => x.startsWith('fertig')).length, 1);
});

test('Abbruch: Anzeige sofort weg, kein spätes Ende; danach geht ein neuer Übergang', () => {
  const { tc, tick, log, open } = setup();
  tc.start({ key: 'g:1', name: 'Ben' });
  tick(500);
  assert.equal(tc.cancel().key, 'g:1');
  assert.equal(tc.active, false);
  assert.equal(open.size, 0);
  assert.equal(tc.cancel(), null, 'nichts mehr abzubrechen');
  tc.start({ key: 'g:2', name: 'Anna' });
  tick(CHANGE_MS - 1);
  assert.ok(!log.some((x) => x.startsWith('fertig')), 'der alte Zeitgeber wirkt nicht auf den neuen Übergang');
  tick(1);
  assert.deepEqual(log.filter((x) => x.startsWith('fertig')), ['fertig g:2 false']);
});

test('Ein verspäteter Zeitgeber (clearTimeout kam zu spät) ändert nichts', () => {
  const calls = []; let late;
  const tc = new TurnChange({ timers: { setTimeout: (fn) => { late ||= fn; return 1; }, clearTimeout() {} }, onDone: (c) => calls.push(c.key) });
  tc.start({ key: 'alt', name: 'Ben' });
  tc.cancel();
  late();
  tc.start({ key: 'neu', name: 'Anna' });
  late();
  assert.deepEqual(calls, []);
  assert.equal(tc.active, true);
});

test('Neuer Übergang aus dem Ende heraus (Bot wirft gleich) ist möglich', () => {
  let n = 0; const open = []; const timers = { setTimeout: (fn) => open.push(fn), clearTimeout() {} };
  const tc = new TurnChange({ timers, onDone: () => { if (++n === 1) assert.equal(tc.start({ key: 'b', name: 'B' }), true); } });
  tc.start({ key: 'a', name: 'A' });
  open[0]();
  assert.equal(tc.active, true);
  open[1]();
  assert.equal(n, 2);
});

test('Dauer wird bei jedem Start neu gefragt (Einstellung „Bewegung reduzieren“ kann wechseln)', () => {
  let ms = CHANGE_MS;
  const { tc, tick, log } = setup(() => ms);
  tc.start({ key: 'a', name: 'A' }); tick(CHANGE_MS);
  ms = CHANGE_MS_REDUCED;
  tc.start({ key: 'b', name: 'B' }); tick(CHANGE_MS_REDUCED);
  assert.deepEqual(log.filter((x) => x.startsWith('zeigen')), [`zeigen A ${CHANGE_MS}`, `zeigen B ${CHANGE_MS_REDUCED}`]);
  assert.equal(tc.active, false);
});

// ---------------------------------------------------------------- Tastenfeld
function pad() {
  const got = [], hints = []; const s = { locked: false };
  const none = { classList: { toggle() {} }, setAttribute() {} };
  const root = { classList: { toggle() {} }, querySelector: () => none, querySelectorAll: () => [], set innerHTML(v) { /* egal */ } };
  const p = new DartPad(root, { onDart: (d) => got.push(d.name), onError: (m) => hints.push(m), isLocked: () => s.locked });
  const btn = (key) => ({ target: { closest: () => ({ dataset: { key } }) } });
  return { p, root, got, hints, s, down: () => root.onpointerdown(), click: (key) => root.onclick(btn(key)), key: (key, repeat = false) => { let stop = false; root.onkeydown({ key, repeat, preventDefault: () => { stop = true; } }); return stop; } };
}

test('Tastenfeld gesperrt: keine Taste wirkt, auch Triple nicht, ohne Hinweis', () => {
  const { p, got, hints, s } = pad();
  s.locked = true;
  for (const k of ['20', '25', 'B', '0', 'D', 'T', 'S']) assert.equal(p.press(k), null);
  assert.equal(p.mult, 1);
  s.locked = false;
  p.press('20');
  assert.deepEqual(got, ['S20'], 'der erste Dart danach ist kein Triple vom vorigen Spieler');
  assert.deepEqual(hints, []);
});

test('Finger während der Sperre aufgesetzt, danach losgelassen: zählt nicht – der nächste Tipp schon', () => {
  const { got, s, down, click } = pad();
  s.locked = true; down(); s.locked = false; click('20');
  assert.deepEqual(got, []);
  down(); click('19');
  assert.deepEqual(got, ['S19']);
  click('18'); // ohne Finger (Vorleser)
  assert.deepEqual(got, ['S19', 'S18']);
});

test('Abgebrochene Berührung (Scrollen) während der Sperre verschluckt keinen späteren Tipp', () => {
  const { root, got, s, down, click } = pad();
  s.locked = true; down(); root.onpointercancel(); s.locked = false; click('20');
  assert.deepEqual(got, ['S20']);
});

test('Tastatur: Druck während der Sperre zählt nicht, gehaltene Taste gibt keine Reihe von Darts', () => {
  const { got, s, click, key } = pad();
  s.locked = true; key(' '); s.locked = false; click('20');
  assert.deepEqual(got, []);
  assert.equal(key('Enter'), false); click('20');
  assert.equal(key('Enter', true), true, 'Wiederholung wird unterdrückt');
  assert.equal(key('Tab', true), false, 'andere Tasten bleiben unberührt');
  assert.deepEqual(got, ['S20']);
});
