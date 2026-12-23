import test from 'node:test';
import assert from 'node:assert/strict';
import { createBackup, parseBackup, mergeData, replaceData } from '../js/backup.js';
import { PlayerStore } from '../js/players.js';

// gültige Kalibrierung: 4 Bildpunkte (normiert)
const Q = (v) => [{ x: v, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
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
  'calib.local': { points: Q(0.2) },
  'calib.cam-default': { points: Q(0.3) },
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
  assert.deepEqual(m['calib.cam-default'], { points: Q(0.3) }, 'fehlende wird ergänzt');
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

test('Beschädigte Sicherung: ungültige Einträge überspringen, Gültiges übernehmen, nie abstürzen', async () => {
  const { parseBackup, mergeData, replaceData } = await import('../js/backup.js');
  const bad = JSON.stringify({ format: 'dartcam-backup-v1', data: {
    players: { players: [{ id: 'x' }, null, { id: 'y', name: ' Anna ', throws: [{ m: 1, x: 'a', y: 2, n: 'T20' }, { m: 1, x: 1, y: 2, n: 'S1' }] }], history: [null, { id: 'h1', players: [] }] },
    'calib.local': [{ x: 1 }], 'calib.ok': { points: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }] }, settings: 'kaputt',
  } });
  const p = parseBackup(bad);
  assert.equal(p.summary.players, 1);
  assert.ok(p.summary.skipped >= 5, String(p.summary.skipped));
  assert.equal(p.backup.data.players.players[0].name, 'Anna');
  assert.equal(p.backup.data.players.players[0].throws.length, 1);
  assert.ok(!('calib.local' in p.backup.data) && 'calib.ok' in p.backup.data && !('settings' in p.backup.data));
  const merged = mergeData({ players: { players: [{ id: 'z', name: 'Anna' }], history: [] } }, p.backup.data);
  assert.deepEqual(merged.players.players.map((x) => x.name), ['Anna', 'Anna (Import)']);
  assert.equal(replaceData({}, p.backup.data).players.players.length, 1);
  assert.throws(() => parseBackup(JSON.stringify({ format: 'dartcam-backup-v1', data: [] })), /keine DartKamm-Sicherung/);
});

test('Präparierte Sicherung: kein HTML/kein falscher Typ in Spielerliste und Verlauf', () => {
  const evil = '<img src=x onerror=alert(1)>';
  const text = JSON.stringify({
    format: 'dartcam-backup-v1',
    data: {
      players: {
        players: [
          { id: `"><script>x</script>`, name: 'Böse', stats: {} },
          { id: 'p1', name: 'Anna', stats: { matches: 3, s180: evil, training: { c121: { matches: 1, wins: '<b>', best: 130 }, '<x>': {} } }, throws: [{ x: 1, y: 2, m: 'm1', n: 'T20', extra: evil }] },
        ],
        history: [
          { id: 'h1', date: '2026-01-01T10:00:00Z', mode: 'c121', startScore: evil, legsToWin: '<b>2</b>', winner: 0, players: [{ name: 'Anna', profileId: 'p1', result: evil, successes: 2, mpr: 'x', legs: evil }] },
          { id: '<bad>', date: 'x', players: [] },
        ],
      },
    },
  });
  const { backup, summary } = parseBackup(text);
  const pl = backup.data.players;
  assert.deepEqual(pl.players.map((p) => p.id), ['p1']);
  assert.equal(pl.players[0].stats.matches, 3);
  assert.equal('s180' in pl.players[0].stats, false);
  assert.deepEqual(pl.players[0].stats.training, { c121: { matches: 1, wins: 0, solo: 0, best: 130 } });
  assert.deepEqual(Object.keys(pl.players[0].throws[0]).sort(), ['m', 'n', 's', 'x', 'y']);
  assert.equal(pl.history.length, 1);
  const h = pl.history[0];
  assert.equal(h.startScore, null); assert.equal(h.legsToWin, null);
  assert.equal(h.players[0].result, null); assert.equal(h.players[0].mpr, null); assert.equal(h.players[0].legs, null);
  assert.equal(h.players[0].successes, 2);
  assert.ok(!JSON.stringify(backup.data).includes('<img'), 'kein eingeschleustes HTML übrig');
  assert.ok(summary.skipped >= 2);
});

test('Token der Schnittstelle und offene Übertragungen verlassen das Gerät nicht', () => {
  const mine = { settings: { token: 'geheim-1', wsUrl: 'wss://pc/ws', webhookUrl: '' }, transfer: { v: 1, matchId: 'M1' }, transferLog: [{ text: 'x' }] };
  const file = JSON.stringify(createBackup(mine));
  assert.ok(!/geheim-1|transfer/.test(file), file);
  assert.equal(mine.settings.token, 'geheim-1', 'das Original bleibt unverändert');
  const { backup } = parseBackup(file);
  // gleiche Adresse: der eigene Token bleibt; andere Adresse: er geht nicht an einen fremden Empfänger
  const back = replaceData(mine, backup.data);
  assert.deepEqual([back.settings.token, back.transfer.matchId], ['geheim-1', 'M1']);
  const other = parseBackup(JSON.stringify(createBackup({ settings: { wsUrl: 'wss://fremd/ws', webhookUrl: '' }, transfer: { v: 1, matchId: 'FREMD' } }))).backup;
  assert.equal(replaceData(mine, other.data).settings.token, undefined);
  assert.equal(replaceData(mine, other.data).transfer.matchId, 'M1');
  assert.equal(mergeData(mine, other.data).settings.token, 'geheim-1');
});
