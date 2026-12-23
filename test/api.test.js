// Schnittstelle nach außen: Verbindungswechsel und Nachsenden (nachgebauter WebSocket, keine echte Verbindung)
import test from 'node:test';
import assert from 'node:assert/strict';

const sockets = [];
class FakeWebSocket {
  static OPEN = 1;
  constructor(url) { this.url = url; this.readyState = 0; this.sent = []; sockets.push(this); }
  open() { this.readyState = 1; this.onopen?.(); }
  send(json) { this.sent.push(JSON.parse(json)); }
  close() { const was = this.readyState; this.readyState = 3; if (was === 0) queueMicrotask(() => this.onerror?.({})); queueMicrotask(() => this.onclose?.({})); }
}
globalThis.WebSocket = FakeWebSocket;
globalThis.window = { addEventListener() {} };
globalThis.window.parent = globalThis.window;
globalThis.BroadcastChannel = undefined; // hält sonst den Testlauf offen
const { ExternalApi } = await import('../js/api.js');
const tick = () => new Promise((r) => { setImmediate(r); });

test('Nach einer Unterbrechung wird nachgesendet – aber nie an einen anderen Empfänger', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const cmds = [];
  const api = new ExternalApi({ onCommand: (c) => cmds.push(c.cmd), getMatchId: () => 'M1' });
  api.configure({ wsUrl: 'ws://a.test/ws', webhookUrl: '', token: '' }, 'ipad');
  sockets[0].open();
  sockets[0].close(); await tick(); // Verbindung weg
  api.send('turn_completed', { score: 60 });
  t.mock.timers.tick(5000);
  sockets[1].open();
  assert.deepEqual(sockets[1].sent.map((m) => m.type), ['hello', 'connection_restored', 'turn_completed']);
  sockets[1].close(); await tick();
  api.send('turn_completed', { score: 45 });
  api.configure({ wsUrl: 'ws://b.test/ws', webhookUrl: '', token: '' }, 'ipad'); // anderer Empfänger
  sockets.at(-1).open();
  assert.deepEqual(sockets.at(-1).sent.map((m) => m.type), ['hello']);
  api.configure({ wsUrl: '', webhookUrl: '', token: '' }, 'ipad');
});

test('Schnittstelle während des Verbindens ausgeschaltet: Anzeige bleibt „aus“', async () => {
  const status = [];
  const api = new ExternalApi({ onCommand: () => {}, onStatus: (s) => status.push(s) });
  api.configure({ wsUrl: 'ws://a.test/ws', webhookUrl: '', token: '' }, 'ipad');
  api.configure({ wsUrl: '', webhookUrl: '', token: '' }, 'ipad');
  await tick();
  assert.equal(status.at(-1), 'aus');
});
