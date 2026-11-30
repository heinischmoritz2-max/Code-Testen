// Feinstufe in 4K: nur der Ausschnitt um die Scheibe wird gelesen
import test from 'node:test';
import assert from 'node:assert/strict';
import { roiFor, RESOLUTIONS } from '../js/camera.js';
import { computeHomography, invertHomography, applyHomography } from '../js/homography.js';
import { CALIBRATION_TARGETS } from '../js/board.js';

test('Ausschnitt umfasst den ganzen Auswertebereich und ist bei 4K viel kleiner als das Bild', () => {
  // Scheibe in der Bildmitte, Doppel-Ring ≈ 40 % der Bildhöhe
  const pts = [{ x: 0.5, y: 0.3 }, { x: 0.6125, y: 0.5 }, { x: 0.5, y: 0.7 }, { x: 0.3875, y: 0.5 }];
  const H = computeHomography(pts, CALIBRATION_TARGETS), Hinv = invertHomography(H);
  const fw = 3840, fh = 2160;
  const r = roiFor(Hinv, fw, fh, 240);
  assert.ok(r && r.w < fw * 0.6 && r.h <= fh, JSON.stringify(r));
  for (let k = 0; k < 36; k++) {
    const a = (k * Math.PI) / 18, p = applyHomography(Hinv, { x: Math.cos(a) * 240, y: Math.sin(a) * 240 });
    const x = p.x * fw, y = p.y * fh;
    assert.ok(x >= r.x && x <= r.x + r.w && ((y >= r.y && y <= r.y + r.h) || y < 0 || y > fh), `Punkt ${k} außerhalb`);
  }
  assert.ok(r.w * r.h < fw * fh * 0.4, 'höchstens 40 % der Pixel');
  assert.equal(RESOLUTIONS['4k'].width.ideal, 3840);
});

test('Ausschnitt bleibt im Bild, auch wenn die Scheibe am Rand liegt', () => {
  const pts = [{ x: 0.9, y: 0.1 }, { x: 1.05, y: 0.4 }, { x: 0.9, y: 0.7 }, { x: 0.75, y: 0.4 }];
  const Hinv = invertHomography(computeHomography(pts, CALIBRATION_TARGETS));
  const r = roiFor(Hinv, 1920, 1080, 240);
  assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= 1920 && r.y + r.h <= 1080, JSON.stringify(r));
});
