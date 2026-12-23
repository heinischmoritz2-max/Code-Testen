import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, gameFromJSON } from '../js/atc.js';
import { parseSegment } from '../js/board.js';
import { botDart, mulberry32 } from '../js/bot.js';
import { Checkout121Game, Bobs27Game, ShanghaiGame, HalveItGame, HighscoreGame, isTrainingMode, trainingLobbyKey, describeTraining, HALVE_IT_TARGETS } from '../js/training.js';

const d = (g, n, meta) => g.dart(parseSegment(n), meta);
const visit = (g, ...darts) => { for (const x of darts) d(g, x); g.next(); };

test('createGame kennt alle neuen Modi', () => {
  for (const [mode, C] of [['c121', Checkout121Game], ['bobs27', Bobs27Game], ['shanghai', ShanghaiGame], ['halveit', HalveItGame], ['highscore', HighscoreGame]]) {
    const g = createGame({ mode, players: ['A'] });
    assert.ok(g instanceof C, mode);
    assert.ok(g.isTraining);
    assert.ok(isTrainingMode(mode));
    assert.ok(trainingLobbyKey({ mode }));
    assert.ok(describeTraining({ mode }));
    assert.equal(typeof g.title(), 'string');
  }
  assert.equal(isTrainingMode('x01'), false);
  assert.equal(isTrainingMode('toString'), false);
});

test('121: Checkout mit Double Out → Ziel +1, Fehlversuch nach 9 Darts', () => {
  const g = new Checkout121Game({ players: ['A'], coRounds: 3 });
  assert.equal(g.state.players[0].score, 121);
  visit(g, 'T20', 'T11', 'D14'); // 60 + 33 + 28 = 121
  let p = g.state.players[0];
  assert.equal(p.successes, 1);
  assert.equal(p.target, 122);
  assert.equal(p.score, 122);
  assert.equal(p.highest, 121);
  // 122 nicht geschafft: drei Aufnahmen, dann gleiches Ziel (Standard)
  visit(g, 'S20', 'S20', 'S20'); // 62 Rest
  assert.equal(g.state.players[0].score, 62);
  visit(g, 'S20', 'S1', 'S1');   // 40
  assert.equal(g.dartsLeft(), 3);
  visit(g, 'S20', 'S10', 'S1');  // 9 Darts vorbei
  p = g.state.players[0];
  assert.equal(p.round, 2);
  assert.equal(p.target, 122, 'Fehlversuch: Ziel bleibt');
  assert.equal(p.score, 122);
  // Bust zählt als Aufnahme, Rest zurück
  visit(g, 'T20', 'T20');        // 2 Rest
  visit(g, 'S2');                // Bust (Rest 0 ohne Doppel)
  assert.equal(g.state.players[0].score, 2);
  visit(g, 'D1');                // Checkout im dritten Versuch, Aufnahme 3
  assert.ok(g.state.finished);
  assert.equal(g.state.winner, 0);
  const st = g.playerStats(0);
  assert.equal(st.successes, 2);
  assert.equal(st.attempts, 3);
  assert.equal(st.highest, 122);
  assert.equal(st.successRate, 66.7);
});

test('121: „zurück auf Start“, Wechsel der Spieler je Aufnahme, Höchstgrenze 170', () => {
  const g = new Checkout121Game({ players: ['A', 'B'], coRounds: 2, coFail: 'reset', coStart: 170 });
  visit(g, 'T20', 'T20', 'Bull'); // A: 170 geschafft → bleibt 170
  assert.equal(g.state.players[0].target, 170);
  assert.equal(g.state.current, 1);
  visit(g, 'S1');                 // B Aufnahme 1
  assert.equal(g.state.current, 0, 'abwechselnd je Aufnahme');
  const g2 = new Checkout121Game({ players: ['A'], coRounds: 3, coFail: 'reset', coStart: 121 });
  visit(g2, 'T20', 'T11', 'D14'); // 121 ✓ → 122
  visit(g2); visit(g2); visit(g2); // 9 Darts daneben
  assert.equal(g2.state.players[0].target, 121, 'zurück auf Start');
  assert.equal(g2.state.players[0].darts, 12, 'fehlende Darts zählen');
});

test('121: Checkout-Hinweis, keine Summen-Eingabe, Rückgängig per Replay', () => {
  const g = new Checkout121Game({ players: ['A'] });
  assert.deepEqual(g.summary().checkout, ['T20', 'T15', 'D8']);
  assert.equal(g.total(60), false);
  d(g, 'T20');
  assert.equal(g.state.players[0].score, 61);
  g.undo();
  assert.equal(g.state.players[0].score, 121);
  assert.match(g.hint(g.summary()), /Ziel 121 · noch 9 Darts/);
});

test("Bob's 27: Doppel zählen doppelt, ohne Treffer Abzug, unter 0 ausgeschieden", () => {
  const g = new Bobs27Game({ players: ['A', 'B'] });
  assert.equal(g.state.players[0].score, 27);
  visit(g, 'D1', 'D1', 'S1');    // A: +2 +2 = 31
  assert.equal(g.state.players[0].score, 31);
  visit(g, 'S1', 'S1', 'T1');    // B: kein Doppel → −2 = 25
  assert.equal(g.state.players[1].score, 25);
  assert.equal(g.state.turns.at(-1).penalty, 2);
  // B fällt bis D7 unter 0 (25 − 4 − 6 − 8 − 10 = −3)
  for (let r = 2; r <= 5; r++) { visit(g, `D${r}`); visit(g); }
  assert.ok(g.state.players[1].out, 'B unter 0 → raus');
  assert.equal(g.state.players[1].score, -3);
  assert.equal(g.state.current, 0);
  visit(g, 'D6');
  assert.equal(g.state.current, 0, 'ausgeschiedene Spieler werden übersprungen');
  // A trifft nichts mehr: 71 → 57 → 41 → 23 → 3 → −19 bei D11 → auch raus, Spiel vorbei
  while (!g.state.finished) visit(g);
  assert.ok(g.state.players[0].out);
  assert.equal(g.state.players[0].score, -19);
  assert.equal(g.playerStats(0).reached, 'D11');
  assert.equal(g.state.winner, 1, 'höherer (weniger negativer) Stand gewinnt');
  assert.equal(g.rounds, 21);
});

test("Bob's 27: weiter bei Minus, ohne Bull", () => {
  const g = new Bobs27Game({ players: ['A'], bobsMinus: true, bobsBull: false });
  for (let r = 0; r < 20; r++) visit(g);
  assert.ok(g.state.finished);
  assert.equal(g.state.players[0].score, 27 - 420);
  assert.equal(g.state.players[0].out, false);
});

test('Shanghai: nur die Rundenzahl zählt, Shanghai gewinnt sofort', () => {
  const g = new ShanghaiGame({ players: ['A', 'B'] });
  visit(g, 'T1', 'S1', 'S20');  // A: 3 + 1 = 4
  assert.equal(g.state.players[0].score, 4);
  visit(g, 'S1');               // B: 1
  d(g, 'S2'); d(g, 'D2');
  assert.equal(g.state.finished, false);
  d(g, 'T2');                   // A: Shanghai in Runde 2
  assert.ok(g.state.finished);
  assert.equal(g.state.winner, 0);
  assert.ok(g.state.turns.at(-1).checkout);
  assert.equal(g.speech(g.summary(), 'de'), 'Shanghai!');
  // ohne Sofortsieg: 7 Runden, Punkte entscheiden
  const h = new ShanghaiGame({ players: ['A', 'B'], shWin: false });
  for (let r = 1; r <= 7; r++) { visit(h, `S${r}`, `D${r}`, `T${r}`); visit(h, `S${r}`); }
  assert.ok(h.state.finished);
  assert.equal(h.state.players[0].score, 6 * 28);
  assert.equal(h.state.winner, 0);
});

test('Halve-It: Ziele, Doppel/Triple/Bull-Runden, ohne Treffer halbiert', () => {
  const g = new HalveItGame({ players: ['A'] });
  assert.equal(g.rounds, HALVE_IT_TARGETS.length);
  visit(g, 'T12', 'S12', 'S5'); // 36 + 12 = 48
  assert.equal(g.state.players[0].score, 48);
  visit(g, 'S20');              // 13 verfehlt → 24
  assert.equal(g.state.players[0].score, 24);
  assert.ok(g.state.turns.at(-1).halved);
  visit(g, 'S14');              // 38
  visit(g, 'D20', 'Bull');      // Doppel-Runde: D20 = 40, Bull (Doppel) = 50 → 128
  assert.equal(g.state.players[0].score, 128);
  visit(g); visit(g); visit(g); // 15,16,17 verfehlt → 64, 32, 16
  assert.equal(g.state.players[0].score, 16);
  visit(g, 'T19');              // Triple-Runde: 57 → 73
  assert.equal(g.state.players[0].score, 73);
  visit(g); visit(g); visit(g); // 18,19,20 → 36, 18, 9
  visit(g, 'S25');              // Bull-Runde: 25 → 34
  assert.ok(g.state.finished);
  assert.equal(g.state.players[0].score, 34);
  assert.equal(g.playerStats(0).halved, 7);
  assert.deepEqual(g.boardTarget(), null, 'nach Spielende kein Ziel');
  const g2 = new HalveItGame({ players: ['A'] });
  for (let i = 0; i < 3; i++) visit(g2, `S${12 + i}`);
  assert.deepEqual(g2.boardTarget(), { number: 'D', hit: 'double' });
});

test('Highscore: alle Punkte, Summen-Eingabe, Statistik', () => {
  const g = new HighscoreGame({ players: ['A', 'B'], hsRounds: 2 });
  visit(g, 'T20', 'T20', 'T20');
  assert.equal(g.total(100), true, 'Summe für B');
  g.next();
  assert.equal(g.state.players[1].score, 100);
  visit(g, 'S1');
  assert.equal(g.total(26), true);
  g.next();
  assert.ok(g.state.finished);
  assert.equal(g.state.winner, 0);
  const a = g.playerStats(0);
  assert.equal(a.score, 181);
  assert.equal(a.s180, 1);
  assert.equal(a.perTurn, 90.5);
  assert.equal(g.playerStats(1).score, 126);
});

test('Nicht erkannter Dart: zählt nichts, „Weiter“ gesperrt, Eintragen rechnet neu', () => {
  const g = new HalveItGame({ players: ['A'] });
  d(g, 'S12');
  g.unknownDart({ guesses: ['S12', 'S5'] });
  d(g, 'S12');
  assert.equal(g.state.players[0].score, 12, 'Dart nach dem unbekannten wartet');
  assert.equal(g.next(), false);
  g.correct(1, parseSegment('T12'));
  assert.equal(g.state.players[0].score, 12 + 36 + 12);
  assert.equal(g.next(), true);
});

test('Gleiche Dart-Kennung zählt nie zweimal; Replay nach JSON gleich', () => {
  for (const mode of ['c121', 'bobs27', 'shanghai', 'halveit', 'highscore']) {
    const g = createGame({ mode, players: ['A', 'B'] });
    assert.equal(d(g, 'D1', { rid: 'x1' }), true);
    assert.equal(d(g, 'D1', { rid: 'x1' }), false, mode);
    d(g, 'S12'); g.next(); d(g, 'T20'); g.next(); d(g, 'D2');
    const h = gameFromJSON(JSON.parse(JSON.stringify(g.toJSON())));
    assert.deepEqual(h.summary().players, g.summary().players, mode);
    assert.equal(h.constructor, g.constructor);
  }
});

test('Bot spielt jeden Modus regelkonform bis zum Ende', () => {
  for (const mode of ['c121', 'bobs27', 'shanghai', 'halveit', 'highscore']) {
    const g = createGame({ mode, players: ['Bot', 'Bot 2'], coRounds: 3 });
    const rng = mulberry32(7);
    let guard = 0;
    while (!g.state.finished && guard++ < 2000) {
      if (g.state.turn.complete) { g.next(); continue; }
      const t = botDart(g, 5, rng);
      g.dart(t.segment, { point: t.point, source: 'bot' });
    }
    assert.ok(g.state.finished, mode);
    assert.ok(g.state.winner === 0 || g.state.winner === 1);
  }
});

test('Starker Bot trifft bei Bob’s 27 mehr Doppel als ein Anfänger', () => {
  const play = (lvl) => {
    let hits = 0;
    for (let k = 0; k < 20; k++) {
      const g = new Bobs27Game({ players: ['Bot'], bobsMinus: true });
      const rng = mulberry32(100 + k);
      while (!g.state.finished) { if (g.state.turn.complete) { g.next(); continue; } const t = botDart(g, lvl, rng); g.dart(t.segment, { point: t.point }); }
      hits += g.playerStats(0).hits;
    }
    return hits;
  };
  assert.ok(play(6) > play(1) * 2);
});

test('121 spielt immer Double Out – auch wenn für X01 Single/Master Out eingestellt ist', () => {
  for (const outMode of ['single', 'master']) {
    const g = createGame({ mode: 'c121', coStart: 61, outMode, inMode: 'double', players: ['A'] });
    assert.equal(g.config.outMode, 'double');
    assert.equal(g.config.inMode, 'single');
    visit(g, 'T20', 'S1'); // Rest 0 mit Single → bei Double Out Bust
    assert.equal(g.state.players[0].successes, 0);
    assert.equal(g.state.turns[0].bust, true);
  }
});

test('Online-Lobby: 121 trifft nur Spieler mit gleich vielen Aufnahmen je Versuch', () => {
  const base = { mode: 'c121', coStart: 121, coRounds: 10, coFail: 'stay' };
  assert.notEqual(trainingLobbyKey({ ...base, coVisits: 2 }), trainingLobbyKey({ ...base, coVisits: 3 }));
  assert.equal(trainingLobbyKey({ ...base, coVisits: 3 }), trainingLobbyKey({ ...base }));
});

// ---------------------------------------------------------------- Checkout-Trainer
import { CheckoutTrainerGame, checkoutPool, CT_RANGES } from '../js/training.js';
import { checkoutRoute } from '../js/game.js';

test('Checkout-Trainer: Zufallsfolge fest je Spiel, für alle Spieler gleich, nur machbare Finishes', () => {
  const g = createGame({ mode: 'cotrain', players: ['A', 'B'], id: 'spiel-42' });
  assert.ok(g instanceof CheckoutTrainerGame);
  assert.equal(g.config.outMode, 'double');
  const seq = [...Array(20)].map((_, k) => g.targetFor(k));
  // gleiche ID → gleiche Folge (Replay, Neuladen, Online-Gegner)
  const g2 = createGame({ mode: 'cotrain', players: ['X'], id: 'spiel-42' });
  assert.deepEqual([...Array(20)].map((_, k) => g2.targetFor(k)), seq);
  // andere ID → andere Folge
  const g3 = createGame({ mode: 'cotrain', players: ['X'], id: 'spiel-43' });
  assert.notDeepEqual([...Array(20)].map((_, k) => g3.targetFor(k)), seq);
  for (let k = 1; k < seq.length; k++) assert.notEqual(seq[k], seq[k - 1], 'nie zweimal hintereinander dasselbe Finish');
  for (const n of seq) assert.ok(checkoutRoute(n, 3, 'double'), `${n} ist mit 3 Darts machbar`);
  // Bogey-Zahlen und Bereichsgrenzen
  for (const r of Object.keys(CT_RANGES)) {
    const pool = checkoutPool(r);
    for (const bogey of [159, 162, 163, 165, 166, 168, 169]) assert.ok(!pool.includes(bogey));
    assert.ok(pool.every((n) => n >= CT_RANGES[r][0] && n <= CT_RANGES[r][1]));
  }
  assert.deepEqual(checkoutPool('low'), [...Array(39)].map((_, i) => i + 2));
  // beide Spieler beginnen mit demselben Finish
  assert.equal(g.state.players[0].target, seq[0]);
  assert.equal(g.state.players[1].target, seq[0]);
});

test('Checkout-Trainer: geschafft/verfehlt, Darts je Checkout, Auswertung je Bereich, Ende und Sieger', () => {
  // Folge suchen, die mit einem leichten Finish beginnt (Test bleibt unabhängig vom Zufall)
  let id = 0, g;
  do { g = createGame({ mode: 'cotrain', ctRange: 'low', ctRounds: 3, players: ['A', 'B'], id: `t${id++}` }); } while (g.targetFor(0) % 2);
  const t0 = g.targetFor(0), t1 = g.targetFor(1), t2 = g.targetFor(2);
  // A checkt den ersten mit einem Dart aus, B verfehlt
  d(g, `D${t0 / 2}`);
  assert.equal(g.state.turn.checkout, true);
  assert.equal(g.canThrow(), false);
  g.next();
  assert.equal(g.state.players[0].target, t1, 'nächstes Finish aus der Folge');
  visit(g, 'S1', 'S1', 'S1'); // B: Rest t0-3 (oder Bust) → Versuch vorbei (1 Aufnahme)
  assert.equal(g.state.players[1].attempts.length, 1);
  assert.equal(g.state.players[1].attempts[0].ok, false);
  assert.equal(g.state.players[1].target, t1, 'B bekommt dasselbe nächste Finish');
  // restliche Versuche verfehlen
  for (let k = 0; k < 4; k++) visit(g, 'Miss');
  assert.equal(g.state.finished, true);
  assert.equal(g.state.winner, 0);
  const st = g.playerStats(0);
  assert.equal(st.successes, 1); assert.equal(st.attempts, 3);
  assert.equal(st.successRate, 33.3); assert.equal(st.result, 33.3);
  assert.equal(st.dartsPerCheckout, 1);
  assert.equal(st.highest, t0);
  assert.equal(st.b2, '1/3');
  assert.equal(st.b41, null);
  assert.deepEqual(g.state.players[0].attempts.map((a) => a.target), [t0, t1, t2]);
  // Replay/JSON identisch
  const r = gameFromJSON(JSON.parse(JSON.stringify(g.toJSON())));
  assert.deepEqual(r.playerStats(0), st);
});

test('Checkout-Trainer: mehrere Aufnahmen je Finish, Summen-Eingabe aus, Lobby-Schlüssel, Beschreibung', () => {
  const g = createGame({ mode: 'cotrain', ctVisits: 2, ctRounds: 1, players: ['A'], id: 'v2' });
  assert.equal(g.dartsLeft(), 6);
  visit(g, 'Miss', 'Miss', 'Miss');
  assert.equal(g.state.finished, false);
  assert.equal(g.dartsLeft(), 3);
  assert.equal(g.total(60), false);
  visit(g, 'Miss');
  assert.equal(g.state.finished, true);
  assert.equal(g.state.players[0].attempts[0].darts, 6);
  assert.notEqual(trainingLobbyKey({ mode: 'cotrain', ctRange: 'low' }), trainingLobbyKey({ mode: 'cotrain', ctRange: 'high' }));
  assert.equal(trainingLobbyKey({ mode: 'cotrain' }), 'ct-all-20-1');
  assert.match(describeTraining({ mode: 'cotrain', ctRange: 'mid', ctRounds: 30 }), /Checkout-Trainer \(41–100, 30 Finishes\)/);
  assert.ok(isTrainingMode('cotrain'));
});

test('121/Checkout-Trainer: nach dem letzten Versuch bleiben Ziel und Rest stehen, keine Darts mehr übrig', () => {
  const g = new Checkout121Game({ players: ['A', 'B'], coRounds: 1, coVisits: 1, coStart: 40 });
  visit(g, 'D20');                                   // A schafft die 40 im einzigen Versuch
  const [a] = g.summary().players;
  assert.equal(a.target, 40, 'kein Ziel 41, das nie gespielt wird');
  assert.equal(a.score, 0);
  assert.equal(g.dartsLeft(0), 0);
  assert.ok(g.chips(0).includes('Darts übrig 0'));
  assert.equal(g.avgBox(0).bigLabel, 'letztes Ziel');
  visit(g, 'S10', 'Miss', 'Miss');                   // B verfehlt
  assert.ok(g.state.finished);
  const sum = g.summary();
  assert.equal(sum.players[1].score, 30, 'Rest des letzten Versuchs');
  assert.equal(sum.turn.score, 10, 'Punkte der letzten Aufnahme');
  // Checkout mit dem letzten Dart des Spiels: Punkte der Aufnahme richtig
  const f = new Checkout121Game({ players: ['A'], coRounds: 1, coVisits: 3, coStart: 40 });
  visit(f, 'D20');
  assert.ok(f.state.finished);
  assert.equal(f.summary().turn.score, 40);
  assert.equal(f.dartsLeft(0), 0);
  // dazwischen wird weiter ein neues Ziel gesetzt
  const h = new Checkout121Game({ players: ['A'], coRounds: 2, coVisits: 1, coStart: 40 });
  visit(h, 'D20');
  assert.equal(h.summary().players[0].target, 41);
  assert.equal(h.dartsLeft(0), 3);
});

test('121/Checkout-Trainer: geschafftes Finish wird nicht als gewonnenes Leg angesagt', () => {
  const g = new Checkout121Game({ players: ['A'], coStart: 40 });
  assert.equal(g.speech(g.summary(), 'de'), null, 'sonst übliche Ansage');
  d(g, 'D20');
  assert.equal(g.speech(g.summary(), 'de'), 'Geschafft');
  assert.equal(g.speech(g.summary(), 'en'), 'Checkout');
});

test('Rundenspiele: nach dem Ende die gespielte Runde, kein nächstes Ziel mehr', () => {
  const g = new ShanghaiGame({ players: ['A', 'B'] });
  assert.deepEqual(g.chips(0).slice(0, 2), ['Runde 1/7', 'Ziel 1']);
  for (const x of ['S1', 'D1', 'T1']) d(g, x);       // Shanghai: gewinnt sofort in Runde 1
  assert.ok(g.state.finished);
  assert.deepEqual(g.chips(0), ['Runde 1/7', 'Ziel –', 'Treffer 100.0 %', 'Darts 3'], 'nicht „Runde 2/7 · Ziel 2“');
  assert.deepEqual(g.chips(1).slice(0, 2), ['Runde 1/7', 'Ziel –']);
  const h = new ShanghaiGame({ players: ['A'] });
  for (let r = 1; r <= 7; r++) visit(h, `S${r}`, 'Miss', 'Miss');
  assert.ok(h.state.finished);
  assert.deepEqual(h.chips(0).slice(0, 2), ['Runde 7/7', 'Ziel ✓']);
  const b = new Bobs27Game({ players: ['A', 'B'] }); // 27 − 2 − 4 − 6 − 8 − 10 → in Runde 5 ausgeschieden
  for (let r = 1; r <= 5; r++) { visit(b, 'Miss', 'Miss', 'Miss'); visit(b, `D${r}`, 'Miss', 'Miss'); }
  assert.ok(b.state.players[0].out && !b.state.finished);
  assert.equal(b.chips(0)[1], 'Ziel –');
  assert.equal(b.roundInfo(0), 'Runde 5/21');
  assert.deepEqual(b.chips(1).slice(0, 2), ['Runde 6/21', 'Ziel D6']);
});

test('Highscore: Ø pro Aufnahme zählt nur fertige Aufnahmen', () => {
  const g = new HighscoreGame({ players: ['A'], hsRounds: 5 });
  visit(g, 'T20', 'T20', 'T20');
  d(g, 'T20');                                       // zweite Aufnahme läuft
  assert.equal(g.playerStats(0).perTurn, 180, 'nicht 240');
  assert.ok(g.chips(0).includes('Ø 180.0 / Aufnahme'), g.chips(0).join(' | '));
  assert.equal(g.playerStats(0).score, 240, 'Punkte laufend');
});
