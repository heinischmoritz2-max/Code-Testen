import test from 'node:test';
import assert from 'node:assert/strict';
import { MeasureLog } from '../js/measure.js';
import { parseSegment } from '../js/board.js';

test('Messprotokoll: Kennzahlen', () => {
  let saved = null;
  const m = new MeasureLog({ load: () => null, save: (d) => { saved = d; } });
  m.setActive(true, 'Test');
  const det = (rid, name, extra = {}) => m.detection(rid, { segment: parseSegment(name), point: { x: 0, y: -103 }, cams: ['a'], confidence: 0.8, errMm: 1, latencyMs: 600, ...extra });
  det('1', 'T20');                                   // richtig
  det('2', 'T20'); m.correction('2', parseSegment('S20'), { x: 0, y: -110 }); // falsch sicher, 7 mm
  det('3', 'S1', { uncertain: true }); m.confirm('3');                  // unsicher, war richtig
  det('4', 'S5', { cams: ['a', 'b'] }); m.deleted('4');                 // Fehlalarm
  m.missed('5', parseSegment('D16'), null, 1);                          // nicht erkannt
  const s = m.stats().gesamt;
  assert.equal(s.erkannt, 3);
  assert.equal(s.nichtErkannt, 1);
  assert.equal(s.fehlalarme, 1);
  assert.equal(s.erkennungsrate, 75);
  assert.equal(s.sicherGewertet, 2);
  assert.equal(s.feldgenauigkeitSicher, 50);
  assert.equal(s.unsicherQuote, 33.3);
  assert.equal(s.unsicherAberRichtig, 100);
  assert.equal(s.medianSpitzenfehlerMm, 7);
  assert.equal(s.medianLatenzMs, 600);
  assert.equal(m.stats()['2 Kameras'].fehlalarme, 1);
  assert.equal(saved.records.length, 5);
  const reloaded = new MeasureLog({ load: () => saved, save: () => {} });
  assert.equal(reloaded.stats().gesamt.erkannt, 3);
  assert.ok(JSON.parse(m.exportJSON()).records.length === 5);
});

test('Messmodus: Auswertung je Anzahl aufgestellter Kameras (für den Vergleich von Aufstellungen)', () => {
  const m = new MeasureLog();
  m.setActive(true);
  const seg = { name: 'T20', score: 60 };
  m.detection('a', { segment: seg, point: { x: 0, y: -103 }, cams: ['k1', 'k2'], setup: 3, confidence: 0.9 });
  m.detection('b', { segment: seg, point: { x: 0, y: -103 }, cams: ['k1'], setup: 3, confidence: 0.9 }); // 1 von 3 sah den Dart
  m.detection('c', { segment: seg, point: { x: 0, y: -103 }, cams: ['k1', 'k2', 'k3', 'k4'], setup: 4, confidence: 0.9 });
  const st = m.stats();
  assert.equal(st['3 Kameras'].erkannt, 2);
  assert.equal(st['4 Kameras'].erkannt, 1);
  assert.equal(st.gesamt.erkannt, 3);
  assert.equal(st['1 Kamera'], undefined);
});
