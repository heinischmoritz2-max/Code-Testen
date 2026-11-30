// Feinabgleich der Kalibrierung: synthetisches Kamerabild einer Scheibe (schräg, mit Rauschen)
import test from 'node:test';
import assert from 'node:assert/strict';
import { refineCalibration, fitHomography, boardFeatures } from '../js/calibrefine.js';
import { computeHomography, applyHomography, invertHomography } from '../js/homography.js';
import { CALIBRATION_TARGETS, RADII } from '../js/board.js';

// echte Lage der Doppel 20/6/3/11 im Bild (schräge Ansicht von rechts oben)
const W = 960, H = 640;
const TRUE_PTS = [{ x: 0.52, y: 0.17 }, { x: 0.74, y: 0.47 }, { x: 0.5, y: 0.83 }, { x: 0.29, y: 0.52 }];

function render(pts, { noise = 4, seed = 7, dart = false } = {}) {
  const Himg2mm = computeHomography(pts, CALIBRATION_TARGETS);
  let s = seed;
  const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  const color = (x, y) => {
    const r = Math.hypot(x, y);
    if (r > 225) return 125; // Wand
    if (r > RADII.doubleOut) return 18; // Zahlenring
    if (r < 6.35) return 70; if (r < 15.9) return 95;
    let deg = (Math.atan2(x, -y) * 180) / Math.PI; deg = (deg + 360 + 9) % 360;
    const even = Math.floor(deg / 18) % 2 === 0;
    if ((r > RADII.tripleIn && r < RADII.tripleOut) || r > RADII.doubleIn) return even ? 70 : 95;
    return even ? 25 : 215;
  };
  const g = new Uint8Array(W * H);
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    let v = 0;
    for (const [ox, oy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) { const m = applyHomography(Himg2mm, { x: (px + ox) / W, y: (py + oy) / H }); v += color(m.x, m.y); }
    v = v / 4 + (rnd() - 0.5) * 2 * noise;
    if (dart && Math.abs(px - 560) < 4 && py > 150 && py < 330) v = 240; // ein Dart quer über die Scheibe
    g[py * W + px] = Math.max(0, Math.min(255, Math.round(v)));
  }
  return g;
}
const errPx = (a, b) => Math.max(...a.map((p, i) => Math.hypot((p.x - b[i].x) * W, (p.y - b[i].y) * H)));

test('Homographie aus vielen Punkten trifft eine bekannte Abbildung genau', () => {
  const Ht = computeHomography(TRUE_PTS, CALIBRATION_TARGETS);
  const src = [], dst = [];
  for (let i = 0; i < 40; i++) { const p = { x: 0.2 + (i % 8) * 0.08, y: 0.15 + Math.floor(i / 8) * 0.15 }; src.push(p); dst.push(applyHomography(Ht, p)); }
  const Hf = fitHomography(src, dst);
  for (const p of src) { const a = applyHomography(Ht, p), b = applyHomography(Hf, p); assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 1e-6); }
  assert.ok(boardFeatures().length > 200);
});

test('Feinabgleich zieht von Hand ungenau gesetzte Punkte auf die echte Scheibe (< 0,6 px)', () => {
  const img = render(TRUE_PTS);
  // jeder Punkt 3–4,5 px daneben (bei diesem kleinen Testbild ≈ 1,3 px/mm also 2,5–3,5 mm)
  const off = [[3, -2], [-2, 4], [4, 1], [-3, -3]];
  const rough = TRUE_PTS.map((p, i) => ({ x: p.x + off[i][0] / W, y: p.y + off[i][1] / H }));
  assert.ok(errPx(rough, TRUE_PTS) > 4);
  const r = refineCalibration(img, W, H, rough);
  assert.ok(r.ok, r.reason);
  assert.ok(r.used >= 100, `Kanten ${r.used}`);
  assert.ok(errPx(r.points, TRUE_PTS) < 0.6, `Restfehler ${errPx(r.points, TRUE_PTS).toFixed(2)} px`);
  assert.ok(r.residualPx < 1, `Abweichung ${r.residualPx}`);
});

test('Ein Dart im Bild stört nicht (Ausreißer fallen heraus)', () => {
  const img = render(TRUE_PTS, { dart: true });
  const rough = TRUE_PTS.map((p) => ({ x: p.x + 3 / W, y: p.y - 3 / H }));
  const r = refineCalibration(img, W, H, rough);
  assert.ok(r.ok, r.reason);
  assert.ok(errPx(r.points, TRUE_PTS) < 0.8, `Restfehler ${errPx(r.points, TRUE_PTS).toFixed(2)} px`);
});

test('Ohne Scheibe im Bild wird nichts übernommen', () => {
  const g = new Uint8Array(W * H);
  let s = 3; for (let i = 0; i < g.length; i++) { s = (s * 69069 + 1) % 4294967296; g[i] = 100 + (s % 9); }
  const r = refineCalibration(g, W, H, TRUE_PTS);
  assert.equal(r.ok, false);
  assert.deepEqual(r.points, TRUE_PTS);
});

test('Zu weit daneben (mehr als ein halber Doppelring): lieber ablehnen als auf den Nachbarring rutschen', () => {
  const img = render(TRUE_PTS);
  const rough = TRUE_PTS.map((p, i) => ({ x: p.x + (i % 2 ? 9 : -9) / W, y: p.y + 7 / H }));
  const r = refineCalibration(img, W, H, rough);
  if (r.ok) assert.ok(errPx(r.points, TRUE_PTS) < 0.8, 'wenn übernommen, dann richtig');
});

test('Völlig falsch gesetzte Punkte werden nicht „repariert“', () => {
  const img = render(TRUE_PTS);
  const wrong = [TRUE_PTS[1], TRUE_PTS[2], TRUE_PTS[3], TRUE_PTS[0]]; // um 90° verdreht
  const r = refineCalibration(img, W, H, wrong);
  // entweder abgelehnt oder bleibt bei der verdrehten Lage – auf keinen Fall eine wilde Verschiebung
  if (r.ok) assert.ok(errPx(r.points, wrong) < 0.03 * Math.hypot(W, H));
});
