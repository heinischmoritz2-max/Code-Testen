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
  assert.deepEqual(HOLDERS.map((h) => h.L), [50, 150, 300, 450]);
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

test('Unter dem Regal (Tür hinter der Platte): fast überall verdeckt das Regal – nur mit langem Arm knapp darunter frei', async () => {
  const { armBlockedBy } = await import('../sim/halterungen.mjs');
  const ms = mountCandidates().filter((x) => x.surface === 'tuer-hinten');
  assert.ok(ms.length > 20);
  const free = ms.filter((m) => {
    const cam = cameraAt(m.pos);
    return checkRoom(cam).reasons.length + checkCamera(cam).reasons.length + (armBlockedBy(m) ? 1 : 0) === 0;
  });
  assert.ok(free.length / ms.length < 0.1, `${free.length} von ${ms.length} frei`);
  for (const m of free) {
    assert.ok(m.L >= 450, `${m.id}: nur mit langem Arm`);
    assert.ok(m.pos.y - ROOM.shelf.box.max.y < 100 && m.pos.z > ROOM.shelf.box.max.z + 100, `${m.id}: knapp unter dem Regal und davor`);
  }
});

test('Am Türblatt bewegt sich die Kamera beim Öffnen – als eigene Art markiert', () => {
  const s = surfaces().find((x) => x.id === 'tuer-rechts');
  assert.equal(s.kind, 'tuer');
  assert.ok(s.pts.every((p) => p.z > ROOM.rightDoor.from && p.z < ROOM.rightDoor.to));
});

test('Halter dürfen nicht durch Regal, Platte, Balken oder Schrank gehen', async () => {
  const { armBlockedBy } = await import('../sim/halterungen.mjs');
  // von der Tür unter dem Regal schräg nach oben nach vorn → durch das Regal
  assert.equal(armBlockedBy({ at: { x: 0, y: 600, z: ROOM.wall }, pos: { x: 0, y: 200, z: 300 } }), 'Regal');
  // von der Regalkante schräg nach vorn-oben → frei
  assert.equal(armBlockedBy({ at: { x: 200, y: ROOM.shelf.box.min.y, z: ROOM.shelf.box.max.z }, pos: { x: 200, y: 280, z: 490 } }), null);
});

test('Decke und Dachschräge: Deckenstangen hängen von der Decke; Strategie Schrank + Decke braucht beides', async () => {
  const { STRATEGIES } = await import('../sim/halterungen.mjs');
  const { ceilingAt } = await import('../sim/mein-raum.mjs');
  const ms = mountCandidates().filter((m) => m.surface === 'decke' || m.surface === 'schraege');
  assert.ok(ms.length > 100);
  for (const m of ms) {
    assert.ok(Math.abs((ROOM.bullHeight - m.at.y) - ceilingAt(m.at.x)) < 1, `${m.id}: Halter sitzt an der Decke`);
    assert.ok(m.pos.y > m.at.y, `${m.id}: Kamera hängt darunter`);
  }
  const sd = STRATEGIES.find((s) => s.id === 'schrank-decke');
  assert.equal(sd.mustAll.length, 2);
});

test('Ohne Halter: direkt an der Decke möglich, Strategien lassen nur Stellen bis 8 cm Abstand zu', async () => {
  const { DIRECT_STRATEGIES, DIRECT_MAX_L } = await import('../sim/halterungen.mjs');
  const direct = mountCandidates().filter((m) => m.surface === 'decke' && m.L === 80);
  assert.ok(direct.length > 50);
  for (const m of direct) assert.ok(m.pos.y - m.at.y === 80 && m.dir === 'n', `${m.id}: Kamera sitzt direkt unter der Decke`);
  assert.ok(DIRECT_STRATEGIES.length >= 5);
  for (const s of DIRECT_STRATEGIES) assert.equal(s.maxL, DIRECT_MAX_L);
  assert.ok(mountCandidates().filter((m) => m.L <= DIRECT_MAX_L).every((m) => m.dir === 'n'), 'ohne Halter keine schräge Richtung');
});
