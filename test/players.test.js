import test from 'node:test';
import assert from 'node:assert/strict';
import { PlayerStore } from '../js/players.js';
import { X01Game } from '../js/game.js';
import { parseSegment } from '../js/board.js';

test('Spieler anlegen, umbenennen, löschen, Statistik', () => {
  let saved = null;
  const ps = new PlayerStore({ load: () => null, save: (d) => { saved = d; } });
  const a = ps.create('Moritz');
  assert.throws(() => ps.create('moritz'), /gibt es schon/);
  assert.throws(() => ps.create('Bot 1'), /reserviert/);
  assert.throws(() => ps.create('  '), /Namen/);
  const b = ps.create('Anna');
  ps.rename(b.id, 'Anna K.');
  assert.deepEqual(ps.list().map((p) => p.name), ['Anna K.', 'Moritz']);

  const g = new X01Game({ startScore: 101, players: ['Moritz', 'Bot (Hobby)'] });
  g.dart(parseSegment('T20')); g.dart(parseSegment('S1')); g.dart(parseSegment('D20'));
  assert.ok(g.state.finished);
  assert.ok(ps.recordMatch(g, [{ profileId: a.id }, { bot: 2 }]));
  assert.equal(ps.recordMatch(g, [{ profileId: a.id }, { bot: 2 }]), false, 'nicht doppelt');
  const sum = ps.summary(a.id);
  assert.equal(sum.matches, 1);
  assert.equal(sum.wins, 1);
  assert.equal(sum.average, 101);
  assert.equal(sum.highestCheckout, 101);
  assert.equal(sum.recent.length, 1);
  assert.equal(ps.history[0].players[1].bot, 2);
  const re = new PlayerStore({ load: () => saved, save: () => {} });
  assert.equal(re.summary(a.id).wins, 1);
  ps.remove(b.id);
  assert.equal(ps.list().length, 1);
});

import { AtcGame } from '../js/atc.js';
test('Around the Clock im Profil und Verlauf', () => {
  const ps = new PlayerStore({ load: () => null, save: () => {} });
  const a = ps.create('Moritz');
  const g = new AtcGame({ players: ['Moritz'] });
  for (let n = 1; n <= 20; n++) { g.dart(parseSegment('S' + n)); if (g.state.turn.complete && !g.state.finished) g.next(); }
  assert.ok(ps.recordMatch(g, [{ profileId: a.id }]));
  const s = ps.summary(a.id);
  assert.equal(s.atcMatches, 1);
  assert.equal(s.atcHitRate, 100);
  assert.equal(s.atcBestLeg, 20);
  assert.equal(s.average, 0, 'X01-Schnitt unverändert');
  assert.equal(ps.history[0].mode, 'atc');
});

/** 101 in drei Darts beenden. */
const win101 = (players, first = 0) => {
  const g = new X01Game({ startScore: 101, players, firstPlayer: first });
  for (const f of ['T20', 'S1', 'D20']) g.dart(parseSegment(f));
  assert.ok(g.state.finished);
  return g;
};

test('Allein gespielt zählt als Spiel, aber nicht als Sieg (Siegquote nur gegen andere)', () => {
  const ps = new PlayerStore({ load: () => null, save: () => {} });
  const a = ps.create('Anna'), b = ps.create('Ben');
  ps.recordMatch(win101(['Anna']), [{ profileId: a.id }]);
  let s = ps.summary(a.id);
  assert.equal(s.matches, 1);
  assert.equal(s.wins, 0, 'ohne Gegner kein Sieg');
  assert.equal(s.soloMatches, 1);
  assert.equal(s.winRate, null, 'keine Quote ohne Gegner');
  assert.equal(s.average, 101, 'Werte zählen weiter');
  ps.recordMatch(win101(['Anna', 'Ben'], 1), [{ profileId: a.id }, { profileId: b.id }]);
  s = ps.summary(a.id);
  assert.equal(s.matches, 2);
  assert.equal(s.wins, 0);
  assert.equal(s.winRate, 0);
  ps.recordMatch(win101(['Anna', 'Ben']), [{ profileId: a.id }, { profileId: b.id }]);
  s = ps.summary(a.id);
  assert.equal(s.wins, 1);
  assert.equal(s.winRate, 50, 'ein Sieg aus zwei Spielen gegen andere');
  assert.equal(ps.summary(b.id).winRate, 50);
  // Around the Clock allein: ebenfalls kein Sieg
  const g = new AtcGame({ players: ['Anna'] });
  for (let n = 1; n <= 20; n++) { g.dart(parseSegment('S' + n)); if (g.state.turn.complete && !g.state.finished) g.next(); }
  ps.recordMatch(g, [{ profileId: a.id }]);
  assert.equal(ps.summary(a.id).atcMatches, 1);
  assert.equal(ps.summary(a.id).atcWins, 0);
});

test('Ältere Daten: Siege aus Spielen allein werden einmalig anhand des Verlaufs berichtigt', () => {
  const solo = (id, mode, winner = 0) => ({ id, date: '2026-12-01T10:00:00Z', mode, winner, players: [{ name: 'Anna', profileId: 'p1', legs: 1 }] });
  const duel = { id: 'd', date: '2026-12-02T10:00:00Z', mode: 'x01', winner: 0, players: [{ name: 'Anna', profileId: 'p1', legs: 1 }, { name: 'Ben', profileId: null, legs: 0 }] };
  let saved = {
    players: [{ id: 'p1', name: 'Anna', stats: { matches: 5, wins: 5, x01Matches: 2, atcMatches: 1, atcWins: 1, cricketMatches: 1, cricketWins: 1, darts: 9, points: 303, training: { bobs27: { matches: 1, wins: 1, best: 40 } } } }],
    history: [solo('a', 'x01'), solo('b', 'atc'), solo('c', 'cricket'), solo('e', 'bobs27'), duel],
  };
  const load = () => new PlayerStore({ load: () => JSON.parse(JSON.stringify(saved)), save: (d) => { saved = JSON.parse(JSON.stringify(d)); } });
  let ps = load();
  const check = () => {
    const s = ps.summary('p1');
    assert.equal(s.matches, 5);
    assert.equal(s.soloMatches, 4);
    assert.equal(s.wins, 1, 'nur der Sieg gegen Ben bleibt');
    assert.equal(s.winRate, 100);
    assert.equal(s.atcWins, 0);
    assert.equal(s.cricketWins, 0);
    assert.deepEqual(s.training.bobs27, { matches: 1, wins: 0, solo: 1, best: 40 });
    assert.equal(s.average, 101, 'Schnitt unverändert');
  };
  check();
  ps.persist();
  ps = load(); // zweites Laden darf nichts mehr abziehen
  check();
});

test('Letzten Dart zurückgenommen: gespeichertes Spiel wird herausgenommen und neu gespeichert', () => {
  let saved = null;
  const ps = new PlayerStore({ load: () => null, save: (d) => { saved = JSON.parse(JSON.stringify(d)); } });
  const a = ps.create('Anna'), b = ps.create('Ben');
  const parts = [{ profileId: a.id }, { profileId: b.id }];
  ps.recordMatch(win101(['Anna', 'Ben']), parts);
  const g = win101(['Anna', 'Ben']);
  ps.recordMatch(g, parts);
  assert.equal(ps.summary(a.id).wins, 2);
  assert.equal(ps.unrecordMatch('gibt-es-nicht'), false);
  // D20 war falsch erkannt: zurück, S20 → 20 Rest, dann gewinnt Ben
  assert.ok(ps.unrecordMatch(g.config.id));
  assert.equal(ps.unrecordMatch(g.config.id), false, 'nur einmal');
  assert.equal(ps.summary(a.id).wins, 1);
  assert.equal(ps.summary(a.id).matches, 1);
  assert.equal(ps.summary(b.id).matches, 1);
  assert.equal(ps.history.length, 1);
  assert.equal(saved.history.length, 1, 'auch gespeichert');
  g.undo(); g.dart(parseSegment('S20')); g.next();
  for (const f of ['T20', 'S1', 'D20']) g.dart(parseSegment(f));
  assert.equal(g.state.winner, 1);
  assert.ok(ps.recordMatch(g, parts));
  assert.equal(ps.history.length, 2);
  assert.equal(ps.history[0].winner, 1);
  assert.equal(ps.summary(a.id).wins, 1);
  assert.equal(ps.summary(b.id).wins, 1);
  assert.equal(ps.summary(b.id).highestCheckout, 101);
});

test('Beschädigte Spielerdaten: App startet, Unbeschädigtes bleibt unverändert', () => {
  for (const kaputt of [null, 'x', 5, [], { players: 'x', history: {} }, { players: [null, 1, 'x', {}, { id: 1, name: 'A' }, { id: 'a' }], history: [null, 5, {}, { players: 'x' }, { players: [null] }] }]) {
    const st = new PlayerStore({ load: () => structuredClone(kaputt), save: () => {} });
    assert.deepEqual([st.list(), st.history], [[], []], JSON.stringify(kaputt));
    assert.equal(st.create('Neu').name, 'Neu');
  }
  const gut = { id: 'p1', name: 'Anna', createdAt: 'x', stats: { matches: 3, soloMatches: 0, training: {} }, throws: [{ m: 'm', x: 1, y: 2 }], spaeter: { neu: true } };
  const spiel = { id: 'm', date: '2026-01-01', players: [{ name: 'Anna', profileId: 'p1' }], unbekannt: 1 };
  const st = new PlayerStore({ load: () => structuredClone({ players: [gut, { ...gut, id: 'p2', name: 'Ben', stats: 'x', throws: [null, { x: 1 }, { x: 3, y: 4 }] }], history: [spiel, null] }), save: () => {} });
  assert.deepEqual(st.get('p1'), gut); assert.deepEqual(st.history, [spiel]);
  assert.deepEqual(st.get('p2').throws, [{ x: 3, y: 4 }]); assert.equal(st.get('p2').stats.matches, 0);
});

test('Zwei Fenster: der Stand des anderen Fensters wird übernommen, nichts wird still überschrieben', () => {
  let disk = null; const voll = { an: false };
  const fenster = () => new PlayerStore({ load: () => structuredClone(disk), save: (d) => { if (voll.an) return false; disk = structuredClone(d); return true; } });
  const a = fenster(), b = fenster();
  a.create('Anna'); b.adopt(); b.create('Ben'); a.adopt();
  assert.deepEqual(a.list().map((p) => p.name), ['Anna', 'Ben']);
  assert.throws(() => a.create('ben'), /schon/, 'gleicher Name auch aus dem anderen Fenster');
  // Spiel in Fenster A, danach eins in B: das Zurücknehmen in A darf das Spiel aus B nicht aus der Statistik werfen
  const id = a.list()[0].id;
  const spiel = (st) => { const g = new X01Game({ startScore: 101, legsToWin: 1, players: ['Anna'] }); for (const t of ['T20', 'S1', 'D20']) g.dart(parseSegment(t)); assert.ok(g.state.finished); assert.ok(st.recordMatch(g, [{ profileId: id }])); return g.config.id; };
  const erstes = spiel(a); b.adopt(); spiel(b); a.adopt();
  assert.equal(a.get(id).stats.matches, 2); assert.equal(a.history.length, 2);
  assert.equal(a.unrecordMatch(erstes), false); assert.equal(a.get(id).stats.matches, 2);
  // Hat nur dieses Fenster gespeichert, geht das Zurücknehmen weiter wie bisher
  const drittes = spiel(a); a.adopt(); assert.equal(a.unrecordMatch(drittes), true); assert.equal(a.get(id).stats.matches, 2);
  // Speicher voll: der ungespeicherte Stand bleibt, statt durch den alten ersetzt zu werden
  voll.an = true; a.create('Cora'); assert.equal(a.adopt(), false); assert.ok(a.list().some((p) => p.name === 'Cora'));
});
