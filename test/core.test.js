import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreAt, parseSegment, centerOf, CALIBRATION_TARGETS } from '../js/board.js';
import { computeHomography, applyHomography, invertHomography } from '../js/homography.js';
import { X01Game, checkoutRoute } from '../js/game.js';
import { fuseDetections } from '../js/fusion.js';

test('Feldbestimmung', () => {
  assert.equal(scoreAt(0, 0).name, 'Bull');
  assert.equal(scoreAt(0, -10).name, '25');
  assert.equal(scoreAt(0, -103).name, 'T20');
  assert.equal(scoreAt(0, -166).name, 'D20');
  assert.equal(scoreAt(0, -175).name, 'Miss');
  assert.equal(scoreAt(166, 0).name, 'D6');
  assert.equal(scoreAt(0, 103).name, 'T3');
  assert.equal(scoreAt(-50, 0).name, 'S11');
  for (const n of [1, 5, 19, 14, 9]) for (const m of [1, 2, 3]) {
    const c = centerOf(n, m);
    assert.equal(scoreAt(c.x, c.y).score, n * m, `${n}x${m}`);
  }
  assert.equal(parseSegment('t19').score, 57);
  assert.equal(parseSegment('Bull').score, 50);
  assert.equal(parseSegment('x'), null);
});

test('Homographie Hin- und Rückweg', () => {
  const img = [{ x: 0.5, y: 0.12 }, { x: 0.86, y: 0.48 }, { x: 0.52, y: 0.9 }, { x: 0.15, y: 0.5 }];
  const H = computeHomography(img, CALIBRATION_TARGETS);
  for (let i = 0; i < 4; i++) {
    const p = applyHomography(H, img[i]);
    assert.ok(Math.abs(p.x - CALIBRATION_TARGETS[i].x) < 1e-6);
    assert.ok(Math.abs(p.y - CALIBRATION_TARGETS[i].y) < 1e-6);
  }
  const Hi = invertHomography(H);
  const q = applyHomography(Hi, applyHomography(H, { x: 0.4, y: 0.33 }));
  assert.ok(Math.abs(q.x - 0.4) < 1e-9 && Math.abs(q.y - 0.33) < 1e-9);
});

test('X01: Score, Bust, Checkout, Undo, Korrektur', () => {
  const g = new X01Game({ startScore: 101, players: ['A', 'B'] });
  g.dart(parseSegment('T20')); g.dart(parseSegment('S1')); g.dart(parseSegment('S20'));
  assert.equal(g.state.players[0].score, 20);
  assert.equal(g.dart(parseSegment('S1')), false, 'kein 4. Dart');
  g.next();
  assert.equal(g.state.current, 1);
  g.dart(parseSegment('T20')); g.dart(parseSegment('T20'));
  assert.equal(g.state.players[1].score, 101, 'Bust setzt zurück');
  assert.ok(g.state.turn.bust);
  g.next();
  g.dart(parseSegment('S20'));
  assert.equal(g.state.players[0].score, 20, 'S20 auf 20 ohne Doppel = Bust');
  g.correct(0, parseSegment('D10'));
  assert.ok(g.state.finished);
  assert.equal(g.state.winner, 0);
  g.undo();
  assert.equal(g.state.finished, false);
  const g2 = X01Game.fromJSON(JSON.parse(JSON.stringify(g)));
  assert.deepEqual(g2.summary(), g.summary());
});

test('Double-In und Legs', () => {
  const g = new X01Game({ startScore: 40, inMode: 'double', legsToWin: 2, players: ['A', 'B'] });
  g.dart(parseSegment('S20'));
  assert.equal(g.state.players[0].score, 40);
  g.dart(parseSegment('D10')); g.dart(parseSegment('D10'));
  assert.ok(g.state.legOver);
  g.next();
  assert.equal(g.state.current, 1, 'nächstes Leg beginnt der andere');
  assert.equal(g.state.players[0].legs, 1);
});

test('Checkout-Wege', () => {
  assert.deepEqual(checkoutRoute(170), ['T20', 'T20', 'Bull']);
  assert.deepEqual(checkoutRoute(40), ['D20']);
  assert.deepEqual(checkoutRoute(57, 2), ['S17', 'D20']);
  assert.deepEqual(checkoutRoute(100, 2), ['T20', 'D20']);
  assert.equal(checkoutRoute(169), null);
  assert.equal(checkoutRoute(159), null);
  for (let s = 2; s <= 170; s++) {
    const r = checkoutRoute(s);
    if (![169, 168, 166, 165, 163, 162, 159].includes(s)) assert.ok(r, `Checkout für ${s}`);
    if (r) {
      const sum = r.map((n) => parseSegment(n).score).reduce((a, b) => a + b, 0);
      assert.equal(sum, s);
      assert.equal(parseSegment(r.at(-1)).multiplier, 2);
    }
  }
});

test('Fusion zweier Kameras', () => {
  const a = { camId: 'a', tip: { x: 10, y: -100 }, tail: { x: 10, y: -60 }, confidence: 0.6 };
  const b = { camId: 'b', tip: { x: 30, y: -103 }, tail: { x: 70, y: -103 }, confidence: 0.5 };
  const r = fuseDetections([a, b]);
  assert.equal(r.method, 'intersection');
  assert.ok(Math.abs(r.point.x - 10) < 1e-6 && Math.abs(r.point.y + 103) < 1e-6);
  const c = fuseDetections([a, { ...b, tip: { x: 14, y: -100 } }]);
  assert.equal(c.method, 'average');
});

test('Average zählt laufende Aufnahme mit', () => {
  const g = new X01Game({ players: ['A'] });
  g.dart(parseSegment('T20'));
  assert.equal(g.average(0), 180);
  g.dart(parseSegment('S0') || parseSegment('Miss'));
  assert.equal(g.average(0), 90);
});

test('Unsichere Darts: markieren, bestätigen, korrigieren; Spiel-ID bleibt', () => {
  const g = new X01Game({ players: ['A', 'B'] });
  const id = g.config.id;
  assert.ok(id);
  g.dart(parseSegment('T20'), { uncertain: true, reasons: ['nahe am Draht'], source: 'camera' });
  g.dart(parseSegment('S5'), { uncertain: true, source: 'camera' });
  assert.deepEqual(g.uncertainDarts(), [0, 1]);
  g.confirm(0);
  assert.deepEqual(g.uncertainDarts(), [1]);
  assert.ok(g.state.turn.darts[0].confirmed);
  g.correct(1, parseSegment('S1'));
  assert.deepEqual(g.uncertainDarts(), []);
  assert.ok(g.state.turn.darts[1].corrected);
  assert.equal(g.dartAction(1).orig.n, 5);
  assert.equal(g.state.players[0].score, 501 - 61);
  assert.equal(X01Game.fromJSON(JSON.parse(JSON.stringify(g))).config.id, id);
});

import { wireDistance } from '../js/board.js';
test('Unsicherheit: Draht-Nähe und Kamera-Uneinigkeit', () => {
  const a = { camId: 'a', tip: { x: 0, y: -103 }, tail: { x: 0, y: -60 }, confidence: 0.8, errMm: 1 };
  assert.equal(fuseDetections([a]).uncertain, false, 'Mitte T20 ist sicher');
  const nearWire = { ...a, tip: { x: 0, y: -107.5 } };
  const r = fuseDetections([nearWire]);
  assert.equal(r.uncertain, true);
  assert.ok(r.reasons.includes('nahe am Draht'));
  const far = { camId: 'b', tip: { x: 60, y: 40 }, tail: { x: 61, y: 40.5 }, confidence: 0.5, errMm: 1 };
  assert.ok(fuseDetections([a, far]).reasons.includes('Kameras uneinig'));
  assert.ok(wireDistance(0, -103) > 3.9);
});

test('Nicht erkannter Dart zählt nichts, blockiert Weiter, wird nach Eintragen korrekt gewertet', () => {
  const g = new X01Game({ startScore: 60, players: ['A', 'B'] });
  g.dart(parseSegment('S20'));
  assert.ok(g.unknownDart({ guesses: ['S20', 'S1'], reasons: ['nahe am Draht'] }));
  assert.equal(g.state.players[0].score, 40, 'unbekannter Dart zählt 0');
  // Ein späterer D20 darf KEIN Checkout auslösen, solange Dart 2 unbekannt ist
  g.dart(parseSegment('D20'));
  assert.equal(g.state.legOver, false);
  assert.equal(g.state.players[0].score, 40);
  assert.equal(g.checkoutHint(), null);
  assert.equal(g.next(), false, 'Weiter blockiert');
  assert.deepEqual(g.unknownDarts(), [1]);
  // Spieler trägt ein: S20 → jetzt 60-20-20 = 20, D20 wäre Bust
  g.correct(1, parseSegment('S20'));
  assert.ok(g.state.turn.bust);
  assert.equal(g.state.players[0].score, 60);
  // stattdessen war es Daneben → D20 checkt 40 aus
  g.correct(1, parseSegment('Miss'));
  assert.ok(g.state.legOver);
  assert.equal(g.dartAction(1).orig.unknown, true);
});

test('Möglicher Abpraller nimmt dem Dart den Wert', () => {
  const g = new X01Game({ players: ['A'] });
  g.dart(parseSegment('T20'), { rid: 'x' });
  g.flag(0, 'abgeprallt?');
  assert.equal(g.state.players[0].score, 501);
  assert.deepEqual(g.state.turn.darts[0].guesses, ['T20', 'Miss']);
  g.correct(0, parseSegment('T20'));
  assert.equal(g.state.players[0].score, 441);
});

import { candidates } from '../js/fusion.js';
test('Kandidaten für unsichere Darts', () => {
  const a = { camId: 'a', tip: { x: 0, y: -107.5 }, tail: { x: 0, y: -60 }, confidence: 0.8, errMm: 1 };
  const r = fuseDetections([a]);
  assert.ok(r.uncertain);
  assert.equal(r.candidates[0], 'S20');
  assert.ok(r.candidates.includes('T20'));
});

test('Beginner, Summen-Eingabe, Statistik', () => {
  const g = new X01Game({ startScore: 141, players: ['A', 'B'], firstPlayer: 1 });
  assert.equal(g.state.current, 1, 'B beginnt nach dem Ausbullen');
  assert.equal(g.total(179), false, 'unmögliche Summe');
  assert.ok(g.total(100));
  assert.equal(g.state.players[1].score, 41);
  g.next();
  g.total(180); g.next();   // A: Bust? 141-180 <0 → Bust
  assert.equal(g.state.players[0].score, 141);
  g.total(41, { checkoutDarts: 1 });  // 41 mit 1 Dart unmöglich → Bust
  assert.ok(g.state.turn.bust);
  g.undo();
  g.total(41, { checkoutDarts: 2 });
  assert.ok(g.state.finished);
  assert.equal(g.state.winner, 1);
  const st = g.playerStats(1);
  assert.equal(st.darts, 5);
  assert.equal(st.highestCheckout, 41);
  assert.equal(st.average, +((141 / 5) * 3).toFixed(2));
  assert.equal(g.playerStats(0).s180, 0);
  // zweites Leg beginnt der andere Spieler
  const g2 = new X01Game({ startScore: 40, players: ['A', 'B'], firstPlayer: 1, legsToWin: 2 });
  g2.dart(parseSegment('D20')); g2.next();
  assert.equal(g2.state.current, 0);
});

test('Darts auf ein Finish und Checkout-Quote', () => {
  const g = new X01Game({ startScore: 40, players: ['A'] });
  g.dart(parseSegment('S20'));   // Rest 40 → Dart aufs Finish
  g.dart(parseSegment('S10'));   // Rest 20 → Dart aufs Finish
  g.dart(parseSegment('D5'));    // Rest 10 → Finish
  assert.ok(g.state.finished);
  const st = g.playerStats(0);
  assert.equal(st.dartsAtDouble, 3);
  assert.equal(st.checkoutPct, 33.3);
  assert.equal(st.first9, 40);
});

test('Summen-Aufnahme lässt sich nicht als Einzeldart „korrigieren“', () => {
  const g = new X01Game({ players: ['A'] });
  g.total(60);
  assert.equal(g.correct(0, parseSegment('T20')), false);
  assert.equal(g.state.players[0].score, 441);
});

test('„Weiter“ mit weniger als 3 Darts: fehlende Darts zählen als 0 (Schnitt, Darts, Verlauf)', () => {
  const g = new X01Game({ players: ['A', 'B'] });
  g.dart(parseSegment('T20')); g.dart(parseSegment('T20')); g.next();
  assert.equal(g.state.players[0].darts, 3);
  assert.equal(g.average(0), 120);
  assert.deepEqual(g.state.turns[0].darts, ['T20', 'T20', 'Miss']);
  assert.equal(g.state.turns[0].dartsUsed, 3);
  g.next(); // B wirft gar nicht → 3 Darts mit 0
  assert.equal(g.state.players[1].darts, 3);
  // Bust und Checkout beenden regulär früher – dort wird nichts aufgefüllt
  const h = new X01Game({ startScore: 40, players: ['A'] });
  h.dart(parseSegment('D20'));
  assert.equal(h.state.players[0].darts, 1);
  const k = new X01Game({ startScore: 40, players: ['A', 'B'] });
  k.dart(parseSegment('T20')); k.next();
  assert.equal(k.state.players[0].darts, 1, 'Bust: nur der geworfene Dart');
  // Rückgängig nimmt das Auffüllen wieder weg
  g.undo(); g.undo();
  assert.equal(g.state.players[0].darts, 2);
});
