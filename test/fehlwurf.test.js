// Fehlwürfe: Darts neben der Scheibe zählen 0, Flugbahn-Treffer auf Kameras.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MODEL, makeCamera, cameraAt } from '../sim/kamera-simulator.mjs';
import { throwsWithMisses, trajectoryDistance, evaluateMisses, summarize, hitRisk, MISS } from '../sim/fehlwurf.mjs';

test('Anfänger treffen die Scheibe seltener als Profis; Fehlwürfe bleiben in den Würfen erhalten', () => {
  const darts = throwsWithMisses(8000, 3).flat();
  const off = (id) => { const d = darts.filter((x) => x.lvl === id); return d.filter((x) => x.r > 170).length / d.length; };
  assert.ok(off(1) > off(6) * 2, `Anfänger ${off(1)}, Profi ${off(6)}`);
  assert.ok(darts.some((d) => d.r > MISS.surround), 'auch Ausrutscher über den Auffangring hinaus');
});

test('Flugbahn: Kamera mitten auf dem Weg wird getroffen, Kamera weit seitlich nicht', () => {
  const hand = { x: 0, y: 60, z: 1950 }, land = { x: 0, y: 0 };
  // Punkt auf dem Bogen auf halbem Weg (f = 0,5: 30 mm tiefer bei y, Bogen 120 mm höher)
  assert.ok(trajectoryDistance(hand, land, { x: 0, y: 30 - MISS.arcHeight, z: 975 }) < 5);
  assert.ok(trajectoryDistance(hand, land, { x: 600, y: 0, z: 500 }) > 400);
});

test('Darts im Zahlenring und im Auffangring werden nie als Feld gewertet', () => {
  const prev = MODEL.calibSigmaPx;
  MODEL.calibSigmaPx = 1.5;
  const turns = [];
  for (let k = 0; k < 120; k++) {
    const a = (k / 120) * 2 * Math.PI, r = 180 + (k % 6) * 30; // 180 … 330 mm
    const p = { x: Math.cos(a) * r, y: Math.sin(a) * r };
    turns.push([{ p, lvl: 1, wild: false, r }]);
  }
  const cams = [makeCamera(180, 35), makeCamera(0, 35)];
  const s = summarize(evaluateMisses(cams, turns, 3).per);
  MODEL.calibSigmaPx = prev;
  assert.equal(s.off.wrong, 0);
  assert.ok(s.off.zero > 80, `als 0 gewertet: ${s.off.zero} %`);
  assert.deepEqual(MODEL.obstacles, []);
  assert.equal(MODEL.maskRadius, null, 'Auswertebereich wird nach dem Lauf zurückgesetzt');
});

test('Trefferrisiko: Kamera nah an der Wurfbahn wird getroffen, Kamera weit außen nicht', () => {
  const darts = throwsWithMisses(20000, 9).flat();
  const near = hitRisk([cameraAt({ x: 330, y: 0, z: 500 })], darts);
  const far = hitRisk([cameraAt({ x: 1400, y: 0, z: 500 })], darts);
  assert.ok(near.all > 1, `nah: ${near.all} je 10.000`);
  assert.equal(far.all, 0);
  assert.ok(near.per10k[1] > near.per10k[6], 'Anfänger treffen Kameras öfter als Profis');
});

test('Jede Kameraanzahl 1–6 hat mindestens 5 verschiedene Anordnungen, jede mit passender Kamerazahl', async () => {
  const { PATTERNS } = await import('../sim/fehlwurf.mjs');
  for (let n = 1; n <= 6; n++) {
    assert.ok(PATTERNS[n].length >= 5, `${n} Kameras: ${PATTERNS[n].length} Anordnungen`);
    for (const p of PATTERNS[n]) assert.equal(p.az.length, n, p.name);
    assert.equal(new Set(PATTERNS[n].map((p) => p.az.join())).size, PATTERNS[n].length, 'keine doppelten Anordnungen');
  }
});
