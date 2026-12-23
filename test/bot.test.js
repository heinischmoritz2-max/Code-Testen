import test from 'node:test';
import assert from 'node:assert/strict';
import { X01Game } from '../js/game.js';
import { BOT_LEVELS, botDart, chooseTarget, bullThrow, mulberry32 } from '../js/bot.js';

function legAverage(levelId, legs, seed) {
  const rng = mulberry32(seed);
  let darts = 0;
  for (let l = 0; l < legs; l++) {
    const g = new X01Game({ players: ['Bot'] });
    while (!g.state.finished) {
      g.dart(botDart(g, levelId, rng).segment);
      if (g.state.turn.complete && !g.state.finished) g.next();
    }
    darts += g.state.players[0].darts;
  }
  return (501 * legs * 3) / darts;
}

test('Bot-Stufen treffen ihren Average (±12 %)', () => {
  for (const lvl of BOT_LEVELS) {
    const avg = legAverage(lvl.id, 150, 1234 + lvl.id);
    assert.ok(Math.abs(avg - lvl.average) / lvl.average < 0.12, `${lvl.name}: ${avg.toFixed(1)} statt ${lvl.average}`);
  }
});

test('Bot-Zielwahl', () => {
  assert.equal(chooseTarget(501, 3).name, 'T20');
  assert.equal(chooseTarget(40, 3).name, 'D20');
  assert.equal(chooseTarget(170, 3).name, 'T20');
  assert.equal(chooseTarget(50, 1).name, 'Bull');
  assert.equal(chooseTarget(169, 3).name, 'T20', 'kein Checkout möglich → punkten');
  assert.equal(chooseTarget(501, 3, { needsDouble: true }).name, 'D20');
  const t = chooseTarget(3, 3); // nur stellen möglich: S1 → D1
  assert.equal(t.name, 'S1');
});

test('Bot beim Ausbullen: Profi näher als Anfänger (im Mittel)', () => {
  const rng = mulberry32(5);
  const mean = (id) => { let s = 0; for (let i = 0; i < 400; i++) { const p = bullThrow(BOT_LEVELS.find((l) => l.id === id).sigma, rng).point; s += Math.hypot(p.x, p.y); } return s / 400; };
  assert.ok(mean(6) < mean(1));
});

test('Bot stellt sich immer ein Doppel: Rest 3, 5, 7 mit dem letzten Dart', () => {
  for (const rest of [3, 5, 7]) {
    const t = chooseTarget(rest, 1);
    const left = rest - t.score;
    assert.ok(left >= 2 && left % 2 === 0, `Rest ${rest}: zielt auf ${t.name}, lässt ${left}`);
  }
  // Single Out: die Zahl direkt, nicht über ein Doppel
  assert.equal(chooseTarget(18, 1, { outMode: 'single' }).name, 'S18');
});
