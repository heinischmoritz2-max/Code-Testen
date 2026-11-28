import test from 'node:test';
import assert from 'node:assert/strict';
import { CricketGame } from '../js/cricket.js';
import { createGame, gameFromJSON } from '../js/atc.js';
import { parseSegment } from '../js/board.js';

const d = (g, ...names) => names.forEach((n) => g.dart(parseSegment(n)));

test('Cricket Standard: schließen, punkten, Gegner schließt, Sieg', () => {
  const g = new CricketGame({ players: ['A', 'B'] });
  d(g, 'T20', 'S20', 'D20');                // 20 zu, dann 1+2 Marks = 60 Punkte
  assert.equal(g.state.players[0].marks[20], 3);
  assert.equal(g.state.players[0].score, 60);
  assert.equal(g.summary().turn.score, 6, '6 Marks in der Aufnahme');
  g.next();
  d(g, 'T20', 'T20', 'S1');                  // B schließt 20, zweites T20 bringt B 60 Punkte (A hat zu → nein!)
  assert.equal(g.state.players[1].score, 0, 'A hat die 20 zu → keine Punkte mehr');
  g.next();
  d(g, 'S7', 'S14', 'S3');                   // kein Cricket-Feld
  assert.equal(g.summary().turn.score, 0);
  g.next(); g.next();
  // A schließt alles: 19,18,17,16,15 je Triple, Bull = 25 + 50
  for (const n of ['T19', 'T18', 'T17']) d(g, n);
  g.next(); g.next();
  d(g, 'T16', 'T15', '25');
  assert.equal(g.state.legOver, false, 'Bull noch offen');
  g.next(); g.next();
  d(g, 'Bull');
  assert.ok(g.state.finished, 'alles zu und mehr Punkte');
  assert.equal(g.state.winner, 0);
  const st = g.playerStats(0);
  assert.equal(st.marks, 6 + 15 + 3);
  assert.equal(st.mpr, +((24 / st.darts) * 3).toFixed(2));
});

test('Cricket: alles zu, aber weniger Punkte → noch kein Sieg', () => {
  const g = new CricketGame({ players: ['A', 'B'] });
  g.next();
  d(g, 'T20', 'T20', 'T20');                 // B: 20 zu + 120 Punkte
  g.next();
  for (const set of [['T20', 'T19', 'T18'], ['T17', 'T16', 'T15']]) { d(g, ...set); g.next(); g.next(); }
  d(g, 'Bull', '25');
  assert.equal(g.state.legOver, false, 'A hat alles zu, aber 0 < 120');
  // A punktet auf 19 (B hat 19 offen)
  g.next(); g.next();
  d(g, 'T19', 'T19', 'T19');                 // 171 Punkte
  assert.ok(g.state.finished);
  assert.equal(g.state.winner, 0);
});

test('Cut-Throat: Punkte gehen an Gegner mit offenem Feld, wenige Punkte gewinnen', () => {
  const g = new CricketGame({ players: ['A', 'B', 'C'], cricketVariant: 'cutthroat' });
  d(g, 'T20', 'T20');
  assert.equal(g.state.players[0].score, 0);
  assert.equal(g.state.players[1].score, 60);
  assert.equal(g.state.players[2].score, 60);
});

test('Nicht erkannter Dart, Korrektur, JSON-Sync, Fabrik', () => {
  const g = createGame({ mode: 'cricket', players: ['A', 'B'] });
  assert.ok(g instanceof CricketGame);
  g.unknownDart({ guesses: ['T20', 'S20'] });
  d(g, 'T20');
  assert.equal(g.state.players[0].marks[20], 0, 'zurückgestellt');
  assert.equal(g.next(), false);
  g.correct(0, parseSegment('S20'));
  assert.equal(g.state.players[0].marks[20], 3);
  assert.equal(g.state.players[0].score, 20);
  const g2 = gameFromJSON(JSON.parse(JSON.stringify(g)));
  assert.equal(g2.state.players[0].score, 20);
  assert.equal(g.total(60), false);
});

import { botDart, mulberry32 } from '../js/bot.js';
test('Bot spielt Cricket zu Ende; Profi hat höhere MPR als Anfänger', () => {
  const rng = mulberry32(7);
  const mpr = (lvl) => {
    let s = 0;
    for (let k = 0; k < 10; k++) {
      const g = new CricketGame({ players: ['Bot'] });
      let guard = 0;
      while (!g.state.finished && guard++ < 2000) { g.dart(botDart(g, lvl, rng).segment); if (g.state.turn.complete && !g.state.finished) g.next(); }
      assert.ok(g.state.finished, 'Spiel endet');
      s += g.playerStats(0).mpr;
    }
    return s / 10;
  };
  const pro = mpr(6), beg = mpr(1);
  assert.ok(pro > beg, `Profi ${pro}, Anfänger ${beg}`);
});
