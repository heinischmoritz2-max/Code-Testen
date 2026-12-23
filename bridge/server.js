#!/usr/bin/env node
// DartKamm Bridge – verteilt die Ereignisse der DartKamm-App an andere Programme.
//
//   WebSocket  /ws?role=scorer   ← die DartKamm-App (Hauptgerät) verbindet sich hierher
//   WebSocket  /ws?role=client   ← andere Apps / Overlays / Skripte empfangen Ereignisse und senden Befehle
//   GET        /api/state        aktueller Spielstand
//   GET        /api/throws       letzte Würfe
//   GET        /api/events       Server-Sent Events (Live-Stream für einfache Clients)
//   POST       /api/command      Befehl an DartKamm, z. B. {"cmd":"next"}
//   POST       /webhook          Empfang für die Webhook-Funktion der App
//   GET        /userscript.user.js  Browser-Userscript zum Eintragen in Web-Dart-Apps
//   GET        /app/…            (optional, --serve-app) liefert die DartKamm-App selbst aus
//
// Umgebungsvariablen: PORT (Standard 8787), DARTCAM_TOKEN, TLS_CERT, TLS_KEY

import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 8787;
const TOKEN = process.env.DARTCAM_TOKEN || '';
const SERVE_APP = process.argv.includes('--serve-app');
const APP_ROOT = path.resolve(here, '..');
const MAX_BYTES = 1e6; // größte Nachricht (REST und WebSocket)
// --serve-app liefert nur die Dateien der App aus (gleiche Auswahl wie scripts/build-web.mjs) – nie .git, den
// Zertifikatsschlüssel im Bridge-Ordner oder andere Dateien, die zufällig neben der App liegen
const APP_FILES = new Set(['index.html', 'styles.css', 'manifest.webmanifest', 'sw.js', 'robots.txt', path.join('bridge', 'userscript.user.js')]);
const APP_DIRS = new Set(['js', 'vendor', 'icons', 'docs']);

let lastState = null;
const throws = [];
// Idempotenz: bereits verarbeitete eventIds (z. B. nach Wiederverbindung nachgesendet) werden verworfen
const seenIds = new Set();
const seenOrder = [];
function alreadySeen(id) {
  if (!id) return false;
  if (seenIds.has(id)) return true;
  seenIds.add(id);
  seenOrder.push(id);
  if (seenOrder.length > 5000) seenIds.delete(seenOrder.shift());
  return false;
}
const sseClients = new Set();

function authorized(url, headers = {}) {
  if (!TOKEN) return true;
  const auth = headers.authorization || '';
  return url.searchParams.get('token') === TOKEN || auth === `Bearer ${TOKEN}`;
}

/** Datei der App zur Adresse /app/… oder null, wenn sie nicht zur App gehört. */
function appFile(pathname) {
  const rel = path.relative(APP_ROOT, path.resolve(APP_ROOT, decodeURIComponent(pathname.replace(/^\/app\/?/, '')) || 'index.html'));
  const parts = rel.split(path.sep);
  if (parts.some((x) => x.startsWith('.'))) return null; // versteckte Dateien und „..“
  return APP_FILES.has(rel) || (parts.length > 1 && APP_DIRS.has(parts[0])) ? path.join(APP_ROOT, rel) : null;
}

function log(...a) { console.log(new Date().toISOString().slice(11, 19), ...a); }

// ---------------------------------------------------------------------------
// Ereignisverteilung
// ---------------------------------------------------------------------------
function handleEvent(msg, from) {
  if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;
  if (msg.type === 'ping') { // Lebenszeichen bzw. „Verbindung testen“: nur dem Absender antworten
    from?.send(JSON.stringify({ cmd: 'pong', id: msg.payload?.id, clients: [...wss.clients].filter((c) => c.role === 'client' && c.readyState === 1).length + sseClients.size }));
    return;
  }
  // Duplikate (z. B. nach Wiederverbindung nachgesendet) verwerfen. Eine bewusste Wiederholung
  // (attempt > 1, weil der Empfänger nicht bestätigt hat) wird weitergereicht – Empfänger
  // erkennen Doppelte selbst an der eventId und bestätigen erneut.
  if (msg.eventId && alreadySeen(`${msg.eventId}#${msg.attempt || 1}`)) return;
  if (msg.type === 'score_updated' || msg.type === 'state') lastState = msg.payload;
  updateThrows(msg);
  if (msg.type !== 'score_updated') log('Ereignis', msg.type, msg.payload?.segment?.name ?? msg.payload?.score ?? '');
  const json = JSON.stringify(msg);
  for (const c of wss.clients) {
    if (c !== from && c.role === 'client' && c.readyState === 1) c.send(json);
  }
  for (const res of sseClients) res.write(`event: ${msg.type}\ndata: ${json}\n\n`);
}

/**
 * Wurfliste (GET /api/throws): nur bestätigte Darts, mit späteren Korrekturen. Zugeordnet wird über die dartId –
 * eine Korrektur VOR der Bestätigung betrifft keinen Eintrag (sonst träfe sie den Dart der vorigen Aufnahme).
 * Ältere App-Stände senden keine dartId: dort zählen Spieler und Dart-Nummer.
 */
function updateThrows(msg) {
  const p = msg.payload || {};
  const same = (x) => x.matchId === msg.matchId && (p.dartId ? x.dartId === p.dartId : !x.dartId && x.dartNumber === p.dartNumber && x.player?.id === p.player?.id);
  const find = () => { for (let i = throws.length - 1; i >= 0; i--) if (same(throws[i])) return i; return -1; };
  if (msg.type === 'dart_confirmed') {
    const entry = { ts: msg.ts, eventId: msg.eventId, matchId: msg.matchId, ...p };
    const i = p.dartId ? find() : -1;
    if (i >= 0) throws[i] = entry; // erneut bestätigt (z. B. zwischendurch „nicht sicher“): kein zweiter Eintrag
    else if (throws.push(entry) > 200) throws.shift();
  } else if (msg.type === 'dart_corrected') {
    const i = find();
    if (i >= 0) Object.assign(throws[i], p);
  } else if (msg.type === 'dart_removed') {
    const i = find();
    if (i >= 0) throws.splice(i, 1);
  }
}

function sendCommand(cmd) {
  let n = 0;
  const json = JSON.stringify(cmd);
  for (const c of wss.clients) {
    if (c.role === 'scorer' && c.readyState === 1) { c.send(json); n++; }
  }
  log('Befehl', cmd.cmd, `→ ${n} Scorer`);
  return n;
}

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.md': 'text/markdown; charset=utf-8',
};

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.setEncoding('utf8'); // Umlaute auch dann richtig, wenn sie auf zwei Pakete verteilt ankommen
    req.on('data', (c) => { data += c; if (data.length > MAX_BYTES) { reject(new Error('zu groß')); req.destroy(); } });
    req.on('end', () => resolve(data));
    req.on('error', reject);
    req.on('close', () => reject(new Error('abgebrochen'))); // nach „end“ ohne Wirkung
  });
}

function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
  res.end(JSON.stringify(obj));
}

function serveFile(res, file) {
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end('Nicht gefunden'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
}

/** Fehlerhafte Anfragen (z. B. ungültige URL-Kodierung) dürfen die Bridge nie zum Absturz bringen. */
function parseUrl(raw) {
  try { return new URL(raw, 'http://x'); } catch { return null; }
}

async function onRequest(req, res) {
  try {
    await handleRequest(req, res);
  } catch (e) {
    log('Anfrage fehlerhaft:', e.message);
    if (!res.headersSent) { res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' }); }
    res.end('Ungültige Anfrage');
  }
}

async function handleRequest(req, res) {
  const url = parseUrl(req.url);
  if (!url) { res.writeHead(400); return res.end('Ungültige Anfrage'); }
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    });
    return res.end();
  }

  if (url.pathname === '/' && !SERVE_APP) {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end(`DartKamm Bridge läuft.\nWebSocket: /ws   REST: /api/state, /api/throws, /api/events, /api/command\nVerbundene Scorer: ${[...wss.clients].filter((c) => c.role === 'scorer').length}\n`);
  }
  if (url.pathname === '/userscript.user.js') return serveFile(res, path.join(here, 'userscript.user.js'));
  if (SERVE_APP && (url.pathname === '/' || url.pathname.startsWith('/app'))) {
    if (url.pathname === '/' || url.pathname === '/app') { res.writeHead(302, { Location: '/app/' }); return res.end(); }
    const file = appFile(url.pathname);
    if (!file) { res.writeHead(404); return res.end('Nicht gefunden'); }
    return serveFile(res, file);
  }

  if (!url.pathname.startsWith('/api/') && url.pathname !== '/webhook') { res.writeHead(404); return res.end('Nicht gefunden'); }
  if (!authorized(url, req.headers)) return json(res, 401, { error: 'Token fehlt oder falsch' });

  if (req.method === 'GET' && url.pathname === '/api/state') return json(res, 200, lastState || {});
  if (req.method === 'GET' && url.pathname === '/api/throws') {
    const n = Math.min(200, Number(url.searchParams.get('limit')) || 30);
    return json(res, 200, throws.slice(-n));
  }
  if (req.method === 'GET' && url.pathname === '/api/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'Access-Control-Allow-Origin': '*',
    });
    res.write(lastState ? `event: score_updated\ndata: ${JSON.stringify({ type: 'score_updated', payload: lastState })}\n\n` : ': verbunden\n\n');
    res.on('error', () => {});
    sseClients.add(res);
    const ping = setInterval(() => res.write(': ping\n\n'), 25000);
    req.on('close', () => { clearInterval(ping); sseClients.delete(res); });
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/command') {
    try {
      const cmd = JSON.parse(await readBody(req));
      if (typeof cmd.cmd !== 'string') return json(res, 400, { error: 'Feld "cmd" fehlt' });
      const delivered = sendCommand(cmd);
      return json(res, delivered ? 200 : 503, { delivered });
    } catch { return json(res, 400, { error: 'Ungültiges JSON' }); }
  }
  if (req.method === 'POST' && url.pathname === '/webhook') {
    try { handleEvent(JSON.parse(await readBody(req)), null); } catch { /* ignorieren */ }
    res.writeHead(204, { 'Access-Control-Allow-Origin': '*' });
    return res.end();
  }
  return json(res, 404, { error: 'Unbekannter Endpunkt' });
}

const tls = process.env.TLS_CERT && process.env.TLS_KEY
  ? { cert: fs.readFileSync(process.env.TLS_CERT), key: fs.readFileSync(process.env.TLS_KEY) }
  : null;
const server = tls ? https.createServer(tls, onRequest) : http.createServer(onRequest);

// ---------------------------------------------------------------------------
// WebSocket
// ---------------------------------------------------------------------------
// Fehler einer einzelnen Verbindung (abgerissen, ungültiges Paket) dürfen die Bridge nie beenden – deshalb hat jede
// Verbindung einen eigenen Fehler-Empfänger
const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_BYTES });
server.on('upgrade', (req, socket, head) => {
  socket.on('error', () => socket.destroy());
  const url = parseUrl(req.url);
  if (!url || url.pathname !== '/ws' || !authorized(url, req.headers)) return socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
  wss.handleUpgrade(req, socket, head, (ws) => {
    ws.role = url.searchParams.get('role') === 'scorer' ? 'scorer' : 'client';
    log(`${ws.role === 'scorer' ? 'DartKamm' : 'Client'} verbunden (${req.socket.remoteAddress})`);
    if (ws.role === 'client' && lastState) ws.send(JSON.stringify({ dartcam: true, v: 2, type: 'score_updated', ts: new Date().toISOString(), payload: lastState }));
    ws.on('error', (e) => log('Verbindungsfehler:', e.message));
    ws.on('message', (raw) => {
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch { return; }
      if (ws.role === 'scorer') handleEvent(msg, ws);
      else if (typeof msg?.cmd === 'string') sendCommand(msg); // auch „null“ ist gültiges JSON
    });
    ws.on('close', () => log(`${ws.role === 'scorer' ? 'DartKamm' : 'Client'} getrennt`));
  });
});

server.on('error', (e) => {
  log(e.code === 'EADDRINUSE' ? `Port ${PORT} ist schon belegt – läuft die Bridge bereits? Anderer Port: PORT=8788 npm start` : `Start fehlgeschlagen: ${e.message}`);
  process.exit(1);
});
server.listen(PORT, () => {
  const proto = tls ? 'https' : 'http';
  log(`DartKamm Bridge auf ${proto}://0.0.0.0:${PORT}  (WebSocket: ${tls ? 'wss' : 'ws'}://<IP>:${PORT}/ws)`);
  if (TOKEN) log('Token-Schutz aktiv');
  else log('Hinweis: ohne DARTCAM_TOKEN kann jede Webseite und jedes Gerät im Netz Befehle schicken und Würfe mitlesen – für den Dauerbetrieb DARTCAM_TOKEN setzen.');
  if (SERVE_APP) log(`App: ${proto}://<IP>:${PORT}/app/`);
});
