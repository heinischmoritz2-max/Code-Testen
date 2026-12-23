import test from 'node:test';
import assert from 'node:assert/strict';
import { DartDetector, boxBlur } from '../js/detector.js';

const W = 160, H = 120;
function rng(seed) { return () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff); }
function background(seed) {
  const r = rng(seed);
  const img = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const a = Math.atan2(x - 80, 60 - y);
    const seg = Math.floor(((a / Math.PI) * 10 + 20.5)) % 2;
    img[y * W + x] = (seg ? 60 : 190) + Math.round((r() - 0.5) * 8);
  }
  return img;
}
// Dart: dünner Schaft von der Spitze zum Ende, breiter Flight am Ende
function drawDart(img, tip, tail, value = 250) {
  const len = Math.hypot(tail.x - tip.x, tail.y - tip.y);
  const ux = (tail.x - tip.x) / len, uy = (tail.y - tip.y) / len;
  for (let t = 0; t <= len; t += 0.3) {
    const width = t > len * 0.7 ? 5 : t > len * 0.25 ? 1.2 : 0.6;
    for (let s = -width; s <= width; s += 0.3) {
      const x = Math.round(tip.x + ux * t - uy * s), y = Math.round(tip.y + uy * t + ux * s);
      if (x >= 0 && y >= 0 && x < W && y < H) img[y * W + x] = value;
    }
  }
}
const feed = (det, img, frames = 5) => { let out = []; for (let i = 0; i < frames; i++) { const e = det.process(boxBlur(img, W, H)); if (e) out.push(e); } return out; };

test('erkennt Darts, Spitze am schmalen Ende, und Herausziehen', () => {
  const det = new DartDetector(W, H);
  const empty = background(1);
  assert.equal(feed(det, empty)[0].type, 'ready');

  const darts = [
    [{ x: 70, y: 50 }, { x: 40, y: 20 }],
    [{ x: 100, y: 70 }, { x: 140, y: 80 }],
    [{ x: 85, y: 30 }, { x: 95, y: 5 }],
  ];
  let img = empty.slice();
  for (const [tip, tail] of darts) {
    feed(det, background(Math.random() * 1000 | 0), 1); // Bewegung simulieren (Rauschen)
    const moving = img.slice(); moving.fill(128, 0, W * 40); feed(det, moving, 1);
    drawDart(img, tip, tail);
    const ev = feed(det, img).filter((e) => e.type === 'dart');
    assert.equal(ev.length, 1, 'genau ein Dart');
    const d = ev[0];
    const err = Math.hypot(d.tip.x * W - tip.x, d.tip.y * H - tip.y);
    assert.ok(err < 3, `Spitze zu ungenau: ${err.toFixed(2)} px`);
    assert.ok(Math.hypot(d.tail.x * W - tail.x, d.tail.y * H - tail.y) < 8);
  }
  // Hand zieht die Darts
  const hand = img.slice(); hand.fill(30, W * 10, W * 90); feed(det, hand, 2);
  const after = feed(det, empty);
  assert.ok(after.some((e) => e.type === 'takeout'), JSON.stringify(after));
});

test('ignoriert Rauschen ohne Dart', () => {
  const det = new DartDetector(W, H);
  feed(det, background(2));
  for (let i = 0; i < 20; i++) {
    const ev = feed(det, background(2 + (i % 3)), 1);
    assert.ok(!ev.some((e) => e.type === 'dart'));
  }
});

import { refineTip, findShift } from '../js/detector.js';

const shiftImg = (img, dx, dy) => {
  const out = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const sx = Math.min(W - 1, Math.max(0, x - dx)), sy = Math.min(H - 1, Math.max(0, y - dy));
    out[y * W + x] = img[sy * W + sx];
  }
  return out;
};
const brighten = (img, d) => img.map((v) => Math.max(0, Math.min(255, v + d)));

test('Belichtungssprung der Kamera erzeugt keinen Dart, Dart trotz Sprung erkannt', () => {
  const det = new DartDetector(W, H);
  const empty = background(5);
  feed(det, empty);
  // iOS-Autobelichtung: ganzes Bild +35 heller, kein Dart
  const bright = brighten(empty, 35);
  const ev1 = [...feed(det, brighten(empty, 15), 1), ...feed(det, bright)];
  assert.ok(!ev1.some((e) => e.type === 'dart'), JSON.stringify(ev1));
  // Dart + gleichzeitiger Helligkeitssprung zurück
  const withDart = empty.slice();
  drawDart(withDart, { x: 60, y: 70 }, { x: 30, y: 40 });
  feed(det, brighten(withDart, -20), 1);
  const ev2 = feed(det, brighten(withDart, -8)).filter((e) => e.type === 'dart');
  assert.equal(ev2.length, 1);
  assert.ok(Math.hypot(ev2[0].tip.x * W - 60, ev2[0].tip.y * H - 70) < 3);
});

test('Abpraller: verschwundener Dart meldet seinen Ort', () => {
  const det = new DartDetector(W, H);
  const empty = background(7);
  feed(det, empty);
  const d1 = empty.slice(); drawDart(d1, { x: 50, y: 40 }, { x: 20, y: 15 });
  const d2 = d1.slice(); drawDart(d2, { x: 110, y: 80 }, { x: 140, y: 100 });
  feed(det, brighten(d1, 60), 1); feed(det, d1);
  feed(det, brighten(d2, 60), 1); feed(det, d2);
  // zweiter Dart fällt heraus
  feed(det, brighten(d1, 60), 1);
  const ev = feed(det, d1).find((e) => e.type === 'removal');
  assert.ok(ev && ev.at, 'removal mit Ort');
  const dx = ev.at.x * W, dy = ev.at.y * H;
  assert.ok(Math.hypot(dx - 125, dy - 90) < 25, `Ort ${dx.toFixed(0)},${dy.toFixed(0)}`);
});

test('Kamerabewegung wird nach dem Ziehen erkannt', () => {
  const det = new DartDetector(W, H);
  const empty = background(9);
  det.setCalibrationReference(empty);
  assert.equal(feed(det, empty)[0].type, 'ready', 'unbewegt → kein Alarm');
  const s = findShift(shiftImg(empty, 3, -2), empty, W, H, null);
  assert.deepEqual([s.dx, s.dy], [3, -2]);
  const det2 = new DartDetector(W, H);
  det2.setCalibrationReference(empty);
  const ev = feed(det2, shiftImg(empty, 3, 0))[0];
  assert.equal(ev.type, 'moved');
});

test('Spitze in voller Auflösung genauer als grobe Stufe', () => {
  const FW = 640, FH = 480;
  const ref = new Uint8Array(FW * FH);
  for (let i = 0; i < ref.length; i++) ref[i] = 120 + ((i * 7919) % 9) - 4;
  const cur = ref.slice();
  const tip = { x: 300.4, y: 250.7 }, tail = { x: 380, y: 140 };
  const len = Math.hypot(tail.x - tip.x, tail.y - tip.y);
  const ux = (tail.x - tip.x) / len, uy = (tail.y - tip.y) / len;
  for (let t = 0; t <= len; t += 0.25) {
    const wdt = t < len * 0.2 ? 1.0 : t < len * 0.7 ? 3 : 12;
    for (let s = -wdt; s <= wdt; s += 0.25) {
      const x = Math.round(tip.x + ux * t - uy * s), y = Math.round(tip.y + uy * t + ux * s);
      cur[y * FW + x] = 230;
    }
  }
  // grobe Schätzung mit 6 px Fehler
  const coarse = { x: tip.x + ux * 6 + 2, y: tip.y + uy * 6 - 1 };
  const r = refineTip(ref, cur, FW, FH, coarse, tail);
  const err = Math.hypot(r.tip.x - tip.x, r.tip.y - tip.y);
  assert.ok(err < 1.5, `Fehler ${err.toFixed(2)} px`);
});

function fullDart(cur, FW, tip, tail, { thinVal = 230, barrelVal = 230, flightVal = 230, gapFrom = -1, gapTo = -1, noThin = false } = {}) {
  const len = Math.hypot(tail.x - tip.x, tail.y - tip.y);
  const ux = (tail.x - tip.x) / len, uy = (tail.y - tip.y) / len;
  for (let t = 0; t <= len; t += 0.25) {
    const f = t / len;
    if (noThin && f < 0.25) continue;
    if (f >= gapFrom && f < gapTo) continue; // Barrel in Hintergrundfarbe (unsichtbar)
    const wdt = f < 0.25 ? 0.75 : f < 0.7 ? 3 : 10;
    const val = f < 0.25 ? thinVal : f < 0.7 ? barrelVal : flightVal;
    for (let s = -wdt; s <= wdt; s += 0.25) {
      const x = Math.round(tip.x + ux * t - uy * s), y = Math.round(tip.y + uy * t + ux * s);
      cur[y * FW + x] = val;
    }
  }
}

test('Spitzenverfolgung: schwache Spitze und unsichtbares Barrel-Stück werden überbrückt', () => {
  const FW = 640, FH = 480;
  const ref = new Uint8Array(FW * FH).fill(200);
  for (let i = 0; i < ref.length; i++) ref[i] += ((i * 7919) % 5) - 2;
  const cur = ref.slice();
  const tip = { x: 300, y: 250 }, tail = { x: 380, y: 160 };
  // Spitze nur 25 Grauwerte heller, 25–40 % der Länge unsichtbar
  fullDart(cur, FW, tip, tail, { thinVal: 225, barrelVal: 40, flightVal: 40, gapFrom: 0.25, gapTo: 0.4 });
  const len = Math.hypot(80, 90);
  const coarse = { x: tip.x + (80 / len) * len * 0.42, y: tip.y - (90 / len) * len * 0.42 }; // grob: Barrel-Anfang
  const r = refineTip(ref, cur, FW, FH, coarse, tail, 22, 1.2);
  const err = Math.hypot(r.tip.x - tip.x, r.tip.y - tip.y);
  assert.ok(err < 2.5, `Fehler ${err.toFixed(1)} px`);
  assert.equal(r.tipHidden, false);
});

test('Verdeckte Spitze wird erkannt und bekommt große Unsicherheit', () => {
  const FW = 640, FH = 480;
  const ref = new Uint8Array(FW * FH).fill(120);
  const cur = ref.slice();
  const tip = { x: 300, y: 250 }, tail = { x: 380, y: 160 };
  fullDart(cur, FW, tip, tail, { noThin: true, barrelVal: 230, flightVal: 230 });
  const len = Math.hypot(80, 90);
  const visibleStart = { x: tip.x + (80 / len) * len * 0.25, y: tip.y - (90 / len) * len * 0.25 };
  const r = refineTip(ref, cur, FW, FH, visibleStart, tail, 22, 1.2);
  assert.equal(r.tipHidden, true);
  assert.ok(r.errPx > 6);
});

test('Langsamer Lichtwechsel (Schatten wandert) verschluckt keinen Dart', () => {
  const det = new DartDetector(W, H);
  const base = background(11);
  feed(det, base);
  // über 20 s (300 Bilder) wird ein Bereich langsam um 60 Grauwerte dunkler – ohne sichtbare Bewegung
  let img = base;
  for (let k = 1; k <= 300; k++) {
    img = base.slice();
    for (let y = 10; y < 70; y++) for (let x = 90; x < 150; x++) img[y * W + x] = Math.max(0, img[y * W + x] - Math.round((60 * k) / 300));
    const ev = feed(det, img, 1);
    assert.ok(!ev.some((e) => e.type === 'dart'), `Kein Phantom-Dart bei Bild ${k}`);
  }
  // jetzt ein echter Dart
  const withDart = img.slice();
  drawDart(withDart, { x: 40, y: 80 }, { x: 15, y: 105 });
  feed(det, brighten(withDart, 40), 1);
  const ev = feed(det, withDart).filter((e) => e.type === 'dart');
  assert.equal(ev.length, 1, 'Dart wird erkannt');
  assert.ok(Math.hypot(ev[0].tip.x * W - 40, ev[0].tip.y * H - 80) < 3);
});

test('Darts schon beim Kamerastart in der Scheibe: Ziehen erzeugt keinen Phantom-Dart', () => {
  const empty = background(5);
  const withDarts = empty.slice();
  drawDart(withDarts, { x: 70, y: 50 }, { x: 40, y: 20 });
  drawDart(withDarts, { x: 100, y: 70 }, { x: 140, y: 80 });
  const det = new DartDetector(W, H);
  det.setCalibrationReference(boxBlur(empty, W, H)); // Kalibrierbild der leeren Scheibe
  feed(det, withDarts);                              // Start mit zwei Darts im Bild
  const hand = withDarts.slice(); hand.fill(30, W * 10, W * 90); feed(det, hand, 2);
  const after = feed(det, empty);
  assert.ok(!after.some((e) => e.type === 'dart'), JSON.stringify(after));
  assert.ok(after.some((e) => e.type === 'takeout'));
  // danach wird ein echter Dart wieder normal erkannt
  const img = empty.slice(); drawDart(img, { x: 85, y: 30 }, { x: 95, y: 5 });
  feed(det, hand, 1);
  assert.equal(feed(det, img).filter((e) => e.type === 'dart').length, 1);
});

test('Mit Kalibrierbild wird ein neuer Dart weiterhin erkannt', () => {
  const empty = background(6);
  const det = new DartDetector(W, H);
  det.setCalibrationReference(boxBlur(empty, W, H));
  feed(det, empty);
  const img = empty.slice(); drawDart(img, { x: 70, y: 50 }, { x: 40, y: 20 });
  const hand = empty.slice(); hand.fill(30, W * 10, W * 90); feed(det, hand, 2);
  assert.equal(feed(det, img).filter((e) => e.type === 'dart').length, 1);
});

test('Dart-Teile zusammensetzen, Störflecken neben der Achse ignorieren', async () => {
  const { analyzeBlob } = await import('../js/detector.js');
  const w = 160, h = 120;
  const mk = () => new Uint8Array(w * h);
  const line = (m, tip, tail, wf, skip = () => false) => {
    const len = Math.hypot(tail.x - tip.x, tail.y - tip.y), ux = (tail.x - tip.x) / len, uy = (tail.y - tip.y) / len;
    for (let t = 0; t <= len; t += 0.3) { if (skip(t / len)) continue; const ww = wf(t / len);
      for (let s = -ww; s <= ww; s += 0.3) { const x = Math.round(tip.x + ux * t - uy * s), y = Math.round(tip.y + uy * t + ux * s); if (x >= 0 && y >= 0 && x < w && y < h) m[y * w + x] = 1; } }
  };
  const dw = (f) => (f > 0.7 ? 5 : f > 0.25 ? 1.2 : 0.6);
  const tip = { x: 60, y: 70 }, tail = { x: 100, y: 30 };
  const err = (b) => Math.hypot(b.tip.x - tip.x - 0.5, b.tip.y - tip.y - 0.5);
  // 1) Störfleck weit weg (früher landete die „Spitze“ auf dem Fleck: ≈ 87 px Fehler)
  let m = mk(); line(m, tip, tail, dw);
  for (let y = 100; y < 104; y++) for (let x = 140; x < 144; x++) m[y * w + x] = 1;
  assert.ok(err(analyzeBlob(m, w, h)) < 2, 'Fleck weit weg');
  // 2) Fleck seitlich hinter der Spitze
  m = mk(); line(m, tip, tail, dw);
  for (let y = 76; y < 80; y++) for (let x = 20; x < 24; x++) m[y * w + x] = 1;
  assert.ok(err(analyzeBlob(m, w, h)) < 2, 'Fleck seitlich');
  // 3) Schaft in Hintergrundfarbe: Teile liegen auf einer Linie und gehören zusammen
  m = mk(); line(m, tip, tail, dw, (f) => f > 0.3 && f < 0.45);
  assert.ok(err(analyzeBlob(m, w, h)) < 2, 'Lücke im Schaft');
  // 4) Nur ein kleiner, kompakter Rest der Spitze weit vor dem Barrel (z. B. über dem Bull) – gehört dazu
  m = mk(); line(m, tip, tail, dw, (f) => f > 0.06 && f < 0.3);
  assert.ok(err(analyzeBlob(m, w, h)) < 2.5, 'abgetrennte Spitze');
});

test('Sehr große veränderte Fläche (4K): Auswertung bricht auch in Safari nicht ab', () => {
  // Safari erlaubt höchstens 65 536 Argumente je Aufruf – hier nachgestellt, Node verträgt mehr
  const W = 1600, H = 400;
  const ref = new Uint8Array(W * H).fill(120), cur = new Uint8Array(W * H).fill(120);
  for (let y = 120; y < 280; y++) for (let x = 40; x < 800; x++) cur[y * W + x] = 30;
  const min = Math.min;
  Math.min = (...a) => { if (a.length > 65536) throw new RangeError('Maximum call stack size exceeded.'); return min(...a); };
  try {
    const r = refineTip(ref, cur, W, H, { x: 800, y: 200 }, { x: 100, y: 200 });
    assert.ok(r.pixels > 65536, `Test braucht mehr als 65 536 Pixel (${r.pixels})`);
    assert.ok(Math.abs(r.tip.x - 800) < 4, `Spitze bei ${r.tip.x}`);
  } finally { Math.min = min; }
});
