import test from 'node:test';
import assert from 'node:assert/strict';
import { createBackup, parseBackup, mergeData, replaceData } from '../js/backup.js';
import { PlayerStore } from '../js/players.js';

const current = {
  deviceId: 'dev-A',
  settings: { speech: true },
  'calib.local': { points: [1] },
  players: { players: [{ id: 'p1', name: 'Moritz', stats: { matches: 5 }, throws: [{ m: 'g1', x: 1, y: 2, n: 'T20' }] }], history: [{ id: 'g1', date: '2026-11-01' }] },
  measure: { records: [{ rid: 'r1' }] },
};
const incoming = {
  deviceId: 'dev-B',
  settings: { speech: false },
  'calib.local': { points: [2] },
  'calib.cam-default': { points: [3] },
  players: { players: [
    { id: 'p1', name: 'Moritz', stats: { matches: 9 }, throws: [{ m: 'g1', x: 1, y: 2, n: 'T20' }, { m: 'g2', x: 5, y: 5, n: 'S1' }] },
    { id: 'p2', name: 'Anna', stats: {} },
    { id: 'p3', name: 'moritz', stats: {} },
  ], history: [{ id: 'g2', date: '2026-11-20' }, { id: 'g1', date: '2026-11-01' }] },
  measure: { records: [{ rid: 'r1' }, { rid: 'r2' }] },
};

test('Sicherung erstellen und prüfen', () => {
  const text = JSON.stringify(createBackup(incoming));
  const { summary } = parseBackup(text);
  assert.equal(summary.players, 3);
  assert.equal(summary.matches, 2);
  assert.equal(summary.throws, 2);
  assert.equal(summary.calibrations, 2);
  assert.equal(summary.measureRecords, 2);
  assert.throws(() => parseBackup('kein json'), /kein JSON/);
  assert.throws(() => parseBackup('{"format":"x"}'), /keine DartKamm-Sicherung/);
});

test('Zusammenführen verliert nichts', () => {
  const m = mergeData(current, incoming);
  assert.equal(m.deviceId, 'dev-A', 'Geräte-ID bleibt');
  assert.deepEqual(m.settings, { speech: true }, 'vorhandene Einstellungen bleiben');
  assert.deepEqual(m['calib.local'], { points: [1] }, 'vorhandene Kalibrierung bleibt');
  assert.deepEqual(m['calib.cam-default'], { points: [3] }, 'fehlende wird ergänzt');
  const names = m.players.players.map((p) => p.name);
  assert.deepEqual(names, ['Moritz', 'Anna', 'moritz (Import)']);
  assert.equal(m.players.players[0].stats.matches, 5, 'eigene Statistik bleibt');
  assert.equal(m.players.players[0].throws.length, 2, 'Würfe vereinigt, ohne Doppelte');
  assert.deepEqual(m.players.history.map((h) => h.id), ['g2', 'g1']);
  assert.equal(m.measure.records.length, 2);
  // Ergebnis ist für PlayerStore lesbar
  const ps = new PlayerStore({ load: () => m.players, save: () => {} });
  assert.equal(ps.list().length, 3);
});

test('Ersetzen übernimmt alles außer der Geräte-ID', () => {
  const r = replaceData(current, incoming);
  assert.equal(r.deviceId, 'dev-A');
  assert.deepEqual(r.settings, { speech: false });
  assert.equal(r.players.players.length, 3);
});

test('Wurfpositionen je Spiel synchronisieren (Korrekturen ersetzen)', () => {
  const ps = new PlayerStore({ load: () => null, save: () => {} });
  const a = ps.create('Moritz');
  ps.syncThrows('g1', { [a.id]: [{ x: 1, y: -103, name: 'T20' }] });
  ps.syncThrows('g1', { [a.id]: [{ x: 2, y: -120, name: 'S20' }, { x: 0, y: 0, name: 'Bull' }] });
  assert.deepEqual(ps.throws(a.id).map((t) => t.n), ['S20', 'Bull']);
  ps.syncThrows('g2', { [a.id]: [{ x: 5, y: 5, name: 'S1' }] });
  assert.equal(ps.throws(a.id).length, 3);
  assert.equal(ps.throws(a.id, 1)[0].n, 'S1');
});
