// PC-Bridge (bridge/server.js): startet eine eigene Instanz auf einem freien Port und prüft sie von außen.
// Braucht die Abhängigkeit der Bridge (cd bridge && npm install) – ohne sie wird der Test übersprungen.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const skip = fs.existsSync(path.join(root, 'bridge/node_modules/ws')) ? false : 'Abhängigkeit fehlt: cd bridge && npm install';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let proc = null, port = 0, exited = false, base = '';

const freePort = () => new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
const alive = async () => { await wait(150); return !exited && (await fetch(`${base}/api/throws`).then((r) => r.ok).catch(() => false)); };
/** Rohe Verbindung: schickt Daten, liefert alles, was zurückkommt. */
const raw = async (parts, pause = 60) => {
  const s = net.connect(port, '127.0.0.1'); let got = '';
  s.on('error', () => {}); s.on('data', (d) => { got += d; });
  await new Promise((r) => { s.on('connect', r); });
  for (const p of parts) { s.write(p); await wait(pause); }
  return { got: () => got, socket: s };
};
const UPGRADE = 'GET /ws?role=client HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n';
/** Text als maskiertes Paket (wie ein Browser es schickt). */
const frame = (text) => { const d = Buffer.from(text); return Buffer.concat([Buffer.from([0x81, 0x80 | d.length, 0, 0, 0, 0]), d]); };

before(async () => {
  if (skip) return;
  port = await freePort(); base = `http://127.0.0.1:${port}`;
  proc = spawn(process.execPath, ['bridge/server.js', '--serve-app'], { cwd: root, env: { ...process.env, PORT: String(port), DARTCAM_TOKEN: '', TLS_CERT: '', TLS_KEY: '' }, stdio: ['ignore', 'pipe', 'inherit'] });
  proc.on('exit', () => { exited = true; });
  await Promise.race([new Promise((r) => { proc.stdout.on('data', (d) => { if (/Bridge auf/.test(d)) r(); }); }), wait(8000)]);
});
after(() => { proc?.kill(); });

test('Bridge: ungültige Pakete, „null“ und abgerissene Verbindungen beenden sie nicht', { skip }, async () => {
  const a = await raw([UPGRADE, Buffer.from([0x81, 0x02, 0x68, 0x69])]); // unmaskiertes Paket: laut Norm ungültig
  assert.match(a.got(), /101 Switching Protocols/);
  assert.ok(await alive(), 'nach ungültigem Paket');
  const b = await raw([UPGRADE, frame('null'), frame('"x"'), frame('kaputt')]);
  assert.ok(await alive(), 'nach „null“');
  b.socket.resetAndDestroy();
  const c = await raw([UPGRADE.replace('/ws?role=client', '/falsch')]);
  assert.match(c.got(), /401 Unauthorized/);
  (await raw([UPGRADE.slice(0, 60)])).socket.resetAndDestroy();
  assert.ok(await alive(), 'nach Abrissen');
});

test('Bridge: Korrektur vor der Bestätigung ändert nicht den Dart der vorigen Aufnahme', { skip }, async () => {
  let n = 0;
  const player = { id: 0, name: 'Jörg' };
  const seg = (name) => (name ? { name } : null);
  const send = (type, dartId, name, extra = {}) => fetch(`${base}/webhook`, { method: 'POST', body: JSON.stringify({ type, eventId: `e${++n}`, matchId: 'm1', payload: { dartId, dartNumber: 1, player, segment: seg(name), ...extra } }) });
  const list = async () => (await (await fetch(`${base}/api/throws`)).json()).map((t) => t.segment?.name ?? '?').join();
  await send('dart_detected', 'a', 'T20'); await send('dart_confirmed', 'a', 'T20');
  // nächste Aufnahme desselben Spielers, wieder Dart 1: noch vor der Bestätigung korrigiert
  await send('dart_detected', 'b', 'S5'); await send('dart_corrected', 'b', 'S20', { previous: 'S5' });
  assert.equal(await list(), 'T20');
  await send('dart_confirmed', 'b', 'S20');
  assert.equal(await list(), 'T20,S20');
  await send('dart_corrected', 'b', 'D20'); // nach der Bestätigung: Eintrag wird geändert
  assert.equal(await list(), 'T20,D20');
  await send('dart_corrected', 'b', null, { uncertain: true }); await send('dart_corrected', 'b', 'S1'); await send('dart_confirmed', 'b', 'S1');
  assert.equal(await list(), 'T20,S1', 'erneut bestätigt: kein zweiter Eintrag');
  await send('dart_removed', 'b', 'S1');
  assert.equal(await list(), 'T20');
  await send('dart_removed', 'c', 'S1'); // nie bestätigt
  assert.equal(await list(), 'T20');
  // ältere App-Stände ohne dartId: Zuordnung wie bisher über Spieler und Dart-Nummer
  await send('dart_confirmed', undefined, 'S7'); await send('dart_corrected', undefined, 'S8');
  assert.equal(await list(), 'T20,S8');
  await send('dart_removed', undefined, 'S8');
  assert.equal(await list(), 'T20');
});

test('Bridge mit --serve-app: liefert die App, aber keine anderen Dateien', { skip }, async () => {
  const status = (p) => fetch(`${base}/app/${p}`).then((r) => r.status);
  const assets = fs.readFileSync(path.join(root, 'sw.js'), 'utf8').match(/const ASSETS = \[([\s\S]*?)\];/)[1].match(/'([^']+)'/g).map((x) => x.slice(1, -1));
  for (const f of [...assets, 'sw.js', 'docs/API.md', 'bridge/userscript.user.js']) assert.equal(await status(f === './' ? '' : f), 200, f);
  for (const f of ['.git/config', '.gitignore', 'package.json', 'bridge/server.js', 'bridge/package.json', 'bridge/node_modules/ws/package.json', 'node_modules/', 'netlify/zugang/core.js', 'js/%2e%2e%2f.git%2fconfig', '%2e%2e%2f%2e%2e%2fetc%2fpasswd', 'js']) assert.equal(await status(f), 404, f);
  assert.ok(await alive());
});

test('Bridge: zu große Anfrage wird beendet, geteilte Umlaute bleiben richtig', { skip }, async () => {
  const big = await Promise.race([fetch(`${base}/api/command`, { method: 'POST', body: 'x'.repeat(3e6) }).then((r) => r.status, () => 'getrennt'), wait(3000).then(() => 'hängt')]);
  assert.notEqual(big, 'hängt');
  assert.ok(await alive());
  const body = Buffer.from(JSON.stringify({ type: 'dart_confirmed', eventId: 'umlaut', matchId: 'm2', payload: { dartId: 'u', dartNumber: 1, player: { id: 0, name: 'Jörg' }, segment: { name: 'S1' } } }));
  const cut = body.indexOf(Buffer.from('ö')) + 1; // mitten im Umlaut
  await raw([`POST /webhook HTTP/1.1\r\nHost: x\r\nContent-Length: ${body.length}\r\nConnection: close\r\n\r\n`, body.subarray(0, cut), body.subarray(cut)]);
  const t = (await (await fetch(`${base}/api/throws`)).json()).find((x) => x.matchId === 'm2');
  assert.equal(t?.player.name, 'Jörg');
});

test('Bridge: beantwortet Lebenszeichen und nennt die Zahl der empfangenden Programme', { skip }, async () => {
  const { WebSocket } = await import('../bridge/node_modules/ws/wrapper.mjs').then((m) => ({ WebSocket: m.WebSocket || m.default }));
  const open = (role) => new Promise((r) => { const w = new WebSocket(`${base.replace('http', 'ws')}/ws?role=${role}`); w.on('open', () => r(w)); });
  const scorer = await open('scorer');
  const got = [];
  scorer.on('message', (d) => got.push(JSON.parse(d)));
  const seen = [];
  const ping = async (id) => { scorer.send(JSON.stringify({ dartcam: true, type: 'ping', eventId: id, payload: { id } })); await wait(150); return got.find((m) => m.cmd === 'pong' && m.id === id); };
  const before = (await ping('p1')).clients;
  const client = await open('client');
  client.on('message', (d) => seen.push(JSON.parse(d)));
  assert.equal((await ping('p2')).clients, before + 1);
  assert.ok(!seen.some((m) => m.type === 'ping'), 'Lebenszeichen gehen die Programme nichts an');
  scorer.close(); client.close();
});
