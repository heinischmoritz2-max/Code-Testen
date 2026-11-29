// Szene „Werfer an der Abwurflinie“: Verdeckung, Wurfbahn, Werfer-Positionen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MODEL, makeCamera, cameraAt, blockedByObstacles } from '../sim/kamera-simulator.mjs';
import { SCENE, STANCES, thrower, corridorDistance, boardBlockedShare, checkCamera } from '../sim/spieler-szene.mjs';

const at = (xCm, hCm, zCm) => cameraAt({ x: xCm * 10, y: SCENE.bullHeight - hCm * 10, z: zCm * 10 });

test('Kamera frontal hinter dem Werfer: Werfer verdeckt einen großen Teil der Scheibe → ungültig', () => {
  const cam = at(0, 173, 300);
  assert.ok(boardBlockedShare(cam, thrower()) > 0.3);
  const c = checkCamera(cam);
  assert.equal(c.valid, false);
  assert.ok(c.reasons.some((r) => /Werfer verdeckt/.test(r)));
});

test('Kamera zwischen Werfer und Scheibe: steht in der Wurfbahn → ungültig', () => {
  assert.ok(corridorDistance({ x: 0, y: 0, z: 1200 }) < 0);
  const c = checkCamera(at(0, 173, 120));
  assert.equal(c.valid, false);
  assert.ok(c.reasons.includes('steht in der Wurfbahn'));
});

test('Kamera nah, seitlich-schräg an der Scheibe: für alle Werfer-Positionen frei und gültig', () => {
  for (const az of [0, 90, 180, 270]) {
    const c = checkCamera(makeCamera(az, 40));
    assert.equal(c.valid, true, `az ${az}: ${c.reasons.join(', ')}`);
    assert.deepEqual(c.blockedByStance, STANCES.map(() => 0));
  }
});

test('Stativ direkt neben dem Werfer an der Linie: steht im Weg', () => {
  const c = checkCamera(at(40, 150, 240));
  assert.ok(c.reasons.includes('steht dem Werfer im Weg'));
});

test('Linkshänder ist gespiegelt: Körper rechts vom Wurfarm', () => {
  const [bodyR] = thrower(0, 'R'), [bodyL] = thrower(0, 'L');
  assert.ok(bodyR.a.x < 0 && bodyL.a.x > 0);
  // Kamera 20 cm rechts hinter dem Werfer: beim Rechtshänder frei, beim Linkshänder ist der Kopf im Bild
  const cam = at(20, 173, 300);
  assert.equal(boardBlockedShare(cam, thrower(0, 'R')), 0);
  assert.ok(boardBlockedShare(cam, thrower(0, 'L')) > boardBlockedShare(cam, thrower(0, 'R')));
});

test('Hindernis nur zwischen Kamera und Punkt zählt, nicht dahinter', () => {
  const cam = at(0, 173, 300);
  const behind = [{ c: { x: 0, y: 0, z: 3500 }, r: 200 }];
  const between = [{ c: { x: 0, y: 0, z: 1500 }, r: 200 }];
  assert.equal(blockedByObstacles(cam, { x: 0, y: 0, z: 0 }, behind), false);
  assert.equal(blockedByObstacles(cam, { x: 0, y: 0, z: 0 }, between), true);
  assert.deepEqual(MODEL.obstacles, [], 'Standard ohne Hindernisse');
});

test('Jede Werfer-Position hat ihre eigene Wurfbahn – die Kamera muss allen ausweichen', async () => {
  const { releaseFor, STANCES: S } = await import('../sim/spieler-szene.mjs');
  const right = S.find((s) => s.dx > 0);
  const R = releaseFor(right);
  assert.equal(R.x, right.dx, 'Hand steht dort, wo der Werfer steht');
  // Punkt mitten in der Wurfbahn des rechts stehenden Werfers, aber außerhalb der mittleren
  const f = 1500 / R.z, p = { x: R.x * f, y: R.y * f, z: 1500 };
  assert.ok(corridorDistance(p, R) < 0);
  assert.ok(corridorDistance(p) > 0, 'mittlere Wurfbahn trifft den Punkt nicht');
  const c = checkCamera(cameraAt(p));
  assert.ok(c.reasons.includes('steht in der Wurfbahn'));
  assert.equal(c.corridorStance, right.name);
  assert.equal(c.corridorByStance.length, S.length);
});
