import test from 'node:test';
import assert from 'node:assert/strict';
import { BullOff } from '../js/bulloff.js';

const P = [{ name: 'A' }, { name: 'B' }, { name: 'C' }];

test('Näher an der Mitte beginnt', () => {
  const b = new BullOff(P.slice(0, 2));
  assert.equal(b.current, 0);
  b.record({ point: { x: 20, y: 5 }, errMm: 1 });
  assert.equal(b.current, 1);
  const r = b.record({ point: { x: -3, y: 12 }, errMm: 1 }).result;
  assert.equal(r.decided, true);
  assert.equal(r.winner, 1);
  assert.ok(r.margin > 7);
});

test('Unsicherer Wurf wird nicht gewertet', () => {
  const b = new BullOff(P.slice(0, 2));
  const r = b.record({ point: { x: 1, y: 1 }, uncertain: true });
  assert.equal(r.ok, false);
  assert.equal(b.current, 0);
});

test('Zu knapp → neu werfen, nur die Beteiligten, umgekehrte Reihenfolge', () => {
  const b = new BullOff(P);
  b.record({ point: { x: 30, y: 0 }, errMm: 1 });   // A 30 mm
  b.record({ point: { x: 0, y: 30.8 }, errMm: 1 }); // B 30,8 mm – innerhalb Messunsicherheit
  const r = b.record({ point: { x: 60, y: 0 }, errMm: 1 }).result; // C 60 mm
  assert.equal(r.decided, false);
  assert.deepEqual(r.tie.sort(), [0, 1]);
  b.rethrow();
  assert.equal(b.current, 1, 'B wirft zuerst');
  b.record({ point: { x: 9, y: 0 }, errMm: 1 });
  const r2 = b.record({ point: { x: 25, y: 0 }, errMm: 1 }).result;
  assert.equal(r2.winner, 1);
});

test('Beide im Bull (50) → neu werfen; alle daneben → neu werfen', () => {
  const b = new BullOff(P.slice(0, 2));
  b.record({ point: { x: 1, y: 0 }, errMm: 0.5 });
  const r = b.record({ point: { x: 5, y: 0 }, errMm: 0.5 }).result;
  assert.equal(r.decided, false);
  assert.match(r.reason, /Bull/);
  const c = new BullOff(P.slice(0, 2));
  c.record({ point: null }); const r2 = c.record({ point: null }).result;
  assert.equal(r2.decided, false);
  const d = new BullOff(P.slice(0, 2));
  d.record({ point: null }); assert.equal(d.record({ point: { x: 100, y: 0 } }).result.winner, 1);
  d.undo(); assert.equal(d.current, 1);
});

test('Rückgängig nach der Auswertung: die Runde steht nur einmal in der Rundenliste', () => {
  const b = new BullOff(P.slice(0, 2));
  b.record({ point: { x: 10, y: 0 } });
  b.record({ point: { x: 50, y: 0 } });
  assert.equal(b.rounds.length, 1);
  b.undo();
  assert.equal(b.rounds.length, 0);
  b.record({ point: { x: 2, y: 0 } });
  assert.equal(b.rounds.length, 1);
  assert.equal(b.result.winner, 1);
  // Rückgängig mitten in der Runde ändert die Liste nicht
  const c = new BullOff(P.slice(0, 2));
  c.record({ point: { x: 1, y: 0 } }); c.record({ point: { x: 2, y: 0 } }); // gleiches Feld → neu werfen
  c.rethrow();
  c.record({ point: { x: 30, y: 0 } });
  c.undo();
  assert.equal(c.rounds.length, 1);
});
