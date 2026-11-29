// Aufstellungs-Check: gegen den Kamera-Simulator geprüft (bekannte Geometrie → richtige Einschätzung?)
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkCalibration, assessView } from '../js/setupcheck.js';
import { makeCamera, project, backProject, CAMERA } from '../sim/kamera-simulator.mjs';
import { CALIBRATION_TARGETS } from '../js/board.js';

// Referenz: größte Millimeter pro Pixel über alle Richtungen in der Bildmitte der Scheibe
const worstMmPerPx = (cam) => {
  const c = project(cam, { x: 0, y: 0, z: 0 });
  let m = 0;
  for (let a = 0; a < 180; a += 2) { const r = (a * Math.PI) / 180; const b = backProject(cam, { u: c.u + Math.cos(r), v: c.v + Math.sin(r) }); m = Math.max(m, Math.hypot(b.x, b.y)); }
  return m;
};
const calibOf = (cam) => CALIBRATION_TARGETS.map((t) => { const p = project(cam, { x: t.x, y: t.y, z: 0 }); return { x: p.u / CAMERA.width, y: p.v / CAMERA.height }; });

test('Blickwinkel und Auflösung werden aus der Kalibrierung richtig bestimmt', () => {
  for (const [az, tilt] of [[0, 30], [90, 45], [200, 55], [300, 65]]) {
    const cam = makeCamera(az, tilt);
    const v = assessView(calibOf(cam), { w: CAMERA.width, h: CAMERA.height });
    assert.ok(Math.abs(v.tiltDeg - tilt) < 1.5, `Neigung ${tilt}° → ${v.tiltDeg}°`);
    const expect = 1 / worstMmPerPx(cam);
    assert.ok(Math.abs(v.pxPerMm - expect) / expect < 0.05, `px/mm ${v.pxPerMm} statt ${expect.toFixed(2)}`);
    assert.equal(v.inFrame, true);
  }
});

test('Bewertung: frontal, flach und abgeschnitten werden erkannt', () => {
  assert.equal(assessView(calibOf(makeCamera(0, 45)), { w: 1920, h: 1080 }).rating, 'gut');
  const frontal = assessView(calibOf(makeCamera(0, 15)), { w: 1920, h: 1080 });
  assert.equal(frontal.rating, 'schlecht'); assert.match(frontal.notes.join(), /frontal/);
  const flat = assessView(calibOf(makeCamera(0, 78)), { w: 1920, h: 1080 });
  assert.equal(flat.rating, 'schlecht'); assert.match(flat.notes.join(), /flach/);
  // Scheibe nur halb im Bild: Kalibrierpunkte an den Rand geschoben
  const cut = assessView([{ x: 0.5, y: 0.02 }, { x: 0.99, y: 0.5 }, { x: 0.5, y: 0.98 }, { x: 0.01, y: 0.5 }]);
  assert.equal(cut.inFrame, false);
});

test('Kalibrierpunkte: gespiegelt, verdreht, winzig', () => {
  const ok = [{ x: 0.5, y: 0.17 }, { x: 0.81, y: 0.5 }, { x: 0.5, y: 0.83 }, { x: 0.19, y: 0.5 }];
  assert.equal(checkCalibration(ok).ok, true);
  const mirrored = [ok[0], ok[3], ok[2], ok[1]]; // 6 und 11 vertauscht
  assert.match(checkCalibration(mirrored).problems.join(), /spiegelverkehrt/);
  const twisted = [ok[0], ok[2], ok[1], ok[3]]; // 6 und 3 vertauscht → Viereck überschlägt sich
  assert.match(checkCalibration(twisted).problems.join(), /kein sauberes Viereck/);
  const tiny = ok.map((p) => ({ x: 0.5 + (p.x - 0.5) * 0.1, y: 0.5 + (p.y - 0.5) * 0.1 }));
  assert.match(checkCalibration(tiny).problems.join(), /sehr klein/);
  // gedrehte Kamera (Punkte „drehen“) bleibt gültig
  assert.equal(checkCalibration([ok[1], ok[2], ok[3], ok[0]]).ok, true);
});
