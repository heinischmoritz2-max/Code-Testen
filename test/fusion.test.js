// Mehrere Kameras (3–4): Mehrheit, Ausreißer, Achsenschnitt, nie raten bei Uneinigkeit
import test from 'node:test';
import assert from 'node:assert/strict';
import { fuseDetections, intersectAxes, assess } from '../js/fusion.js';
import { scoreAt } from '../js/board.js';

const det = (camId, x, y, tx, ty, extra = {}) => ({ camId, tip: { x, y }, tail: { x: tx, y: ty }, confidence: 0.7, errMm: 0.8, ...extra });
const near = (p, x, y, tol = 0.6) => Math.hypot(p.x - x, p.y - y) < tol;

test('3 Kameras einig → Mittelwert aller drei, sicher', () => {
  const r = fuseDetections([det('a', 0.3, -103, 0, -60), det('b', -0.2, -102.8, 40, -103), det('c', 0, -103.3, -40, -90)]);
  assert.equal(r.method, 'average');
  assert.equal(r.cams.length, 3);
  assert.deepEqual(r.ignored, []);
  assert.equal(r.uncertain, false);
  assert.equal(scoreAt(r.point.x, r.point.y).name, 'T20');
});

test('3 Kameras, eine weicht ab (z. B. verdeckt) → die zwei einigen zählen, die dritte wird überstimmt', () => {
  const r = fuseDetections([det('a', 0.2, -103, 0, -60), det('b', -0.3, -103.2, 40, -103), det('c', 30, -110, 60, -150, { confidence: 0.9 })]);
  assert.equal(r.method, 'average');
  assert.deepEqual(r.cams.sort(), ['a', 'b']);
  assert.deepEqual(r.ignored, ['c']);
  assert.equal(r.uncertain, false, JSON.stringify(r.reasons));
  assert.ok(near(r.point, 0, -103.1));
});

test('4 Kameras: 3 einig + 1 Ausreißer → Mehrheit der drei', () => {
  const r = fuseDetections([det('a', 0, -103, 0, -60), det('b', 0.4, -103, 40, -103), det('c', -0.3, -102.7, -40, -90), det('d', -50, 20, -70, 40)]);
  assert.equal(r.method, 'average');
  assert.equal(r.cams.length, 3);
  assert.deepEqual(r.ignored, ['d']);
  assert.equal(r.uncertain, false);
});

test('4 Kameras 2:2 uneinig, Achsen treffen sich in einem Punkt → Schnitt aller vier Achsen', () => {
  // wahre Spitze (0,-103). a,b sehen sie entlang der senkrechten Achse versetzt, c,d entlang der waagrechten
  const r = fuseDetections([det('a', 0, -100, 0, -60), det('b', 0, -100.5, 0, -50), det('c', 8, -103, 50, -103), det('d', 8.5, -103, 60, -103)]);
  assert.equal(r.method, 'intersection');
  assert.equal(r.cams.length, 4);
  assert.ok(near(r.point, 0, -103, 0.01), JSON.stringify(r.point));
  assert.equal(r.uncertain, false, JSON.stringify(r.reasons));
});

test('4 Kameras 2:2 uneinig und Achsen passen nicht → unsicher, nichts geraten', () => {
  const r = fuseDetections([det('a', 0, -103, 0, -60), det('b', 0.5, -103, 0.5, -60), det('c', 60, 40, 61, 40.5), det('d', 60.5, 40, 61.5, 40.5)]);
  assert.equal(r.uncertain, true);
  assert.ok(r.reasons.includes('Kameras uneinig'));
  assert.ok(r.candidates.length > 0);
});

test('4 Kameras: drei Achsen treffen sich, die vierte nicht → vierte fliegt raus', () => {
  // wahre Spitze (0,-103); Spitzen jeweils entlang der eigenen Achse versetzt, d liegt 9 mm daneben
  const r = fuseDetections([det('a', 0, -96, 0, -60), det('b', 9, -103, 50, -103), det('c', 6, -97, 40, -63), det('d', -9, -112, 40, -112)]);
  assert.equal(r.method, 'intersection');
  assert.deepEqual(r.cams.sort(), ['a', 'b', 'c']);
  assert.deepEqual(r.ignored, ['d']);
  assert.ok(near(r.point, 0, -103, 0.01), JSON.stringify(r.point));
});

test('3 Kameras, keine Spitzen einig und zwei Achsenpaare mit verschiedenen Feldern → unsicher', () => {
  // a∩b liegt in T20, a∩c in S20 – welche Kamera falsch liegt, ist nicht entscheidbar
  const r = fuseDetections([det('a', 0, -96, 0, -60), det('b', 9, -103, 50, -103), det('c', -9, -112, 40, -112)]);
  assert.equal(r.uncertain, true);
  assert.ok(r.candidates.includes('T20') && r.candidates.includes('S20'), JSON.stringify(r.candidates));
});

test('Mehrheit nötig: 2 Kameras uneinig bleiben unsicher (wie bisher)', () => {
  const r = fuseDetections([det('a', 0, -103, 0, -60), det('b', 60, 40, 61, 40.5)]);
  assert.equal(r.method, 'best');
  assert.equal(r.uncertain, true);
});

test('Verschobene Kamera macht unsicher, auch wenn sie überstimmt wird', () => {
  const r = fuseDetections([det('a', 0, -103, 0, -60), det('b', 0.3, -103, 40, -103), det('c', 30, -110, 60, -150, { cameraMoved: true })]);
  assert.equal(r.uncertain, true);
  assert.ok(r.reasons.includes('Kamera verschoben'));
});

test('Spitze in allen gewerteten Kameras verdeckt → unsicher', () => {
  const h = { tipHidden: true };
  const r = fuseDetections([det('a', 0, -103, 0, -60, h), det('b', 0.3, -103, 40, -103, h), det('c', 0.1, -103.2, -40, -90, h)]);
  assert.ok(r.reasons.includes('Spitze verdeckt'));
});

test('Achsenschnitt: parallele Achsen liefern nichts, schräge den richtigen Punkt', () => {
  assert.equal(intersectAxes([{ tip: { x: 0, y: 0 }, tail: { x: 0, y: 10 } }, { tip: { x: 5, y: 0 }, tail: { x: 5, y: 10 } }]), null);
  const h = intersectAxes([{ tip: { x: 0, y: 5 }, tail: { x: 0, y: 50 } }, { tip: { x: 5, y: 0 }, tail: { x: 50, y: 0 } }, { tip: { x: 3, y: 3 }, tail: { x: 30, y: 30 } }]);
  assert.ok(near(h.point, 0, 0, 1e-9));
});

test('Mehr einige Kameras → kleinere Unsicherheit (Standardfehler), bei 2 Kameras wie bisher', () => {
  const a = det('a', 0, -103, 0, -60, { errMm: 1 }), b = det('b', 2, -103, 40, -103, { errMm: 1 });
  const two = fuseDetections([a, b]);
  assert.equal(two.method, 'average');
  assert.ok(Math.abs(two.errMm - 1) < 0.01, `2 Kameras: halber Abstand = 1 mm, war ${two.errMm}`);
  const four = fuseDetections([a, b, det('c', 0, -103, -40, -90, { errMm: 1 }), det('d', 2, -103, 30, -140, { errMm: 1 })]);
  assert.ok(four.errMm < two.errMm, `4 Kameras: ${four.errMm} < ${two.errMm}`);
});

test('3 einige Kameras: eine knapp jenseits des Drahts – Mittelwert sicher → gewertet; bei 2 Kameras nachgefragt', () => {
  // Draht T20/S20 bei r = 107 (y = −107). Zwei Kameras sicher im Triple, eine 0,3 mm jenseits des Drahts.
  const t1 = det('a', 0, -102.5, 0, -60, { errMm: 0.4 }), t2 = det('b', 0.3, -102.6, 40, -103, { errMm: 0.4 }), x = det('c', 0.2, -107.3, -40, -90, { errMm: 0.4 });
  const three = fuseDetections([t1, t2, x]);
  assert.equal(three.method, 'average');
  // Mittel ≈ −104,1 → 2,9 mm vom Draht; Unsicherheit ≈ 1,6 mm → Rückfrage (sicher ist sicher)
  assert.equal(three.uncertain, true, 'Ausreißer weit genug weg vom Mittel → nachgefragt');
  // dieselben Kameras, alle sauber im Triple → gewertet, obwohl es 3 sind
  const clean = fuseDetections([t1, t2, det('c', 0.2, -103, -40, -90, { errMm: 0.4 })]);
  assert.equal(clean.uncertain, false);
  assert.equal(clean.cams.length, 3);
  // zwei Kameras in verschiedenen Feldern bleiben immer eine Rückfrage
  const pair = fuseDetections([det('a', 0, -106.6, 0, -60, { errMm: 0.4 }), det('b', 0, -107.3, 40, -103, { errMm: 0.4 })]);
  assert.equal(pair.uncertain, true);
});

test('Drahtregel einstellbar: lockerer zählt Darts nahe am Draht, streng fragt nach; Rand wird geliefert', async () => {
  const { setWireRule, wireRule, wireMargin, WIRE_RULES } = await import('../js/fusion.js');
  // Dart 2 mm neben dem Draht zwischen 20 und 1 (Winkel 9°), Messfehler 0,8 mm
  const a = (9 * Math.PI) / 180, r = 130;
  const p = { x: Math.sin(a) * r, y: -Math.cos(a) * r };
  const n = { x: Math.cos(a), y: Math.sin(a) };
  const tip = { x: p.x + n.x * 2, y: p.y + n.y * 2 };
  const det = [{ camId: 'a', tip, confidence: 0.9, errMm: 0.8 }];
  try {
    setWireRule('streng');
    const s = fuseDetections(det);
    assert.ok(s.uncertain && s.reasons.includes('nahe am Draht'), '2 mm < 2 × 0,8 + 1 = 2,6 mm');
    assert.ok(Math.abs(s.margin - 2) < 0.1, `Rand ${s.margin}`);
    setWireRule('mittel');
    assert.equal(fuseDetections(det).uncertain, false, '2 mm ≥ 1,5 × 0,8 + 0,5 = 1,7 mm');
    assert.equal(wireRule().id, 'mittel');
    assert.equal(wireMargin(1, WIRE_RULES.locker), 1.5);
    setWireRule('unsinn');
    assert.equal(wireRule().id, 'streng', 'Unbekanntes fällt auf streng zurück');
  } finally { setWireRule('streng'); }
});

test('Ungültige Zahlen einer Kamera: nie als sicher gewertet, Lage bleibt brauchbar', () => {
  const good = { camId: 'a', tip: { x: 0, y: -103 }, tail: { x: 60, y: -150 }, confidence: 0.9, errMm: 1 };
  for (const errMm of [NaN, 0, undefined, null]) {
    const r = fuseDetections([good, { ...good, camId: 'b', tip: { x: 1, y: -103 }, errMm }]);
    assert.ok(Number.isFinite(r.point.x) && Number.isFinite(r.point.y) && Number.isFinite(r.errMm), `errMm ${errMm}`);
  }
  assert.equal(assess({ point: { x: 0, y: -103 }, errMm: NaN, confidence: 0.9, method: 'single' }, [good]).uncertain, true);
  assert.equal(assess({ point: { x: 0, y: -103 }, errMm: 1, confidence: NaN, method: 'single' }, [good]).uncertain, true);
});
