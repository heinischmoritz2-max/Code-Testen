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
const types = (ws) => ws.sent.map((m) => m.type).filter((t) => t !== 'ping');
/** Schnittstelle für einen Test; am Ende immer ausschalten (sonst halten Zeitgeber den Testlauf offen). */
function api(t, cfg = {}, extra = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
  const log = { status: [], conn: [], cmds: [] };
  const first = sockets.length;
  const a = new ExternalApi({ onCommand: (c) => log.cmds.push(c.cmd), onStatus: (s) => log.status.push(s), onConnection: (up) => log.conn.push(up), getMatchId: () => 'M1', ...extra });
  a.backoff.random = () => 0.5; // ohne Streuung, damit die Wartezeiten feststehen
  a.configure({ wsUrl: 'ws://a.test/ws', webhookUrl: '', token: '', ...cfg }, 'ipad');
  t.after(() => a.configure({ wsUrl: '', webhookUrl: '', token: '' }, 'ipad'));
  return { a, log, sock: (i) => sockets[first + i], count: () => sockets.length - first };
}

test('Nach einer Unterbrechung wird nachgesendet – aber nie an einen anderen Empfänger', async (t) => {
  const { a, sock } = api(t);
  sock(0).open();
  sock(0).close(); await tick(); // Verbindung weg
  a.send('turn_completed', { score: 60 });
  t.mock.timers.tick(2000);
  sock(1).open();
  assert.deepEqual(types(sock(1)), ['hello', 'connection_restored', 'turn_completed']);
  sock(1).close(); await tick();
  a.send('turn_completed', { score: 45 });
  a.configure({ wsUrl: 'ws://b.test/ws', webhookUrl: '', token: '' }, 'ipad'); // anderer Empfänger
  sockets.at(-1).open();
  assert.deepEqual(types(sockets.at(-1)), ['hello']);
});

test('Schnittstelle während des Verbindens ausgeschaltet: Anzeige bleibt „aus“', async (t) => {
  const { a, log } = api(t);
  a.configure({ wsUrl: '', webhookUrl: '', token: '' }, 'ipad');
  await tick();
  assert.equal(log.status.at(-1), 'aus');
});

test('Wiederverbinden mit wachsendem Abstand: 2, 4, 8, 16, 30, 30 s; nach Erfolg wieder von vorn', async (t) => {
  const { sock, count, log } = api(t);
  for (const [i, s] of [2, 4, 8, 16, 30, 30].entries()) {
    sock(i).close(); await tick();
    assert.match(log.status.at(-1), new RegExp(`in ${s} s`));
    t.mock.timers.tick(s * 1000 - 1);
    assert.equal(count(), i + 1, `nicht vor ${s} s`);
    t.mock.timers.tick(1);
    assert.equal(count(), i + 2);
  }
  sock(6).open(); sock(6).close(); await tick();
  assert.match(log.status.at(-1), /in 2 s/);
  assert.deepEqual(log.conn, [true, false], 'nur echte Verbindungen werden gemeldet');
});

test('Verbindungsaufbau ohne Antwort wird nach 10 s abgebrochen; ohne automatisches Verbinden bleibt es dabei', async (t) => {
  const { a, count, log } = api(t, { reconnect: false });
  t.mock.timers.tick(10000); await tick();
  assert.match(log.status.at(-1), /keine Antwort/);
  t.mock.timers.tick(120000);
  assert.equal(count(), 1);
  a.configure({ wsUrl: 'ws://a.test/ws' }, 'ipad'); // „Übernehmen“ verbindet neu
  assert.equal(count(), 2);
});

test('Lebenszeichen: WLAN weg (keine Meldung vom Browser) wird erkannt; ältere Bridge ohne „pong“ bleibt verbunden', async (t) => {
  const { a, sock, log } = api(t);
  const pong = (ws, extra = {}) => { const p = ws.sent.filter((m) => m.type === 'ping').at(-1); a.handleCommand({ cmd: 'pong', id: p.payload.id, clients: 1, ...extra }, 'websocket'); };
  sock(0).open();
  t.mock.timers.tick(6000); await tick(); // keine Antwort auf das erste Lebenszeichen: alte Bridge
  t.mock.timers.tick(120000); await tick();
  assert.equal(a.connected(), true);
  assert.equal(sock(0).sent.filter((m) => m.type === 'ping').length, 1);
  sock(0).close(); await tick(); t.mock.timers.tick(2000);
  sock(1).open(); pong(sock(1)); await tick();
  t.mock.timers.tick(20000); pong(sock(1)); await tick();
  assert.equal(a.connected(), true);
  t.mock.timers.tick(20000); t.mock.timers.tick(6000); await tick(); // jetzt schweigt sie
  assert.equal(a.connected(), false);
  assert.match(log.status.at(-1), /keine Antwort – neuer Versuch/);
  assert.ok(!log.cmds.includes('pong'), 'Lebenszeichen sind keine Befehle');
});

test('Verbindungstest: Laufzeit und Zahl der Empfänger, ohne Verbindung null', async (t) => {
  const { a, sock } = api(t);
  assert.equal(await a.ping(), null);
  sock(0).open();
  const p = a.ping(3000);
  t.mock.timers.tick(40);
  a.handleCommand({ cmd: 'pong', id: sock(0).sent.at(-1).payload.id, clients: 2 }, 'websocket');
  assert.deepEqual(await p, { ms: 40, clients: 2 });
});

test('Webhook: kann nicht bestätigen (oneWay), meldet aber Netzfehler', async (t) => {
  const { a } = api(t, { wsUrl: '', webhookUrl: 'https://hook.test/x' });
  const old = globalThis.fetch;
  t.after(() => { globalThis.fetch = old; });
  assert.equal(a.oneWay(), true);
  assert.equal(a.connected(), false);
  globalThis.fetch = async () => ({});
  a.send('turn_completed', { score: 1 });
  assert.equal(await a.posted(), true);
  globalThis.fetch = async () => { throw new TypeError('offline'); };
  a.send('turn_completed', { score: 2 });
  assert.equal(await a.posted(), false);
});

test('Probelauf: Verbindung ja, aber keine Punkte, weder über WebSocket noch Webhook', async (t) => {
  const { a, sock } = api(t, { webhookUrl: 'https://hook.test/x', dryRun: true });
  const old = globalThis.fetch; let posts = 0; globalThis.fetch = async () => { posts++; return {}; };
  t.after(() => { globalThis.fetch = old; });
  sock(0).open(); await tick();
  const vorher = types(sock(0)).filter((x) => x !== 'hello').length; const postsVorher = posts;
  for (const x of ['dart_hit', 'turn_completed', 'turn_revoked', 'score_updated']) a.send(x, {});
  assert.equal(types(sock(0)).filter((x) => x !== 'hello').length, vorher); assert.equal(posts, postsVorher); assert.equal(a.outbox.length, 0);
  a.configure({ wsUrl: 'ws://a.test/ws', webhookUrl: 'https://hook.test/x', token: '', dryRun: false }, 'ipad');
  a.send('turn_completed', {}); assert.equal(types(sock(0)).at(-1), 'turn_completed'); assert.equal(posts, postsVorher + 1);
});
