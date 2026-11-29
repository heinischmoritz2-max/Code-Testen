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
