import test from 'node:test';
import assert from 'node:assert/strict';
import { AtcGame, createGame, gameFromJSON } from '../js/atc.js';
import { parseSegment } from '../js/board.js';

const d = (g, n) => g.dart(parseSegment(n));

test('Around the Clock: Reihenfolge, Treffer, Aufnahmen, Sieg', () => {
  const g = new AtcGame({ players: ['A', 'B'] });
  assert.equal(g.targetLabel(), '1');
  d(g, 'S1'); d(g, 'T5'); d(g, 'D2');      // 1 ✓, 5 ✗, 2 ✓
  assert.equal(g.targetLabel(0), '3');
  assert.equal(g.state.players[0].score, 18);
  assert.equal(g.summary().turn.score, 2, 'Aufnahme: 2 Felder weiter');
  assert.ok(g.state.turn.complete);
  g.next();
  assert.equal(g.targetLabel(), '1');
  // Spieler A spielt durch
  g.next();
  for (let n = 3; n <= 20; n++) { d(g, 'S' + n); if (g.state.turn.complete && !g.state.legOver) { g.next(); g.next(); } }
  assert.ok(g.state.finished);
  assert.equal(g.state.winner, 0);
  const st = g.playerStats(0);
  assert.equal(st.hits, 20);
  assert.equal(st.darts, 21);
  assert.equal(st.bestLeg, 21);
  assert.equal(g.total(60), false, 'keine Summen-Eingabe');
});

test('Varianten: nur Doubles, Springen, Bull zum Abschluss', () => {
  const dd = new AtcGame({ players: ['A'], atcHit: 'double' });
  d(dd, 'S1'); d(dd, 'T1'); d(dd, 'D1');
  assert.equal(dd.targetLabel(), 'D2');
  const j = new AtcGame({ players: ['A'], atcJump: true });
  d(j, 'T1'); d(j, 'D4');
  assert.equal(j.targetLabel(), '6');
  const b = new AtcGame({ players: ['A'], atcBull: true, atcJump: true });
  for (const n of ['T1', 'T4', 'T7', 'T10', 'T13', 'T16', 'T19', 'S20']) { d(b, n); if (b.state.turn.complete) b.next(); }
  assert.equal(b.targetLabel(), 'Bull');
  assert.equal(b.state.finished, false);
  d(b, '25');
  assert.ok(b.state.finished);
});

test('Nicht erkannter Dart: Ziel bleibt offen, spätere Darts zurückgestellt, Korrektur rechnet neu', () => {
  const g = new AtcGame({ players: ['A', 'B'] });
  g.unknownDart({ guesses: ['S1', 'S20'] });
  d(g, 'S2');
  assert.equal(g.targetLabel(0), '1', 'S2 zählt nicht, solange Dart 1 offen ist');
  assert.equal(g.next(), false);
  g.correct(0, parseSegment('S1'));
  assert.equal(g.targetLabel(0), '3');
  g.undo();
  assert.equal(g.targetLabel(0), '2');
});

test('Fabrik und Online-Sync (JSON)', () => {
  const g = createGame({ mode: 'atc', players: ['A', 'B'], atcHit: 'triple' });
  assert.ok(g instanceof AtcGame);
  d(g, 'T1');
  const g2 = gameFromJSON(JSON.parse(JSON.stringify(g)));
  assert.ok(g2 instanceof AtcGame);
  assert.equal(g2.targetLabel(0), 'T2');
  assert.equal(createGame({ players: ['A'] }).config.mode, 'x01');
});

import { botDart, mulberry32 } from '../js/bot.js';
test('Bot spielt Around the Clock: Profi braucht weniger Darts als Anfänger', () => {
  const rng = mulberry32(42);
  const darts = (lvl, opts = {}) => {
    let total = 0;
    for (let k = 0; k < 20; k++) {
      const g = new AtcGame({ players: ['Bot'], ...opts });
      while (!g.state.finished) { g.dart(botDart(g, lvl, rng).segment); if (g.state.turn.complete && !g.state.finished) g.next(); }
      total += g.state.players[0].darts;
    }
    return total / 20;
  };
  const pro = darts(6), beginner = darts(1);
  assert.ok(pro >= 20 && pro < beginner, `Profi ${pro}, Anfänger ${beginner}`);
  assert.ok(darts(6, { atcHit: 'double', atcBull: true }) > pro, 'nur Doubles ist schwerer');
});

test('Around the Clock / Cricket: fehlende Darts bei „Weiter“ zählen als Fehlwurf', async () => {
  const { AtcGame } = await import('../js/atc.js');
  const { CricketGame } = await import('../js/cricket.js');
  const { parseSegment } = await import('../js/board.js');
  const a = new AtcGame({ players: ['A', 'B'] });
  a.dart(parseSegment('S1')); a.next();
  assert.equal(a.playerStats(0).hitRate, 33.3);
  const c = new CricketGame({ players: ['A', 'B'] });
  c.dart(parseSegment('T20')); c.next();
  assert.equal(c.playerStats(0).mpr, 3);
  assert.deepEqual(c.state.turns[0].darts, ['T20', 'Miss', 'Miss']);
});
