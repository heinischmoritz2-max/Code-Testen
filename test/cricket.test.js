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

test('Cut-Throat zu dritt: ein Wurf entscheidet das Spiel für einen anderen (ganzer Spielverlauf, Rückgängig)', () => {
  const g = new CricketGame({ players: ['A', 'B', 'C'], cricketVariant: 'cutthroat' });
  const play = (...names) => { d(g, ...names); assert.ok(g.next(), names.join(' ')); };
  const miss = ['S1', 'S1', 'S1'];
  play(...miss); play('T20', 'T20', 'S1'); play(...miss);      // B schließt 20: je 60 Strafpunkte für A und C
  play('T20', 'T19', 'T18'); play(...miss); play(...miss);
  play('T17', 'T16', 'T15'); play(...miss); play(...miss);
  play('Bull', '25', 'S1');                                     // A hat alles zu – aber B hat mit 0 weniger Punkte
  assert.deepEqual(g.state.players.map((p) => p.score), [60, 0, 60]);
  play(...miss); play('T19', 'T19', 'S1');                      // C schließt 19 und gibt B 57
  play(...miss); play(...miss);
  d(g, 'T19');                                                  // C gibt B noch 57 → A hat jetzt am wenigsten
  assert.deepEqual(g.state.players.map((p) => p.score), [60, 114, 60]);
  assert.ok(g.state.finished);
  assert.equal(g.state.winner, 0, 'A gewinnt, obwohl C geworfen hat');
  assert.equal(g.summary().legWinner, 0);
  g.undo();
  assert.equal(g.state.finished, false);
  assert.equal(g.summary().legWinner, null);
});

test('Cut-Throat zu dritt: Sieger ist nicht der Werfer (Leg, Statistik, Übersicht)', () => {
  // Stand direkt aufbauen: A hat alles geschlossen, 60 Punkte; B offen, 57 Punkte; C offen, 60 Punkte
  const g = new CricketGame({ players: ['A', 'B', 'C'], cricketVariant: 'cutthroat', legsToWin: 2, firstPlayer: 2 });
  const [A, B, C] = g.state.players;
  for (const n of Object.keys(A.marks)) A.marks[n] = 3;
  A.score = 60; A.legDarts = 21; B.score = 57; C.score = 60; C.marks[19] = 3;
  d(g, 'T19');                               // C trifft: 57 für B (offen), A ist zu
  assert.equal(B.score, 114);
  assert.equal(g.state.legOver, true, 'A hat alles zu und jetzt am wenigsten Punkte');
  assert.equal(g.state.legWinner, 0);
  assert.deepEqual([A.legs, B.legs, C.legs], [1, 0, 0]);
  assert.deepEqual(A.legsDarts, [21]);
  const sum = g.summary();
  assert.equal(sum.legWinner, 0);
  assert.equal(sum.turn.player, 2, 'geworfen hat C');
  assert.equal(sum.turn.checkout, true);
  g.next();
  assert.equal(g.state.legWinner, null);
  assert.equal(g.state.legNo, 2);
});
