import test from 'node:test';
import assert from 'node:assert/strict';
import { liveAverages, threeDartAvg, dartsNeeded, fmtAvg, speakAvg, fmtPct, fmtStat } from '../js/average.js';
import { X01Game } from '../js/game.js';
import { parseSegment } from '../js/board.js';

test('Rechner: Schnitt und benötigte Darts', () => {
  assert.equal(threeDartAvg(501, 18), 83.5);
  assert.equal(threeDartAvg(0, 0), null);
  assert.equal(dartsNeeded(501, 60), 26);
  assert.equal(dartsNeeded(501, 100.2), 15);
  assert.equal(fmtAvg(83.5), '83.5');
  assert.equal(fmtAvg(100), '100.0');
  assert.equal(fmtAvg(54.25), '54.3');
  assert.equal(fmtAvg(null), '–');
});

test('Live-Schnitt: Spiel, Leg, laufende Aufnahme, letzte 5, First 9, Prognose', () => {
  const g = new X01Game({ startScore: 301, players: ['A', 'B'], legsToWin: 2 });
  g.total(100); g.next();      // A 100
  g.total(60); g.next();       // B
  let a = liveAverages(g, 0);
  assert.equal(a.match, 100);
  assert.equal(a.leg, 100);
  g.dart(parseSegment('T20'));  // laufende Aufnahme: 60 mit 1 Dart
  a = liveAverages(g, 0);
  assert.equal(a.darts, 4);
  assert.equal(a.match, (160 / 4) * 3);
  assert.equal(a.rest, 141);
  assert.equal(a.projectedTurns, Math.ceil(141 / a.leg));
  // Unbekannter Dart zählt nicht in den Schnitt
  g.unknownDart({});
  assert.equal(liveAverages(g, 0).darts, 4);
  g.correct(1, parseSegment('S1'));
  g.dart(parseSegment('S20')); g.next();
  a = liveAverages(g, 0);
  assert.equal(a.match, (181 / 6) * 3);
  assert.equal(a.first9, (181 / 6) * 3);
  assert.equal(a.last5, (181 / 6) * 3);
});

test('Anzeige: Schnitte und Quoten mit einer Nachkommastelle und Punkt, Quoten mit Prozentzeichen', () => {
  assert.equal(fmtAvg(60.25), '60.3');
  assert.equal(fmtAvg(null), '–');
  assert.equal(fmtPct(100), '100.0 %');
  assert.equal(fmtPct(null), '–');
  assert.equal(fmtStat('successRate', 33.3), '33.3 %', 'Erfolgsquote (121, Checkout-Trainer) – früher ohne Prozentzeichen');
  assert.equal(fmtStat('hitRate', 75), '75.0 %');
  assert.equal(fmtStat('perTurn', 180), '180.0');
  assert.equal(fmtStat('dartsPerCheckout', 2.5), '2.5');
  assert.equal(fmtStat('mpr', 2.5), '2.50');
  assert.equal(fmtStat('darts', 18), '18');
  assert.equal(fmtStat('b41', '2/3'), '2/3');
  assert.equal(fmtStat('highest', null), '–');
});

test('Sprachausgabe ohne ,0', () => {
  assert.equal(speakAvg(100), '100');
  assert.equal(speakAvg(54.25), '54,3');
  assert.equal(speakAvg(54.25, 'en'), '54.3');
  assert.equal(speakAvg(60, 'en'), '60');
});

test('Live-Schnitt: nach einem nicht erkannten Dart zurückgestellte Darts zählen noch nicht', () => {
  const g = new X01Game({ players: ['A'] });
  g.dart(parseSegment('T20'));
  g.unknownDart({});
  g.dart(parseSegment('T20')); // steht erst fest, wenn Dart 2 eingetragen ist
  let a = liveAverages(g, 0);
  assert.equal(a.darts, 1);
  assert.equal(a.match, 180);
  g.correct(1, parseSegment('S5'));
  a = liveAverages(g, 0);
  assert.equal(a.darts, 3);
  assert.equal(a.match, 125);
});
