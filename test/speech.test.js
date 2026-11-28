import test from 'node:test';
import assert from 'node:assert/strict';
import { dartPhrase, turnPhrase, phrase } from '../js/speech.js';
import { parseSegment } from '../js/board.js';

test('Ansagen Deutsch und Englisch', () => {
  assert.equal(dartPhrase('de', parseSegment('T20')), 'Triple 20');
  assert.equal(dartPhrase('de', parseSegment('D16')), 'Doppel 16');
  assert.equal(dartPhrase('en', parseSegment('D16')), 'Double 16');
  assert.equal(dartPhrase('en', parseSegment('Bull')), 'Bullseye');
  assert.equal(dartPhrase('de', parseSegment('Miss')), 'Daneben');
  assert.equal(dartPhrase('en', { unknown: true }), 'Score not identified');
  assert.equal(dartPhrase('de', { unknown: true }), 'Punkte nicht erkannt');
  assert.equal(turnPhrase('de', { score: 180 }), '180');
  assert.equal(turnPhrase('en', { score: 0 }), 'No score');
  assert.equal(turnPhrase('en', { bust: true }), 'Bust');
  assert.equal(turnPhrase('de', { checkout: true }, true), 'Spiel gewonnen');
  assert.equal(phrase('en', 'connected', 'Ben'), 'Connected to Ben');
});

test('Ansagen beim Ausbullen', () => {
  assert.equal(phrase('de', 'starts', 'Anna'), 'Anna beginnt');
  assert.equal(phrase('en', 'starts', 'Anna'), 'Anna to throw first');
  assert.equal(phrase('de', 'bullDistance', 'Ben', 12), 'Ben: 12 Millimeter');
});

test('Ansage Schnitt', () => {
  assert.equal(phrase('de', 'average', 'Anna', '54,3'), 'Anna, Schnitt 54,3');
  assert.equal(phrase('en', 'legAverage', 'Anna', '62.1'), 'Anna, leg average 62.1');
});

test('Ansagen Around the Clock', () => {
  assert.equal(phrase('de', 'atcTarget', '7'), 'Nächstes Ziel 7');
  assert.equal(phrase('de', 'atcTarget', 'D12'), 'Nächstes Ziel Doppel 12');
  assert.equal(phrase('en', 'atcTarget', 'Bull'), 'Next target bull');
  assert.equal(phrase('en', 'atcTarget', 'T5'), 'Next target treble 5');
});
