// Fischauge/Weitwinkel: Verzeichnungsmodell und Feinabgleich an einem synthetischen Actioncam-Bild
import test from 'node:test';
import assert from 'node:assert/strict';
import { undistort, distort, makeMapping, validLens, hasLens, lensText } from '../js/lens.js';
import { refineCalibration } from '../js/calibrefine.js';
import { computeHomography, applyHomography, invertHomography } from '../js/homography.js';
import { CALIBRATION_TARGETS, RADII } from '../js/board.js';
import { assessView } from '../js/setupcheck.js';

// Echtes Fischauge (äquidistant, wie günstige Actioncams): Bildradius ∝ Winkel. 150° über die Bilddiagonale.
const W = 960, H = 720, A = W / H, S = 0.5 * Math.hypot(A, 1);
const THETA_MAX = (75 * Math.PI) / 180;
function fishToPinhole(p) { // Kamerabild → gerades Bild (gleiche Brennweite)
  const X = (p.x - 0.5) * A, Y = p.y - 0.5, rd = Math.hypot(X, Y) / S;
  if (rd < 1e-9) return p;
  const ru = Math.tan(rd * THETA_MAX) / THETA_MAX, k = ru / rd;
  return { x: (X * k) / A + 0.5, y: Y * k + 0.5 };
}
function pinholeToFish(q) {
  const X = (q.x - 0.5) * A, Y = q.y - 0.5, ru = Math.hypot(X, Y) / S;
  if (ru < 1e-9) return q;
  const rd = Math.atan(ru * THETA_MAX) / THETA_MAX, k = rd / ru;
  return { x: (X * k) / A + 0.5, y: Y * k + 0.5 };
}
// Scheibe im geraden Bild: schräg von rechts, Doppelring ≈ 70 % der Bildhöhe
const PIN_PTS = [{ x: 0.53, y: 0.12 }, { x: 0.79, y: 0.47 }, { x: 0.5, y: 0.86 }, { x: 0.24, y: 0.52 }];
const Hpin = computeHomography(PIN_PTS, CALIBRATION_TARGETS); // gerades Bild → mm
const HpinInv = invertHomography(Hpin);
const trueToImage = (mm) => pinholeToFish(applyHomography(HpinInv, mm));
const TRUE_PTS = CALIBRATION_TARGETS.map(trueToImage); // Doppel 20/6/3/11 im Fischauge-Bild

function color(x, y) {
  const r = Math.hypot(x, y);
  if (r > 225) return 125;
  if (r > RADII.doubleOut) return 18;
  if (r < 6.35) return 70; if (r < 15.9) return 95;
  let deg = (Math.atan2(x, -y) * 180) / Math.PI; deg = (deg + 360 + 9) % 360;
  const even = Math.floor(deg / 18) % 2 === 0;
  if ((r > RADII.tripleIn && r < RADII.tripleOut) || r > RADII.doubleIn) return even ? 70 : 95;
  return even ? 25 : 215;
}
function render({ noise = 4, seed = 11 } = {}) {
  let s = seed;
  const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  const g = new Uint8Array(W * H);
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    let v = 0;
    for (const [ox, oy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
      const m = applyHomography(Hpin, fishToPinhole({ x: (px + ox) / W, y: (py + oy) / H }));
      v += color(m.x, m.y);
    }
    g[py * W + px] = Math.max(0, Math.min(255, Math.round(v / 4 + (rnd() - 0.5) * 2 * noise)));
  }
  return g;
}
let IMG = null;
const img = () => (IMG ||= render());

/** größter Fehler (px) der Abbildung Scheibe → Bild auf Doppel- und Triple-Ring */
function ringErrPx(mapping) {
  let worst = 0;
  for (const r of [RADII.doubleOut, RADII.tripleIn, 60]) {
    for (let a = 0; a < 360; a += 10) {
      const t = (a * Math.PI) / 180, mm = { x: Math.sin(t) * r, y: -Math.cos(t) * r };
      const p = mapping(mm), q = trueToImage(mm);
      worst = Math.max(worst, Math.hypot((p.x - q.x) * W, (p.y - q.y) * H));
    }
  }
  return worst;
}

test('Verzeichnungsmodell: entzerren und zurück ergibt denselben Punkt', () => {
  const lens = { k1: -0.55, k2: -0.1, aspect: 4 / 3 };
  assert.ok(validLens(lens) && hasLens(lens));
  for (const p of [{ x: 0.5, y: 0.5 }, { x: 0.1, y: 0.2 }, { x: 0.93, y: 0.88 }, { x: 0.6, y: 0.05 }]) {
    const q = distort(undistort(p, lens), lens);
    assert.ok(Math.hypot(q.x - p.x, q.y - p.y) < 1e-9, JSON.stringify([p, q]));
  }
  assert.deepEqual(undistort({ x: 0.3, y: 0.4 }, null), { x: 0.3, y: 0.4 });
  assert.equal(validLens({ k1: -2, k2: 0, aspect: 1 }), false, 'unsinnige Werte werden abgelehnt');
  assert.match(lensText(lens), /Fischauge-Korrektur \(stark\)/);
  assert.equal(lensText(null), '');
});

test('Ohne Korrektur liegen die Ringe beim Fischauge mehrere Pixel daneben', () => {
  const m = makeMapping(TRUE_PTS, null);
  const e = ringErrPx(m.toImage);
  assert.ok(e > 6, `Fehler ohne Korrektur ${e.toFixed(1)} px`);
});

test('Feinabgleich misst das Fischauge selbst: Ringe danach auf < 1 px genau', () => {
  // von Hand gesetzt: 2–3 px neben den Doppelfeldern, ohne Wissen über das Objektiv
  const off = [[2, -2], [-2, 3], [3, 1], [-2, -2]];
  const rough = TRUE_PTS.map((p, i) => ({ x: p.x + off[i][0] / W, y: p.y + off[i][1] / H }));
  const r = refineCalibration(img(), W, H, rough);
  assert.ok(r.ok, r.reason);
  assert.ok(hasLens(r.lens), 'Verzeichnung erkannt');
  assert.ok(r.lens.k1 < -0.2, `k1 ${r.lens.k1}`);
  const m = makeMapping(r.points, r.lens);
  const e = ringErrPx(m.toImage);
  assert.ok(e < 1, `Ringfehler mit Korrektur ${e.toFixed(2)} px`);
  // Treffer: Bildpunkt → Scheibe stimmt auf Bruchteile eines Millimeters
  for (const mm of [{ x: 0, y: -103 }, { x: -87, y: -140 }, { x: 3, y: 9 }, { x: 120, y: 95 }]) {
    const b = m.toBoard(trueToImage(mm));
    assert.ok(Math.hypot(b.x - mm.x, b.y - mm.y) < 0.8, `${JSON.stringify(mm)} → ${b.x.toFixed(1)}, ${b.y.toFixed(1)}`);
  }
  assert.ok(r.residualPx < 0.8, `Abweichung ${r.residualPx}`);
});

test('Gerades Objektiv: Feinabgleich erfindet keine Verzeichnung', () => {
  // dasselbe Bild ohne Fischauge
  const g = new Uint8Array(W * H);
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    const m = applyHomography(Hpin, { x: (px + 0.5) / W, y: (py + 0.5) / H });
    g[py * W + px] = color(m.x, m.y) + ((px * 7 + py * 13) % 5) - 2;
  }
  const rough = PIN_PTS.map((p) => ({ x: p.x + 2 / W, y: p.y - 2 / H }));
  const r = refineCalibration(g, W, H, rough);
  assert.ok(r.ok, r.reason);
  assert.equal(r.lens, null);
});

test('Aufstellungs-Check rechnet mit der Verzeichnung', () => {
  const r = refineCalibration(img(), W, H, TRUE_PTS);
  assert.ok(r.ok && hasLens(r.lens), r.reason);
  const v = assessView(r.points, { w: W, h: H }, r.lens);
  assert.ok(v && v.inFrame, JSON.stringify(v));
  assert.ok(v.pxPerMm > 0.5 && v.pxPerMm < 3, `px/mm ${v.pxPerMm}`);
});
