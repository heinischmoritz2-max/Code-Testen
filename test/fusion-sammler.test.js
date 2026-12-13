// Zeitfenster-Sammler der Fusion: kein Dart darf doppelt gezählt werden – auch nicht, wenn eine Kamera
// ihre Meldung verspätet, doppelt oder nach einem Verbindungsabbruch schickt. Schnelle echte Würfe zählen trotzdem.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FusionCollector } from '../js/fusion.js';
import { scoreAt } from '../js/board.js';

// T20 und S1 in Brettkoordinaten (mm)
const T20 = { x: 0, y: -103 };
const S1 = { x: 30, y: -120 };
const det = (camId, tip, extra = {}) => ({ camId, tip, tail: { x: tip.x + 5, y: tip.y + 60 }, confidence: 0.8, errMm: 0.8, ...extra });

function setup({ cams = 2, offsets = {} } = {}) {
  let t = 100000;
  const out = { darts: [], late: [], drops: [] };
  const c = new FusionCollector({
    windowMs: 900,
    expectedCams: () => cams,
    now: () => t,
    clockOffset: (id) => (id in offsets ? offsets[id] : 0),
    onResult: (res, dets) => out.darts.push({ res, cams: dets.map((d) => d.camId) }),
    onLate: (d, info) => out.late.push({ cam: d.camId, ...info }),
    onDrop: (d, why) => out.drops.push(why),
  });
  return { c, out, at: (ms) => { t = 100000 + ms; }, now: () => t };
}

test('Nachweis Fehler: iPhone meldet denselben Dart 1,4 s nach dem iPad → nur EIN Dart', () => {
  // iPhone-Uhr geht 250 ms vor (Kamera minus iPad = +250)
  const { c, out, at } = setup({ offsets: { iphone: 250 } });
  at(0); assert.equal(c.add(det('ipad', T20, { id: 'a-1', detectedAt: 100000 })), 'queued');
  at(900); c.flush(); // Zeitfenster abgelaufen, nur das iPad hat gemeldet
  assert.equal(out.darts.length, 1);
  // iPhone hat den Dart 300 ms nach dem iPad erkannt (in seiner Uhr), die Nachricht kommt aber erst jetzt an
  at(1400); const r = c.add(det('iphone', { x: 0.4, y: -102.8 }, { id: 'b-1', detectedAt: 100000 + 300 + 250 }));
  assert.equal(r, 'late');
  c.flush();
  assert.equal(out.darts.length, 1, 'kein zweiter Dart');
  assert.deepEqual(out.late, [{ cam: 'iphone', agrees: true, point: out.darts[0].res.point }]);
  c.clear();
});

test('Späte Meldung, die woanders liegt: kein neuer Dart, aber als Abweichung gemeldet', () => {
  const { c, out, at } = setup();
  at(0); c.add(det('ipad', T20, { id: 'a-1', detectedAt: 100000 }));
  at(900); c.flush();
  at(1300); assert.equal(c.add(det('iphone', S1, { id: 'b-1', detectedAt: 100500 })), 'late');
  c.flush();
  assert.equal(out.darts.length, 1);
  assert.equal(out.late[0].agrees, false);
  c.clear();
});

test('Schneller Wurf: Kamera A sieht nur Dart 1, Kamera B nur Dart 2 (1,2 s später, anderes Feld) → zwei Darts', () => {
  // Nachweis Fehler: B's Meldung zu Dart 2 wurde als „späte Meldung“ an Dart 1 gehängt → Dart 2 fehlte
  const { c, out, at } = setup();
  at(0); c.add(det('ipad', T20, { id: 'a-1', detectedAt: 100000 }));
  at(900); c.flush();
  at(1250); assert.equal(c.add(det('iphone', S1, { id: 'b-1', detectedAt: 101200 })), 'queued');
  at(2150); c.flush();
  assert.equal(out.darts.length, 2, 'Dart 2 darf nicht verschluckt werden');
  assert.deepEqual(out.darts.map((d) => scoreAt(d.res.point.x, d.res.point.y).name), ['T20', 'S1']);
  assert.equal(out.late.length, 0);
});

test('Späte Meldung 1,2 s danach an derselben Stelle → derselbe Dart (kein zweiter)', () => {
  const { c, out, at } = setup();
  at(0); c.add(det('ipad', T20, { id: 'a-1', detectedAt: 100000 }));
  at(900); c.flush();
  at(1900); assert.equal(c.add(det('iphone', { x: 1, y: -102 }, { id: 'b-1', detectedAt: 101200 })), 'late');
  assert.equal(out.darts.length, 1);
  assert.equal(out.late[0].agrees, true);
});

test('Dieselbe Meldung doppelt zugestellt → einmal gezählt', () => {
  const { c, out, at } = setup({ cams: 1 });
  at(0); assert.equal(c.add(det('ipad', T20, { id: 'a-1', detectedAt: 100000 })), 'flushed');
  at(50); assert.equal(c.add(det('ipad', T20, { id: 'a-1', detectedAt: 100000 })), 'duplicate');
  assert.equal(out.darts.length, 1);
  assert.deepEqual(out.drops, ['duplicate']);
});

test('Drei echte Würfe schnell hintereinander (1,6 s Abstand) werden alle gezählt', () => {
  const { c, out, at } = setup({ cams: 1 });
  [0, 1600, 3200].forEach((ms, i) => { at(ms); c.add(det('ipad', i === 1 ? S1 : T20, { id: `a-${i}`, detectedAt: 100000 + ms })); });
  assert.equal(out.darts.length, 3);
  assert.deepEqual(out.darts.map((d) => scoreAt(d.res.point.x, d.res.point.y).name), ['T20', 'S1', 'T20']);
});

test('Zwei Kameras, zwei schnelle Würfe: jede Kamera trägt zu jedem Dart einmal bei → zwei Darts', () => {
  const { c, out, at } = setup();
  at(0); c.add(det('ipad', T20, { id: 'a-1', detectedAt: 100000 }));
  at(200); c.add(det('iphone', T20, { id: 'b-1', detectedAt: 100150 }));
  at(1800); c.add(det('ipad', S1, { id: 'a-2', detectedAt: 101800 }));
  at(1950); c.add(det('iphone', S1, { id: 'b-2', detectedAt: 101900 }));
  assert.equal(out.darts.length, 2);
  assert.deepEqual(out.darts.map((d) => d.cams.sort().join('+')), ['ipad+iphone', 'ipad+iphone']);
});

test('Kamera B hat Dart 1 verpasst und meldet erst Dart 2 (3 s später) → neuer Dart, nicht verschluckt', () => {
  const { c, out, at } = setup();
  at(0); c.add(det('ipad', T20, { id: 'a-1', detectedAt: 100000 }));
  at(900); c.flush();
  at(3000); assert.equal(c.add(det('iphone', S1, { id: 'b-1', detectedAt: 103000 })), 'queued');
  at(3900); c.flush();
  assert.equal(out.darts.length, 2);
  c.clear();
});

test('Veraltete Meldung (vor 8 s erkannt, z. B. nach Verbindungsabbruch nachgereicht) → nicht gewertet', () => {
  const { c, out, at } = setup({ cams: 1 });
  at(10000); assert.equal(c.add(det('iphone', T20, { id: 'b-9', detectedAt: 102000 })), 'stale');
  assert.equal(out.darts.length, 0);
  assert.deepEqual(out.drops, ['stale']);
});

test('Uhr der Kamera unbekannt → Ankunftszeit zählt (späte Meldung kurz danach gehört zum selben Dart)', () => {
  const { c, out, at } = setup({ offsets: { iphone: null } });
  at(0); c.add(det('ipad', T20, { id: 'a-1', detectedAt: 100000 }));
  at(900); c.flush();
  at(1200); assert.equal(c.add(det('iphone', T20, { id: 'b-1', detectedAt: 5 })), 'late');
  assert.equal(out.darts.length, 1);
  c.clear();
});

test('Meldungen ohne Kennung (ältere Geräte-Version) funktionieren weiter', () => {
  const { c, out, at } = setup({ cams: 1 });
  at(0); c.add(det('ipad', T20));
  at(2000); c.add(det('ipad', S1));
  assert.equal(out.darts.length, 2);
});

test('Ergebnis trägt den frühesten Erkennungszeitpunkt (für die Zuordnung zur richtigen Aufnahme)', () => {
  const { c, out, at } = setup({ offsets: { iphone: 250 } });
  at(400); c.add(det('ipad', T20, { id: 'a-1', detectedAt: 100300 }));
  at(600); c.add(det('iphone', T20, { id: 'b-1', detectedAt: 100100 + 250 }));
  assert.equal(out.darts.length, 1);
  assert.equal(out.darts[0].res.detectedAt, 100100);
});
