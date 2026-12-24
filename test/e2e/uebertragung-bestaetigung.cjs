// Punkteübertragung über die eigene Schnittstelle mit der ECHTEN App und der ECHTEN Bridge: Bestätigung, Wiederholung,
// Abgleich, Rücknahme, Freigabe, Probelauf, Verbindungsabbruch, Neustart der App.
// TESTEMPFÄNGER: ein WebSocket-Client an der Bridge spielt das empfangende Programm und zählt selbst mit (kein echtes Fremd-Programm).
// Voraussetzung: App auf :8080 (siehe test/e2e/README.md). Startet eine eigene Bridge auf :8788, um sie abschalten zu können.
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const WebSocket = require('../../bridge/node_modules/ws');
const PORT = 8788;
const results = [];
const ok = (n, c, i = '') => { results.push(!!c); console.log(`${c ? 'OK    ' : 'FEHLER'} ${n}${i ? ` – ${i}` : ''}`); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const rx = { ack: true, seen: new Set(), turns: new Map(), got: [], ws: null };
rx.score = (i, start) => [...rx.turns.values()].filter((t) => t.player === i).reduce((a, t) => a - t.points, start);
async function bridgeUp() {
  const proc = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '../../bridge'), env: { ...process.env, PORT: String(PORT), DARTCAM_TOKEN: 'test-token' }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((r) => proc.stdout.on('data', (d) => { if (/Bridge auf/.test(d)) r(); }));
  rx.ws = new WebSocket(`ws://localhost:${PORT}/ws?role=client&token=test-token`);
  rx.ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    if (!m.type || m.type === 'score_updated') return;
    rx.got.push(m);
    if (m.type === 'score_resync') { rx.turns.clear(); m.payload.state.players.forEach((p, i) => rx.turns.set(`stand${i}`, { player: i, points: m.payload.state.startScore - p.score })); return; }
    if (m.type !== 'turn_completed' && m.type !== 'turn_revoked') return;
    if (!rx.ack) return;
    if (!rx.seen.has(m.eventId)) {
      rx.seen.add(m.eventId);
      if (m.type === 'turn_revoked') rx.turns.delete(m.payload.turnId);
      else rx.turns.set(m.payload.turnId, { player: m.payload.player.id, points: m.payload.bust ? 0 : m.payload.score });
    }
    rx.ws.send(JSON.stringify({ cmd: 'ack', eventId: m.eventId, status: 'accepted', matchId: m.matchId }));
  });
  await new Promise((r) => rx.ws.on('open', r));
  return proc;
}

(async () => {
  let bridge = await bridgeUp();
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 1180, height: 900 } })).newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('dialog', (d) => d.accept());
  await p.addInitScript((port) => {
    if (sessionStorage.getItem('i')) return; sessionStorage.setItem('i', 1);
    // altes Format („target“) – muss übernommen werden
    localStorage.setItem('dartcam.settings', JSON.stringify({ speech: false, commitDelay: false, wsUrl: `ws://localhost:${port}/ws`, token: 'test-token', target: 'dartkamm_api', game: { participants: [{ name: 'Anna' }, { name: 'Ben' }], starter: 'order' } }));
  }, PORT);
  await p.goto('http://localhost:8080/#master');
  const online = () => p.waitForFunction(() => /^verbunden/.test(document.querySelector('#api-status').textContent), null, { timeout: 20000 });
  await online();
  const target = () => p.evaluate(() => document.querySelector('[data-st=target] span').textContent);
  const targetIs = (re, timeout = 8000) => p.waitForFunction((s) => new RegExp(s).test(document.querySelector('[data-st=target] span').textContent), re, { timeout }).then(() => true, () => false);
  const cards = () => p.evaluate(() => (document.querySelector('#transfer-cards').hidden ? '' : document.querySelector('#transfer-cards').innerText.replace(/\s*\n+\s*/g, ' | ')));
  const act = (kind, extra = {}) => p.evaluate((a) => { const m = window.dartcam.master; m.nextGuard = null; m.action(a); }, { kind, ...extra });
  const turn = async (n) => { await p.evaluate((x) => { const m = window.dartcam.master; for (let i = 0; i < 3; i++) m.manualDart({ number: x, multiplier: 1, score: x, name: `S${x}` }); }, n); }; // ohne Korrekturzeit schaltet die App danach selbst weiter
  const mine = () => p.evaluate(() => window.dartcam.master.game.state.players.map((x) => x.score));
  const same = async () => { const m = await mine(); return m.join() === [rx.score(0, 501), rx.score(1, 501)].join() ? true : `${m} ≠ ${rx.score(0, 501)},${rx.score(1, 501)}`; };
  const turns = () => rx.got.filter((m) => m.type.startsWith('turn_'));

  ok('Früheres Einzelziel übernommen', await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('dartcam.settings')); return window.dartcam.settings.integration.dartkamm_api.on && !('target' in window.dartcam.settings) && (s.integration ? s.integration.dartkamm_api.on : true); }));
  ok('Am Anfang: kein Erfolg behauptet', /Bitte Spiel verbinden/.test(await target()), await target());

  // 1) Bestätigung
  await turn(20);
  ok('Bestätigte Aufnahme: „erfolgreich“', await targetIs('erfolgreich'), await target());
  const pl = turns()[0].payload;
  ok('Ereignis vollständig: Kennungen, Stand, Würfe', pl.turnId && pl.matchId === turns()[0].matchId && pl.scores.join() === '441,501' && pl.throws.length === 3 && pl.throws.every((t) => t.throwId && t.turnId === pl.turnId && t.score === 20) && new Set(pl.throws.map((t) => t.throwId)).size === 3);

  // 2) Rückgängig bis in die Aufnahme davor und Korrektur
  await turn(1);
  await targetIs('erfolgreich');
  for (let i = 0; i < 4; i++) await act('undo');   // „Weiter“ und Bens drei Darts
  ok('Bens Aufnahme angefangen zurückgenommen – noch keine Rücknahme gesendet', turns().at(-1).type === 'turn_completed');
  await act('undo');                               // Annas „Weiter“ → Bens Aufnahme gibt es nicht mehr
  await wait(500);
  ok('Rücknahme beim Empfänger angekommen', turns().at(-1).type === 'turn_revoked' && await same() === true, `${turns().at(-1).type} ${await same()}`);
  await act('correct', { index: 0, n: 20, m: 3 });
  await wait(500);
  ok('Korrektur einer gewerteten Aufnahme: als „corrected“ mit altem Wert', turns().at(-1).payload.corrected === true && turns().at(-1).payload.previous?.score === 60 && await same() === true, String(await same()));
  await act('next');
  await p.waitForTimeout(100);

  // 3) Verbindung bricht ab, App zählt weiter, danach kommt alles an
  bridge.kill(); rx.ws.terminate();
  await p.waitForFunction(() => !/^verbunden/.test(document.querySelector('#api-status').textContent), null, { timeout: 8000 });
  await turn(5); await turn(3);
  ok('Ohne Verbindung: gezählt und als wartend angezeigt', /nicht verbunden.*2 Aufnahmen warten/.test(await target()), await target());
  // Neustart der App mitten in der Unterbrechung, mit angefangener Aufnahme
  await p.evaluate(() => window.dartcam.master.manualDart({ number: 7, multiplier: 1, score: 7, name: 'S7' }));
  const before = await mine();
  await p.reload(); await p.waitForFunction(() => window.dartcam?.master?.game, null, { timeout: 10000 });
  await p.waitForTimeout(400);
  ok('Neustart: Spielstand und offene Aufnahmen sind noch da', (await mine()).join() === before.join() && /2 Aufnahmen warten/.test(await target()), `${await mine()} | ${await target()}`);
  const n = turns().length;
  bridge = await bridgeUp();
  await online();
  ok('Nach dem Verbinden: beide nachgesendet, in der richtigen Reihenfolge', await targetIs('erfolgreich', 12000) && turns().slice(n).map((m) => m.payload.score).join() === '15,9', turns().slice(n).map((m) => m.payload.score).join());
  await act('undo');
  ok('Stand gleich wie beim Empfänger', await same() === true, String(await same()));

  // 4) Verbindung testen
  await p.click('.tab[data-tab=api]');
  await p.click('[data-a=test]');
  await p.waitForFunction(() => /Antwort nach/.test(document.querySelector('[data-test]').textContent), null, { timeout: 6000 }).catch(() => {});
  ok('„Verbindung testen“ misst Laufzeit und Empfänger', /Antwort nach \d+ ms – 1 empfangendes Programm/.test(await p.textContent('[data-test]')), await p.textContent('[data-test]'));

  // 5) Empfänger schweigt
  await p.evaluate(() => { const d = document.querySelector('[data-target=dartkamm_api] details'); d.open = true; });
  for (const [k, v] of [['timeoutSec', '1'], ['retries', '2']]) { await p.fill(`[data-c=${k}]`, v); await p.dispatchEvent(`[data-c=${k}]`, 'change'); }
  rx.ack = false;
  const k0 = turns().length;
  await turn(2);
  ok('Ohne Bestätigung: „Warte auf Bestätigung“', await targetIs('Warte auf Bestätigung'), await target());
  ok('… nach 2 Wiederholungen mit derselben Kennung „fehlgeschlagen“', await targetIs('fehlgeschlagen', 15000) && turns().length - k0 === 3 && new Set(turns().slice(k0).map((m) => m.eventId)).size === 1, `${turns().length - k0} Nachrichten`);
  await turn(4);
  ok('Karte mit Entscheidung im Spiel, die nächste Aufnahme wartet', /Nicht übertragen: .*: 6.*danach|danach noch 1.*Nicht übertragen/.test(await cards()) && turns().length - k0 === 3, await cards());
  rx.ack = true;
  await p.click('#transfer-cards [data-t=retry]');
  ok('„Erneut senden“: beide kommen an, nichts doppelt', await targetIs('erfolgreich', 12000) && await same() === true, String(await same()));

  // 6) Abweichung
  const mid = await p.evaluate(() => window.dartcam.master.game.config.id);
  rx.ws.send(JSON.stringify({ cmd: 'state', matchId: mid, players: [{ name: 'Anna', score: 1 }, { name: 'Ben', score: 2 }] }));
  await p.waitForSelector('#transfer-cards .tcard.bad', { timeout: 5000 });
  const k1 = turns().length;
  await turn(1); await p.waitForTimeout(500);
  ok('Abweichung: angezeigt, und es wird nichts mehr gesendet', /Abweichung/.test(await cards()) && turns().length === k1, await cards());
  await p.click('#transfer-cards [data-t=resend]'); await p.waitForTimeout(500);
  ok('„DartKamm-Stand erneut senden“: Empfänger hat danach denselben Stand', rx.got.at(-1).type === 'score_resync' && await same() === true && !(await cards()), `${rx.got.at(-1).type} ${await same()}`);

  // 7) Freigabe und Probelauf
  await p.selectOption('[data-c=release]', 'manual');
  const k2 = turns().length;
  await turn(1); await p.waitForTimeout(300);
  ok('Freigabe „jede Aufnahme“: wartet', turns().length === k2 && /Senden/.test(await cards()), await cards());
  await p.click('#transfer-cards [data-t=release]'); await targetIs('erfolgreich');
  ok('… nach „Senden“ angekommen', turns().length === k2 + 1 && await same() === true);
  await p.selectOption('[data-c=release]', 'auto');
  await p.check('[data-c=dryRun]');
  const k3 = rx.got.length;
  await turn(1); await p.waitForTimeout(500);
  ok('Probelauf: gar nichts geht hinaus', rx.got.length === k3 && /Probelauf/.test(await target()) && /Probelauf/.test(await p.textContent('#api-status')), `${rx.got.length - k3} Nachrichten`);
  await p.uncheck('[data-c=dryRun]');

  // 8) Verlauf und Live-Status, ohne Token
  await p.evaluate(() => document.querySelectorAll('[data-history],[data-live]').forEach((d) => { d.open = true; }));
  await p.waitForTimeout(300);
  const log = await p.textContent('[data-log]');
  ok('Verlauf nennt gesendet, bestätigt, Fehler und Abweichung', /bestätigt/.test(log) && /fehlgeschlagen/.test(log) && /Abweichung/.test(log) && !log.includes('test-token'));
  await p.check('[data-errors]');
  ok('Filter „nur Probleme“', await p.$$eval('[data-log] li', (l) => l.length > 0 && l.every((x) => /k-(error|conflict)/.test(x.className))));
  ok('Live-Status zeigt Spiel, Spieler am Wurf und letzte Bestätigung', /verbunden.*Am Wurf.*Rest \d+.*Letzte Bestätigung.*\d\d:\d\d:\d\d/s.test(await p.textContent('[data-live-box]')));
  ok('Token-Feld verdeckt, Token nirgends im Speicher des Verlaufs', await p.getAttribute('#api-token', 'type') === 'password' && !(await p.evaluate(() => localStorage.getItem('dartcam.transferLog') || '')).includes('test-token'));
  // 9) Ziel aus
  await p.uncheck('[data-c="dartkamm_api.on"]');
  ok('Ziel ausgeschaltet: „Keine externe App“', /Keine externe App/.test(await target()), await target());
  await turn(1); await p.waitForTimeout(300);
  ok('Live-Ereignisse für eigene Programme laufen weiter', rx.got.at(-1).type !== undefined && turns().at(-1).payload.score === 3);
  ok('Keine Skriptfehler', !errs.length, errs.join(' | '));
  await b.close(); rx.ws.terminate(); bridge.kill();
  const bad = results.filter((r) => !r).length;
  console.log(`\n${results.length - bad} von ${results.length} bestanden`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error('FEHLER Ablauf:', e.message.split('\n')[0]); process.exit(1); });
