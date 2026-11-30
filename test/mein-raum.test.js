// Nachbau des eigenen Aufbaus: Regal, Ständer, Balken und Wände wirken sich richtig aus.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cameraAt, makeCamera, segmentBox, blockedByObstacles } from '../sim/kamera-simulator.mjs';
import { checkCamera } from '../sim/spieler-szene.mjs';
import { ROOM, ROOM_OBSTACLES, SPOTS, ROOM_SETS, checkRoom, mountFor, roomBlockedShare, candidates, ceilingAt } from '../sim/mein-raum.mjs';

test('Quader-Schnitt: Strecke durch den Quader, daneben und davor endend', () => {
  const box = { min: { x: -1, y: -1, z: -1 }, max: { x: 1, y: 1, z: 1 } };
  assert.ok(Math.abs(segmentBox({ x: -5, y: 0, z: 0 }, { x: 5, y: 0, z: 0 }, box.min, box.max) - 0.4) < 1e-9);
  assert.equal(segmentBox({ x: -5, y: 3, z: 0 }, { x: 5, y: 3, z: 0 }, box.min, box.max), null);
  assert.equal(segmentBox({ x: -5, y: 0, z: 0 }, { x: -2, y: 0, z: 0 }, box.min, box.max), null, 'endet vor dem Quader');
  const cam = { pos: { x: 0, y: 0, z: 10 } };
  assert.equal(blockedByObstacles(cam, { x: 0, y: 0, z: -10 }, [{ box }]), true);
  assert.equal(blockedByObstacles(cam, { x: 0, y: 0, z: 2 }, [{ box }]), false, 'Punkt vor dem Quader ist sichtbar');
});

test('Kamera unter dem Regal sieht die Scheibe nicht; neben der Scheibe ist frei', () => {
  assert.ok(roomBlockedShare(cameraAt({ x: 0, y: 700, z: 350 })) > 0.9);
  assert.equal(roomBlockedShare(makeCamera(180, 35)), 0);
  assert.ok(checkRoom(cameraAt({ x: 0, y: 700, z: 350 })).reasons.some((r) => /verdecken/.test(r)));
});

test('Wände, Decke, Regal: Kamera muss in den Raum passen', () => {
  assert.ok(checkRoom(cameraAt({ x: 950, y: 0, z: 500 })).reasons.includes('steckt in der rechten Wand'));
  assert.ok(checkRoom(cameraAt({ x: 0, y: 440, z: 100 })).reasons.some((r) => /Regal/.test(r)));
  assert.ok(ceilingAt(-2000) < ceilingAt(0), 'Dachschräge links');
  assert.ok(checkRoom(cameraAt({ x: -1800, y: -900, z: 600 })).reasons.some((r) => /Decke/.test(r)));
});

test('Befestigung: Arm an Platte/Regal, auf dem Regal, an der Wand, sonst Stativ', () => {
  assert.equal(mountFor(SPOTS['Regal Mitte']().pos).kind, 'regal');
  assert.equal(mountFor(SPOTS['rechte Wand, Bullhöhe']().pos).kind, 'wand');
  assert.equal(mountFor(SPOTS['Arm links 35°']().pos).kind, 'platte');
  assert.equal(mountFor({ x: -400, y: 0, z: 1500 }).kind, 'stativ');
});

test('Auf dem Regal ist die Kamera zu nah: Scheibe nicht ganz im Bild', () => {
  assert.ok(checkCamera(SPOTS['Regal Mitte']()).reasons.includes('Scheibe nicht ganz im Bild'));
});

test('Jede Kategorie 1–6 hat Anordnungen rund um die Scheibe und Plätze in diesem Raum', () => {
  assert.equal(ROOM_OBSTACLES.length, 5, 'Regal, Kante, Ständer, Balken, Schrank');
  for (let n = 1; n <= 6; n++) {
    const c = candidates(n);
    assert.ok(c.filter((x) => x.group === 'rund um die Scheibe').length >= 100, `${n}: Winkel × Abstand × Anordnung`);
    assert.ok(ROOM_SETS[n].length >= 3);
    for (const set of ROOM_SETS[n]) { assert.equal(set.length, n); for (const s of set) assert.ok(SPOTS[s], s); }
  }
  assert.equal(ROOM.rightWall, 880);
});

test('Schrank links: Kamera darin ist ungültig, die empfohlenen linken Kameras haben Abstand', () => {
  assert.ok(ROOM.cabinet, 'Schrank ist im Modell');
  assert.ok(checkRoom(cameraAt({ x: -1000, y: 400, z: 200 })).reasons.includes('steckt in: Schrank'));
  for (const s of ['Arm links 35°', 'Arm links 45°', 'Arm unten links 35°', 'Plattenrand links']) {
    const p = SPOTS[s]().pos;
    assert.ok(p.x - ROOM.cabinet.box.max.x > 250, `${s}: ${Math.round(p.x - ROOM.cabinet.box.max.x)} mm Abstand`);
    assert.deepEqual(checkRoom(SPOTS[s]()).reasons, []);
  }
});

test('Schrank-Plätze: Befestigung „auf dem Schrank“ und flacher Blick', () => {
  for (const n of ['Schrank oben, Handy steht', 'Schrank oben, Mini-Stativ 25 cm', 'Schrank oben, Arm 30 cm nach vorn']) {
    const cam = SPOTS[n]();
    assert.equal(mountFor(cam.pos).kind, 'schrank', n);
    assert.ok(cam.tiltDeg > 50, `${n}: ${cam.tiltDeg}° – flacher als die empfohlenen 35–45°`);
  }
});

test('Eigenes Objektiv je Kamera: hochkant 1× sieht wie quer 1×, Weitwinkel halbiert die Bildpunkte je mm', async () => {
  const { cameraAt, mmPerPixel, boardInFrame } = await import('../sim/kamera-simulator.mjs');
  const pos = { x: 50, y: -1045, z: 925 };
  const quer = cameraAt(pos), hoch = cameraAt(pos, { width: 1080, height: 1920, hfovDeg: 37.3 }), uw = cameraAt(pos, { width: 1080, height: 1920, hfovDeg: 75.5 });
  const px = (c) => 1 / mmPerPixel(c, { x: 0, y: 0 }).mean;
  assert.ok(Math.abs(px(quer) - px(hoch)) / px(quer) < 0.01);
  assert.ok(px(uw) < 0.5 * px(quer));
  assert.equal(hoch.w, 1080); assert.equal(hoch.h, 1920); assert.equal(quer.w, undefined);
  assert.ok(boardInFrame(hoch) && boardInFrame(uw));
});
