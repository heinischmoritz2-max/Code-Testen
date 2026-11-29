// Netz-Logik ohne echte Verbindung: Abmelden stummer Kameras
import test from 'node:test';
import assert from 'node:assert/strict';
import { DeviceHub, CAMERA_TIMEOUT_MS } from '../js/net.js';

test('Zusatzkamera ohne Lebenszeichen wird nach dem Zeitlimit abgemeldet, aktive bleiben', () => {
  const hub = new DeviceHub({});
  const left = [];
  hub.on('cameraLeft', (id) => left.push(id));
  const mkConn = (seen) => ({ lastSeen: seen, open: true, closed: false, close() { this.closed = true; } });
  const now = 1_000_000;
  const stumm = mkConn(now - CAMERA_TIMEOUT_MS - 1);
  const aktiv = mkConn(now - 2000);
  hub.conns.set('iphone', stumm);
  hub.conns.set('ipad2', aktiv);
  hub.dropSilent(now);
  assert.deepEqual(left, ['iphone']);
  assert.ok(stumm.closed);
  assert.ok(hub.conns.has('ipad2') && !hub.conns.has('iphone'));
});
