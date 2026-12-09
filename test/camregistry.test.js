// Zentrale Kameraliste: Einstellungen je Kamera, bekannte Zusatzgeräte, ehrliche Statustexte,
// „Alle …“-Aktionen, Warnung bei weggefallener Wertungskamera. (Reine Logik – kein echtes Gerät.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CameraRegistry, describe, planGlobal, lostScorers, ROLES, STALE_MS } from '../js/camregistry.js';

function memStore() {
  const m = new Map();
  return { get: (k, f) => (m.has(k) ? JSON.parse(m.get(k)) : f), set: (k, v) => { m.set(k, JSON.stringify(v)); return true; }, m };
}

test('Standard: aktiviert, Wertungskamera, Livebild an', () => {
  const r = new CameraRegistry(memStore());
  assert.deepEqual(r.prefs('x'), { enabled: true, role: 'score', live: true, exclude: false, name: '', preview: true });
  assert.equal(r.scoring('x'), 'score');
  assert.equal(r.live('x'), true);
});

test('Einstellungen werden geprüft, gespeichert und nach Neustart wiederhergestellt', () => {
  const st = memStore();
  const r = new CameraRegistry(st);
  r.set('cam1', { role: 'check', live: false, name: '  Links oben  ', enabled: 0, bogus: 1 });
  r.set('cam1', { role: 'quatsch' }); // ungültige Rolle wird ignoriert
  r.set('cam1', { res: '8k' });       // ungültige Auflösung wird verworfen
  const r2 = new CameraRegistry(st);
  const p = r2.prefs('cam1');
  assert.equal(p.role, 'check');
  assert.equal(p.live, false);
  assert.equal(p.name, 'Links oben');
  assert.equal(p.enabled, false);
  assert.equal(p.res, undefined);
  assert.equal('bogus' in p, false);
});

test('Rollen: deaktiviert oder Übersicht → nimmt nicht an der Wertung teil', () => {
  const r = new CameraRegistry(memStore());
  r.set('a', { role: 'view' });
  r.set('b', { role: 'check' });
  r.set('c', { enabled: false });
  assert.equal(r.scoring('a'), null);
  assert.equal(r.scoring('b'), 'check');
  assert.equal(r.scoring('c'), null);
  assert.equal(r.live('c'), false, 'deaktivierte Kamera wird nicht übertragen');
  assert.deepEqual(Object.keys(ROLES), ['score', 'check', 'view']);
});

test('Bekannte Zusatzgeräte: kein Duplikat, vergessen löscht auch Einstellungen, höchstens 12', () => {
  const st = memStore();
  const r = new CameraRegistry(st);
  r.remember('ph1', { name: 'iPhone' });
  r.remember('ph1', { name: 'iPhone' });
  assert.equal(r.known().length, 1);
  r.set('ph1', { role: 'check' });
  r.forget('ph1');
  assert.equal(r.known().length, 0);
  assert.equal(r.prefs('ph1').role, 'score');
  for (let i = 0; i < 15; i++) { r.remember('p' + i, { name: 'P' + i }); r.data.known['p' + i].lastSeen = i; }
  r.persist();
  assert.equal(new CameraRegistry(st).known().length, 12);
  assert.ok(!new CameraRegistry(st).known().some((k) => k.id === 'p0'), 'älteste fliegen raus');
});

test('Status: Zustände werden nie verwechselt', () => {
  const base = { kind: 'usb', enabled: true, present: true, video: true, frames: 25, lastFrameAge: 100, calibrated: true };
  assert.deepEqual(describe(base), { text: 'Kamera ist verbunden', tone: 'ok', video: 'Bilder kommen an', control: null });
  assert.equal(describe({ ...base, enabled: false }).text, 'Kamera ist in der App deaktiviert');
  assert.equal(describe({ ...base, present: false, video: false }).text, 'Kamera nicht angeschlossen');
  assert.equal(describe({ ...base, present: false, video: false, waitMsg: 'Kamera getrennt – startet automatisch wieder' }).text, 'Kamera getrennt – startet automatisch wieder');
  assert.equal(describe({ ...base, starting: true }).text, 'Kamera wird verbunden …');
  assert.equal(describe({ ...base, frames: 0 }).text, 'Videoverbindung unterbrochen');
  assert.equal(describe({ ...base, lastFrameAge: STALE_MS + 1 }).video, 'unterbrochen');
  assert.equal(describe({ ...base, calibrated: false }).text, 'Kalibrierung erforderlich');
  assert.equal(describe({ ...base, moved: true }).text, 'Kamera wurde bewegt – Kalibrierung erforderlich');
  assert.equal(describe({ ...base, resChanged: true }).text, 'Auflösung hat sich geändert – Kalibrierung prüfen');
  assert.equal(describe({ ...base, error: 'Die Kamera wird von einer anderen Funktion verwendet' }).tone, 'bad');
  assert.equal(describe({ kind: 'main', enabled: true, present: false }).text, 'Kamera ist aus');
});

test('Status Zusatzgerät: Steuerverbindung, Video und Bestätigung getrennt', () => {
  const ph = { kind: 'companion', enabled: true, present: true, video: false, frames: null, calibrated: true };
  assert.equal(describe(ph).text, 'Verbunden – noch kein Video');
  assert.equal(describe(ph).control, 'verbunden');
  assert.equal(describe(ph).video, 'kein Video');
  assert.match(describe({ ...ph, present: false }).text, /nicht erreichbar/);
  assert.match(describe({ ...ph, enabled: false }).text, /noch nicht bestätigt/);
  assert.match(describe({ ...ph, enabled: false, ack: 'stopped' }).text, /Aufnahme am Zusatzgerät angehalten/);
  assert.match(describe({ ...ph, video: true, frames: 20, hidden: true }).text, /Hintergrund/);
  assert.match(describe({ ...ph, ack: 'stopped' }).text, /angehalten/);
});

test('Alle-Aktionen: Hauptkamera bleibt bei „Alle Zusatzkameras deaktivieren“, Ausnahmen bleiben unberührt', () => {
  const cams = [
    { id: 'main', kind: 'main', enabled: true, running: true },
    { id: 'u1', kind: 'usb', enabled: true, running: true },
    { id: 'u2', kind: 'usb', enabled: false, running: false },
    { id: 'p1', kind: 'companion', enabled: true, running: false },
    { id: 'p2', kind: 'companion', enabled: false, running: false, exclude: true },
  ];
  assert.deepEqual(planGlobal('disableExtras', cams), [{ id: 'u1', op: 'disable' }, { id: 'p1', op: 'disable' }]);
  assert.deepEqual(planGlobal('enableAll', cams), [{ id: 'u2', op: 'enable' }]);
  assert.deepEqual(planGlobal('connectAll', cams), [{ id: 'p1', op: 'start' }]);
  assert.deepEqual(planGlobal('disconnectAll', cams), [{ id: 'main', op: 'stop' }, { id: 'u1', op: 'stop' }]);
});

test('Weggefallene Wertungskamera wird gemeldet – vom Nutzer deaktivierte nicht', () => {
  const before = new Map([['a', { name: 'iPad', ok: true }], ['b', { name: 'USB 1', ok: true }], ['c', { name: 'iPhone', ok: true }], ['d', { name: 'Alt', ok: false }]]);
  const now = new Map([['a', { name: 'iPad', ok: true }], ['b', { name: 'USB 1', ok: false, wanted: true }], ['d', { name: 'Alt', ok: false }]]);
  assert.deepEqual(lostScorers(before, now), ['USB 1', 'iPhone']);
  const off = new Map([['a', { name: 'iPad', ok: true }], ['b', { name: 'USB 1', ok: false, wanted: false }], ['c', { name: 'iPhone', ok: true }]]);
  assert.deepEqual(lostScorers(before, off), []);
});

test('Schnelles Ein/Aus: letzter Stand gewinnt, nichts doppelt', () => {
  const st = memStore();
  const r = new CameraRegistry(st);
  for (let i = 0; i < 25; i++) r.set('u1', { enabled: i % 2 === 0 });
  assert.equal(r.prefs('u1').enabled, true);
  assert.equal(Object.keys(new CameraRegistry(st).data.prefs).length, 1);
});

test('checkOnly: nur Kontrollkameras → nicht automatisch werten', async () => {
  const { checkOnly } = await import('../js/camregistry.js');
  const roles = { a: 'score', b: 'check', c: 'check' };
  const roleOf = (id) => roles[id] || null;
  assert.equal(checkOnly([{ camId: 'b' }], roleOf), true);
  assert.equal(checkOnly([{ camId: 'b' }, { camId: 'c' }], roleOf), true);
  assert.equal(checkOnly([{ camId: 'a' }, { camId: 'b' }], roleOf), false);
  assert.equal(checkOnly([], roleOf), false);
});

test('checkAddress: keine Adresse wird als funktionierende Kamera angenommen', async () => {
  const { checkAddress } = await import('../js/camregistry.js');
  for (const a of ['', 'rtsp://192.168.1.20/live', 'http://10.5.5.9:8080/live', 'https://cam.local/stream', '10.5.5.9', 'ftp://x', '::::']) {
    const r = checkAddress(a);
    assert.equal(r.ok, false, a);
    assert.ok(r.reason.length > 10, a);
  }
  assert.match(checkAddress('rtsp://1.2.3.4/x').reason, /RTSP/);
  assert.match(checkAddress('10.5.5.9').reason, /http/);
});

test('Vorschau-Einstellung wird gespeichert', async () => {
  const { CameraRegistry } = await import('../js/camregistry.js');
  const data = {};
  const store = { get: (k, d) => (k in data ? JSON.parse(data[k]) : d), set: (k, v) => { data[k] = JSON.stringify(v); } };
  const r = new CameraRegistry(store);
  assert.equal(r.prefs('x').preview, true);
  r.set('x', { preview: false });
  assert.equal(new CameraRegistry(store).prefs('x').preview, false);
});

test('describe: gestoppte (aber aktivierte) Kamera ist „aus“, nicht „nicht angeschlossen“', () => {
  assert.equal(describe({ kind: 'usb', enabled: true, present: false, stopped: true }).text, 'Kamera ist aus');
  assert.equal(describe({ kind: 'usb', enabled: true, present: false }).tone, 'bad');
});
