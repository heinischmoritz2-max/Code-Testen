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

test('Drahtregel-Auswertung: empfiehlt lockerer nur ohne einen einzigen Fehler und mit genug Darts', async () => {
  const { wireRuleReport, WIRE_MIN_DARTS } = await import('../js/measure.js');
  const rec = (margin, errMm, ok = true, reasons = []) => ({ kind: 'detected', margin, errMm, reasons, outcome: ok ? 'ok' : 'corrected', predicted: { name: 'S20' }, final: { name: ok ? 'S20' : 'S1' } });
  // 160 weit weg (alle Regeln), 40 knapp: nur mit „mittel“/„locker“ automatisch (1 mm Fehler: streng 3 mm, mittel 2 mm, locker 1,5 mm)
  const far = Array.from({ length: 160 }, () => rec(6, 1));
  const near = Array.from({ length: 40 }, () => rec(2.2, 1, true, ['nahe am Draht']));
  let w = wireRuleReport([...far, ...near]);
  assert.equal(w.darts, 200);
  assert.equal(w.recommend, 'locker');
  const mittel = w.rules.find((r) => r.id === 'mittel');
  assert.equal(mittel.auto, 200); assert.equal(mittel.neu, 40); assert.equal(mittel.wrong, 0);
  // ein einziger falscher knapper Dart → zurück auf streng
  w = wireRuleReport([...far, ...near, rec(2.2, 1, false, ['nahe am Draht'])]);
  assert.equal(w.recommend, 'streng');
  assert.match(w.why, /falsch/);
  // zu wenig Daten → streng
  w = wireRuleReport(near.slice(0, 20));
  assert.equal(w.recommend, 'streng');
  assert.match(w.why, new RegExp(`${WIRE_MIN_DARTS}`));
  // andere Gründe (verdeckt, uneinig) bleiben Rückfragen – egal welche Regel
  w = wireRuleReport([...far, ...Array.from({ length: 40 }, () => rec(5, 1, true, ['Spitze verdeckt']))]);
  assert.equal(w.rules.find((r) => r.id === 'locker').neu, 0);
  // ungeklärte Darts (nie eingetragen) zählen nicht
  assert.equal(wireRuleReport([{ ...rec(5, 1), outcome: 'unconfirmed' }]).darts, 0);
});

test('Fehlwurf: richtig erkannt und bestätigt ist kein Fehlalarm', () => {
  const m = new MeasureLog();
  m.setActive(true, 'x');
  const det = (rid, name) => m.detection(rid, { segment: { name }, point: { x: 0, y: 0 }, confidence: 0.9, method: 'single' });
  const by = (rid) => m.records.find((r) => r.rid === rid).outcome;
  det('a', 'Miss'); m.correction('a', { name: 'Miss', score: 0 });
  assert.equal(by('a'), 'confirmed');
  det('b', 'S5'); m.correction('b', { name: 'Miss', score: 0 });
  assert.equal(by('b'), 'removed');
  det('c', 'S5'); m.correction('c', { name: 'S20', score: 20 });
  assert.equal(by('c'), 'corrected');
});

test('Von Hand nachgetragener Dart: korrigieren und zurücknehmen verfälscht die Messung nicht', () => {
  let saved = null; const m = new MeasureLog({ load: () => null, save: (d) => { saved = structuredClone(d); } }); m.setActive(true, '');
  m.missed('a', parseSegment('S20'), null, 1);
  m.correction('a', parseSegment('T20'), { x: 0, y: -103 }); // vertippt → früher Absturz
  assert.equal(m.stats().gesamt.nichtErkannt, 1); assert.equal(m.records[0].final.name, 'T20'); assert.equal(m.records[0].outcome, 'missed');
  m.missed('b', parseSegment('S5'), null, 1); m.deleted('b'); // Eintrag zurückgenommen: war kein Dart
  m.missed('c', parseSegment('S1'), null, 1); m.correction('c', { name: 'Miss', score: 0 });
  assert.equal(m.stats().gesamt.nichtErkannt, 1); assert.equal(m.stats().gesamt.fehlalarme, 0); assert.equal(saved.records.length, 1);
});
