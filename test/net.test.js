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

test('Eigener TURN-Server: nur gültige Angaben werden übernommen', async () => {
  const { parseIceServers, peerOptions } = await import('../js/net.js');
  const ok = '[{"urls":"turn:turn.example.com:3478","username":"u","credential":"p"},{"urls":["stun:stun.example.com"]}]';
  assert.equal(parseIceServers(ok).length, 2);
  assert.equal(parseIceServers('kein json'), null);
  assert.equal(parseIceServers('[{"urls":"http://x"}]'), null);
  assert.equal(parseIceServers('[]'), null);
  assert.deepEqual(peerOptions({ iceServers: ok }).config.iceServers[0].urls, 'turn:turn.example.com:3478');
  assert.equal(peerOptions({}).config, undefined, 'ohne Angabe: Standard von PeerJS');
});
