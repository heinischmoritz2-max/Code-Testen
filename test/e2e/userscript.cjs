// Userscript: trägt auf eigenen Seiten ein und meldet ehrlich „eingetragen“; auf DartCounter-Seiten tut es nichts.
// Die „DartCounter“-Seite wird von Playwright lokal ausgeliefert (page.route) – es geht nichts ins Internet.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const script = fs.readFileSync(process.env.SKRIPT || path.join(__dirname, '../../bridge/userscript.user.js'), 'utf8');
const html = '<!doctype html><title>Test</title><form onsubmit="return false"><input type="number" id="score"></form><ul id="log"></ul><script>document.getElementById("score").addEventListener("change",(e)=>{const li=document.createElement("li");li.textContent=e.target.value;document.getElementById("log").appendChild(li);});</script>';

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext();
  await ctx.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (u.hostname === 'dartcounter.net') return route.fulfill({ contentType: 'text/html', body: html });
    return route.continue();
  });
  // Eigene Seite (localhost) und „DartCounter“ mit Userscript
  const own = await ctx.newPage();
  if (process.env.DEBUG) { own.on('websocket', (ws) => { console.log('ws', ws.url()); ws.on('close', () => console.log('ws zu')); }); own.on('console', (m) => console.log('console', m.text())); }
  await own.goto('http://localhost:8080/test/e2e/eigene-seite.html');
  await own.addScriptTag({ content: script });
  const dc = await ctx.newPage();
  await dc.goto('https://dartcounter.net/');
  await dc.addScriptTag({ content: script });
  // DartKamm mit Ziel „DartKamm-Schnittstelle“
  const app = await ctx.newPage();
  await app.addInitScript(() => { if (!sessionStorage.getItem('i')) { sessionStorage.setItem('i', 1); localStorage.setItem('dartcam.settings', JSON.stringify({ speech: false, commitDelay: false, wsUrl: 'ws://localhost:8787/ws', integration: { dartkamm_api: { on: true } } })); } });
  await app.goto('http://localhost:8080/#master');
  await app.waitForFunction(() => /verbunden/.test(document.querySelector('#api-status').textContent), null, { timeout: 10000 });
  await own.waitForTimeout(1500);
  await app.evaluate(() => { const m = window.dartcam.master; for (const n of [20, 19, 18]) m.manualDart({ number: n, multiplier: 1, score: n, name: 'S' + n }); });
  await app.waitForTimeout(2500);
  console.log('Eigene Seite – eingetragen:', JSON.stringify(await own.$$eval('#log li', (l) => l.map((x) => x.textContent))), '| Badge:', await own.evaluate(() => [...document.querySelectorAll('div')].map((d) => d.textContent).find((t) => t.startsWith('DartKamm')) || '–'));
  console.log('DartKamm-Status:', await app.textContent('[data-st=target] span'));
  console.log('„DartCounter“-Seite – eingetragen:', JSON.stringify(await dc.$$eval('#log li', (l) => l.map((x) => x.textContent))), '| Badge vorhanden:', await dc.evaluate(() => [...document.querySelectorAll('div')].some((d) => d.textContent.startsWith('DartKamm'))));
  await app.close(); await own.close(); await dc.close();

  // ---- Zuverlässigkeit: Ereignisse direkt über die Bridge (POST /webhook), Rückmeldungen als Haupt-App mitlesen
  const results = [];
  const ok = (n, c, i = '') => { results.push(!!c); console.log(`${c ? 'OK    ' : 'FEHLER'} ${n}${i ? ` – ${i}` : ''}`); };
  const p = await ctx.newPage();
  await p.addInitScript({ content: `window.__acks = []; { const s = WebSocket.prototype.send; WebSocket.prototype.send = function (d) { try { window.__acks.push(JSON.parse(d)); } catch { /* egal */ } return s.call(this, d); }; }\ndocument.addEventListener('DOMContentLoaded', () => {\n${script}\n});` });
  const id = `us-${Date.now()}`;
  const turn = (n, score, extra = {}, attempt = 1) => fetch('http://localhost:8787/webhook', { method: 'POST', body: JSON.stringify({ type: 'turn_completed', eventId: `${id}-${n}`, attempt, matchId: 'm', payload: { score, bust: false, ...extra } }) });
  const connected = () => p.waitForFunction(() => [...document.querySelectorAll('div')].some((d) => d.textContent === 'DartKamm: verbunden'), null, { timeout: 8000 });
  const list = () => p.evaluate(() => JSON.parse(localStorage.liste || '[]').join());
  const last = () => p.evaluate(() => window.__acks.at(-1) || {});
  const SEITE = 'http://localhost:8080/test/e2e/eigene-seite.html';
  await p.goto(`${SEITE}?ohne-feld`); await p.evaluate(() => { delete localStorage.liste; }); await connected();
  await turn(1, 60); await p.waitForTimeout(300);
  ok('Kein Eingabefeld: abgelehnt gemeldet', (await last()).status === 'rejected', JSON.stringify(await last()));
  await p.evaluate(() => window.feld());
  await turn(1, 60, {}, 2); await p.waitForTimeout(300);
  ok('Zweiter Versuch mit Feld: wird wirklich eingetragen', await list() === '60' && (await last()).status === 'entered', `${await list()} / ${(await last()).status}`);
  await turn(1, 60, {}, 3); await p.waitForTimeout(300);
  ok('Dritter Versuch: nicht doppelt', await list() === '60' && (await last()).status === 'entered', await list());
  await turn(2, 45, { corrected: true }); await p.waitForTimeout(300);
  ok('Korrektur einer gewerteten Aufnahme: nicht eingetragen, sondern gemeldet', await list() === '60' && (await last()).status === 'rejected' && /von Hand/.test((await last()).reason), JSON.stringify(await last()));
  await p.goto(`${SEITE}?neuladen`); await p.evaluate(() => { delete localStorage.liste; }); await connected();
  await turn(3, 26); await p.waitForTimeout(600); await connected();
  await turn(3, 26, {}, 2); await p.waitForTimeout(600);
  ok('Seite lädt nach dem Absenden neu: Wiederholung trägt nichts doppelt ein', await list() === '26', await list());
  await b.close();
  process.exit(results.every(Boolean) ? 0 : 1);
})();
