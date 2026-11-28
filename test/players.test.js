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
