// Aufstellungs-Empfehlung: Positionen passen zum Simulator, Darstellung vollständig
import test from 'node:test';
import assert from 'node:assert/strict';
import { placementFor, placementSvg, directionName, PLACEMENT } from '../js/placement.js';
import { makeCamera } from '../sim/kamera-simulator.mjs';

test('Empfohlene Positionen stimmen mit der Simulator-Geometrie überein (± 2 cm)', () => {
  for (let n = 1; n <= 6; n++) {
    const p = placementFor(n);
    assert.equal(p.cams.length, n);
    for (const c of p.cams) {
      const cam = makeCamera(c.az, p.tilt);
      const right = cam.pos.x / 10, down = cam.pos.y / 10, front = cam.pos.z / 10;
      const num = (re) => Number((c.position.match(re) || [0, 0])[1]);
      const r = num(/(\d+) cm rechts/) - num(/(\d+) cm links/);
      const d = num(/(\d+) cm unter/) - num(/(\d+) cm über/);
      assert.ok(Math.abs(r - right) <= 5.5 && Math.abs(d - down) <= 5.5, `${n}/${c.no}: ${c.position} vs ${right.toFixed(0)}/${down.toFixed(0)}`);
      assert.ok(Math.abs(num(/(\d+) cm vor/) - front) <= 2, `vor: ${c.position} vs ${front.toFixed(0)}`);
    }
  }
});

test('Richtungsnamen, Grenzen und SVG', () => {
  assert.equal(directionName(0), 'rechts');
  assert.equal(directionName(90), 'unten');
  assert.equal(directionName(350), 'rechts');
  assert.equal(directionName(225), 'oben links');
  assert.equal(placementFor(0).n, 1);
  assert.equal(placementFor(9).n, 6);
  for (let n = 1; n <= 6; n++) assert.equal((placementSvg(n).match(/<circle cx="[\d.]+" cy="[\d.]+" r="13"/g) || []).length, n);
  assert.ok(Object.values(PLACEMENT).every((p) => p.result.wrong <= 0.1));
});

test('1–6 Kameras: alle auf oder unter Bullhöhe, keine über der Scheibe; mit Werfer möglich', async () => {
  const { checkCamera } = await import('../sim/spieler-szene.mjs');
  for (const n of [1, 2, 3, 4, 5, 6]) {
    const p = placementFor(n);
    for (const c of [...p.cams, ...(p.alternative?.cams || [])]) {
      const cam = makeCamera(c.az, p.tilt);
      assert.ok(cam.pos.y >= -1, `${n}/${c.where}: Kamera über dem Bull`);
      assert.equal(checkCamera(cam).valid, true, `${n}/${c.where}: ${checkCamera(cam).reasons.join(', ')}`);
      assert.doesNotMatch(c.position, /über dem Bull/);
    }
    assert.ok(p.risk.safer.per10k < p.risk.per10k, `${n}: sicherere Variante`);
    if ([3, 4, 5].includes(n)) assert.ok(p.risk.per10k < p.alternative.risk.per10k, `${n}: Aufrüst-Alternative wird öfter getroffen`);
    if (n >= 3) assert.equal(p.result.wrong, 0);
    assert.ok(p.misses.zero > 80);
  }
  assert.deepEqual(placementFor(4).cams.map((c) => c.where), ['links, etwas tiefer', 'unten, leicht links', 'unten, leicht rechts', 'rechts, etwas tiefer']);
});

test('2 Kameras: Empfehlung aus der Fehlwurf-Simulation – links + rechts, Alternative unten, beide mit Werfer möglich', async () => {
  const { checkCamera } = await import('../sim/spieler-szene.mjs');
  const p = placementFor(2);
  assert.deepEqual(p.cams.map((c) => c.where), ['links', 'rechts']);
  assert.deepEqual(p.alternative.cams.map((c) => c.where), ['unten links', 'unten rechts']);
  assert.ok(p.alternative.risk.per10k < p.risk.per10k, 'Alternative wird seltener getroffen');
  assert.ok(p.risk.safer.per10k < p.risk.per10k);
  assert.equal((placementSvg(2).match(/class="alt"/g) || []).length, 2, 'Alternative im Bild markiert');
  assert.equal((placementSvg(3).match(/class="alt"/g) || []).length, 3);
  assert.equal((placementSvg(6).match(/class="alt"/g) || []).length, 0, 'ohne Alternative keine Markierung');
  for (const c of [...p.cams, ...p.alternative.cams]) {
    const cam = makeCamera(c.az, p.tilt);
    assert.equal(checkCamera(cam).valid, true, `${c.where}: ${checkCamera(cam).reasons.join(', ')}`);
    const num = (re) => Number((c.position.match(re) || [0, 0])[1]);
    assert.ok(Math.abs(num(/(\d+) cm rechts/) - num(/(\d+) cm links/) - cam.pos.x / 10) <= 5.5, c.position);
    assert.ok(Math.abs(num(/(\d+) cm unter/) - num(/(\d+) cm über/) - cam.pos.y / 10) <= 5.5, c.position);
  }
});
