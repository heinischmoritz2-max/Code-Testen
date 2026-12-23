import test from 'node:test';
import assert from 'node:assert/strict';
import { X01Game } from '../js/game.js';
import { parseSegment } from '../js/board.js';

const d = (g, n) => g.dart(parseSegment(n));
/** Spieler `who` gewinnt das laufende Leg (Gegner wirft daneben). */
function legTo(g, who) {
  for (let guard = 0; guard < 10 && !g.state.legOver; guard++) {
    const cur = g.state.current;
    if (cur === who) {
      const sc = g.state.players[cur].score;
      if (sc === 101) { d(g, 'T20'); d(g, 'S1'); d(g, 'Miss'); }
      else if (sc === 40) { d(g, 'D20'); break; }
    } else { d(g, 'Miss'); d(g, 'Miss'); d(g, 'Miss'); }
    g.next();
  }
  assert.ok(g.state.legOver, 'Leg sollte beendet sein');
}

test('Sätze: 2 Legs je Satz, 2 Sätze zum Sieg; Legs zählen im neuen Satz wieder von 0', () => {
  const g = new X01Game({ startScore: 101, legsToWin: 2, setsToWin: 2, players: ['A', 'B'] });
  assert.equal(g.summary().setsToWin, 2);
  legTo(g, 0);
  assert.deepEqual(g.summary().players.map((p) => [p.legs, p.setLegs, p.sets]), [[1, 1, 0], [0, 0, 0]]);
  assert.equal(g.summary().setOver, false);
  g.next(); // nächstes Leg: B beginnt
  assert.equal(g.state.current, 1);
  legTo(g, 0);
  let s = g.summary();
  assert.equal(s.setOver, true, 'Satz an A');
  assert.equal(s.finished, false);
  assert.deepEqual(s.players.map((p) => p.sets), [1, 0]);
  g.next(); // neuer Satz: Beginner des Satzes wechselt (B), Legs im Satz 0
  s = g.summary();
  assert.equal(s.setNo, 2);
  assert.equal(s.legNo, 3);
  assert.equal(g.state.current, 1);
  assert.deepEqual(s.players.map((p) => [p.legs, p.setLegs, p.sets]), [[2, 0, 1], [0, 0, 0]]);
  legTo(g, 1);
  g.next();
  assert.equal(g.state.current, 0, 'Legs wechseln im Satz weiter ab');
  legTo(g, 0);
  g.next();
  legTo(g, 0);
  s = g.summary();
  assert.equal(s.finished, true);
  assert.equal(s.winner, 0);
  assert.deepEqual(s.players.map((p) => p.sets), [2, 0]);
  assert.equal(g.playerStats(0).sets, 2);
  assert.equal(g.playerStats(0).legs, 4);
});

test('Sätze: Rückgängig über die Satzgrenze stellt alles wieder her (Replay)', () => {
  const g = new X01Game({ startScore: 101, legsToWin: 1, setsToWin: 3, players: ['A', 'B'] });
  legTo(g, 0);
  assert.equal(g.summary().setOver, true);
  g.next();
  assert.equal(g.summary().setNo, 2);
  g.undo(); // zurück vor „Weiter“
  assert.equal(g.summary().setNo, 1);
  assert.equal(g.summary().setOver, true);
  g.undo(); // Checkout-Dart zurück
  const s = g.summary();
  assert.equal(s.setOver, false);
  assert.deepEqual(s.players.map((p) => [p.legs, p.sets]), [[0, 0], [0, 0]]);
  const re = X01Game.fromJSON(JSON.parse(JSON.stringify(g.toJSON())));
  assert.deepEqual(re.summary().players, s.players);
});

test('Ohne Sätze (Standard) unverändert: First to 2 Legs', () => {
  const g = new X01Game({ startScore: 101, legsToWin: 2, players: ['A', 'B'] });
  assert.equal(g.summary().setsToWin, 1);
  legTo(g, 1);
  g.next();
  assert.equal(g.state.current, 1, 'Leg 2 beginnt B (Wechsel)');
  legTo(g, 1);
  assert.equal(g.summary().finished, true);
  assert.equal(g.summary().winner, 1);
  // Unsinn in der Konfiguration wird begrenzt
  assert.equal(new X01Game({ setsToWin: 'x' }).setsToWin, 1);
  assert.equal(new X01Game({ setsToWin: 99 }).setsToWin, 13);
});

test('Summen-Eingabe beendet Leg und Satz genauso', () => {
  const g = new X01Game({ startScore: 101, legsToWin: 1, setsToWin: 2, players: ['A', 'B'] });
  g.total(101); // z. B. T20 T7 D20
  assert.equal(g.summary().setOver, true);
  assert.deepEqual(g.summary().players.map((p) => p.sets), [1, 0]);
});
