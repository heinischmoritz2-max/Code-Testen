// Kameras nur an echten Befestigungsflächen: Platte, Regal, Balken, Schrank, Türen, Wand.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cameraAt } from '../sim/kamera-simulator.mjs';
import { checkCamera } from '../sim/spieler-szene.mjs';
import { ROOM, checkRoom } from '../sim/mein-raum.mjs';
import { surfaces, mountCandidates, HOLDERS } from '../sim/halterungen.mjs';

test('Alle genannten Halterungen sind als Flächen dabei', () => {
  const ids = surfaces().map((s) => s.id);
  for (const id of ['platte', 'platte-oben', 'regal-kante', 'balken-vorn', 'balken-unten', 'schrank-seite', 'schrank-oben', 'tuer-rechts', 'tuerrahmen-rechts', 'tuer-hinten']) assert.ok(ids.includes(id), id);
  assert.deepEqual(HOLDERS.map((h) => h.L), [50, 150, 300]);
});

test('Kamera sitzt mit dem Halter senkrecht vor der Fläche', () => {
  for (const m of mountCandidates().slice(0, 400)) {
    const d = Math.hypot(m.pos.x - m.at.x, m.pos.y - m.at.y, m.pos.z - m.at.z);
    assert.ok(Math.abs(d - m.L) < 1, `${m.id}: ${d} statt ${m.L}`);
  }
});

test('Auf der Holzplatte nie auf Auffangring oder Scheibe', () => {
  for (const m of mountCandidates().filter((x) => x.surface === 'platte')) assert.ok(Math.hypot(m.at.x, m.at.y) > ROOM.surroundRadius, m.id);
});

test('Unter dem Regal (Tür hinter der Platte) verdeckt das Regal die Scheibe', () => {
  const ms = mountCandidates().filter((x) => x.surface === 'tuer-hinten');
  assert.ok(ms.length > 20);
  for (const m of ms) {
    const cam = cameraAt(m.pos);
    const bad = checkRoom(cam).reasons.length + checkCamera(cam).reasons.length;
    assert.ok(bad > 0, `${m.id} sollte nicht möglich sein`);
  }
});

test('Am Türblatt bewegt sich die Kamera beim Öffnen – als eigene Art markiert', () => {
  const s = surfaces().find((x) => x.id === 'tuer-rechts');
  assert.equal(s.kind, 'tuer');
  assert.ok(s.pts.every((p) => p.z > ROOM.rightDoor.from && p.z < ROOM.rightDoor.to));
});
