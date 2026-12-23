// X01 mit einem Gegner, der in einer anderen App spielt: Er wirft hier nie, seine Legs zählen; Stand der anderen App übernehmen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { X01Game } from '../js/game.js';
import { gameFromJSON } from '../js/atc.js';
import { parseSegment } from '../js/board.js';

const d = (g, ...names) => names.map((n) => g.dart(parseSegment(n)));
const mk = (o = {}) => new X01Game({ startScore: 101, legsToWin: 2, players: ['Ich', 'Gegner'], external: [1], ...o });
/** Zustand muss nach dem Neuladen aus der Aktionsliste gleich sein. */
const replayed = (g) => assert.deepEqual(gameFromJSON(g.toJSON()).summary(), g.summary());

test('Der Gegner in der anderen App ist hier nie am Wurf, auch nicht nach einem Leg', () => {
  const g = mk();
  for (let i = 0; i < 3; i++) { assert.equal(g.state.current, 0); d(g, 'S1', 'S1', 'S1'); g.next(); }
  assert.equal(g.state.players[0].score, 92);
  assert.equal(g.externalLeg(1), true);
  const s = g.summary();
  assert.deepEqual([s.current, s.legNo, s.players[0].score, s.players[1].legs, s.players[1].display], [0, 2, 101, 1, '–']);
  assert.equal(g.externalLeg(0), false, 'nur für den Gegner dort');
  replayed(g);
  d(g, 'T20', 'S1', 'D20'); // eigenes Leg
  assert.equal(g.state.legOver, true);
  assert.equal(g.externalLeg(1), false, 'nicht mitten im Leg-Ende');
  g.next();
  assert.equal(g.state.current, 0);
  assert.equal(g.externalLeg(1), true);
  assert.deepEqual([g.state.finished, g.state.winner], [true, 1]);
  assert.equal(g.externalLeg(1), false);
  replayed(g);
  g.undo();
  assert.equal(g.state.finished, false, '„Rückgängig“ nimmt auch das letzte Leg zurück');
  replayed(g);
});

test('Leg des Gegners mitten in einer Aufnahme: abgelehnt, der Stand bleibt', () => {
  const g = mk();
  d(g, 'T20');
  const before = JSON.stringify(g.summary());
  assert.equal(g.externalLeg(1), false);
  assert.equal(g.adjust(0, 50), false);
  assert.equal(JSON.stringify(g.summary()), before);
});

test('Stand übernehmen: nur gültige Werte, umkehrbar, der Schnitt folgt dem übernommenen Stand', () => {
  const g = mk({ external: undefined });
  d(g, 'T20', 'S1', 'S1'); g.next();
  assert.equal(g.state.players[0].score, 39);
  assert.equal(g.average(0), 62);
  for (const bad of [1, 0, -3, 102, 39, 12.5, NaN, null]) assert.equal(g.adjust(0, bad), false, String(bad));
  assert.equal(g.adjust(5, 50), false);
  assert.equal(g.adjust(0, 45), true);
  assert.equal(g.state.players[0].score, 45);
  assert.equal(g.state.current, 1, 'der Spieler am Wurf bleibt derselbe');
  assert.equal(g.average(0), 56, 'dort wurden 56 statt 62 gezählt');
  replayed(g);
  g.undo();
  assert.deepEqual([g.state.players[0].score, g.average(0)], [39, 62]);
  // Single Out: Rest 1 ist möglich
  assert.equal(mk({ external: undefined, outMode: 'single' }).adjust(0, 1), true);
});

test('Sätze, mehrere Gegner dort, falsche Angaben', () => {
  const g = mk({ setsToWin: 2, players: ['A', 'B', 'C'], external: [1, 2], legsToWin: 1 });
  g.externalLeg(2);
  assert.deepEqual([g.summary().players[2].sets, g.state.current], [1, 0]);
  g.externalLeg(2);
  assert.equal(g.state.winner, 2);
  replayed(g);
  // alle „in der anderen App“ oder ungültige Plätze dürfen das Spiel nie festfahren
  for (const external of [[0, 1], [7], 'x', null, [1.5], [-1]]) {
    const h = mk({ external });
    assert.ok(h.dart(parseSegment('S1')), JSON.stringify(external));
  }
});

test('Zufall: Buchungen, Würfe und „Rückgängig“ gemischt – Neuladen ergibt immer denselben Stand', () => {
  let x = 77; const r = () => { x = (x * 1664525 + 1013904223) >>> 0; return x / 2 ** 32; };
  for (let n = 0; n < 60; n++) {
    const g = mk({ legsToWin: 3, startScore: 301 });
    for (let k = 0; k < 150 && !g.state.finished; k++) {
      const y = r();
      if (g.state.turn.complete || g.state.legOver) g.next();
      else if (y < 0.05) g.externalLeg(1);
      else if (y < 0.1) g.adjust(0, 2 + Math.floor(r() * 299));
      else if (y < 0.2) g.undo();
      else d(g, `${'SDT'[Math.floor(r() * 3)]}${1 + Math.floor(r() * 20)}`);
      assert.equal(g.state.legOver || g.state.finished || g.state.current === 0, true);
      assert.ok(g.state.players[0].score >= 0);
    }
    replayed(g);
  }
});
