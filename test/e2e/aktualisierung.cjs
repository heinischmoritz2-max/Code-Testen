// Aufruf: node test/e2e/aktualisierung.cjs [alter-stand]      (Stand aus Git, Standard: 2c3f27a = erste Veröffentlichung im neuen Konto)
//
// Ein Gerät hat die alte Version offen, mitten im Spiel. Dann wird die neue veröffentlicht, später wieder die alte (Rückfall).
// Spielstand, Spieler, Verlauf und Einstellungen müssen jedes Mal erhalten bleiben, und es muss wirklich die andere Version laufen.
// Braucht die Git-Geschichte; startet zwei eigene Server-Ordner hinter derselben Adresse.
const { chromium } = require('playwright');
const { execFileSync } = require('node:child_process');
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { ok, ende, fehlerVon } = require('./pruefer.cjs')();
const root = path.join(__dirname, '../..'); const ALT = process.argv[2] || '2c3f27a';

(async () => {
  const alt = mkdtempSync(path.join(tmpdir(), 'dartkamm-alt-'));
  writeFileSync(path.join(alt, 'a.tar'), execFileSync('git', ['archive', ALT, 'index.html', 'styles.css', 'manifest.webmanifest', 'sw.js', 'robots.txt', 'js', 'vendor', 'icons', 'docs'], { cwd: root, maxBuffer: 1e8 }));
  execFileSync('tar', ['xf', 'a.tar'], { cwd: alt });
  const { appServer } = await import('../../scripts/server.mjs');
  let jetzt = alt; const server = { [alt]: appServer(alt), [root]: appServer(root) };
  const http = require('node:http').createServer((q, r) => server[jetzt].emit('request', q, r)); await new Promise((r) => { http.listen(0, r); });
  const BASE = `http://localhost:${http.address().port}`; const name = (d) => /const CACHE = '([^']+)'/.exec(readFileSync(path.join(d, 'sw.js'), 'utf8'))[1];
  const summe = (d) => createHash('sha256').update(readFileSync(path.join(d, 'js/app.js'))).digest('hex');
  ok('Zwei verschiedene Versionen', name(alt) !== name(root) && summe(alt) !== summe(root), `${name(alt)} → ${name(root)}`);

  const b = await chromium.launch(); const c = await b.newContext({ viewport: { width: 820, height: 1180 } }); const p = await c.newPage(); const errs = fehlerVon(p);
  const auf = async () => { await p.goto(`${BASE}/?n=${Math.random()}#master`); await p.waitForFunction(() => window.dartcam?.master?.inited); };
  const stand = () => p.evaluate(() => { const m = window.dartcam.master; const s = m.game.state; return JSON.stringify({ namen: s.players.map((x) => x.name), rest: s.players.map((x) => x.score), dran: s.current, darts: s.turn.darts.map((d) => d.name), spieler: m.playerStore.list().map((x) => [x.name, x.stats.matches, x.stats.darts]), verlauf: m.playerStore.history.length, ton: JSON.parse(localStorage.getItem('dartcam.settings')).speech }); });
  const welche = () => p.evaluate(async () => { const t = await (await fetch('js/app.js')).arrayBuffer(); const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', t))].map((x) => x.toString(16).padStart(2, '0')).join(''); return { app: h, speicher: await caches.keys() }; });
  const dienst = () => p.evaluate(async () => { const r = await navigator.serviceWorker.register('sw.js'); await r.update(); await navigator.serviceWorker.ready; }); // die App macht das nur unter https selbst

  // Alte Version: Spieler, ein fertiges Spiel im Verlauf, ein laufendes Spiel mitten in der Aufnahme
  await p.goto(BASE); await p.evaluate(() => { localStorage.setItem('dartcam.settings', JSON.stringify({ speech: false, commitDelay: false })); localStorage.setItem('dartcam.playMode', '"manual"'); });
  await auf(); await dienst();
  await p.evaluate(() => { const m = window.dartcam.master; const a = m.playerStore.create('Anna'); const T = (n, k) => m.addDart({ number: n, multiplier: k, score: n * k, name: `${k === 3 ? 'T' : 'D'}${n}` }, { source: 'manual' });
    m.startMatch({ mode: 'x01', startScore: 101, legsToWin: 1 }, [{ name: 'Anna', profileId: a.id }], 'order'); T(20, 3); T(3, 3); T(16, 2); });
  await p.evaluate(() => { const m = window.dartcam.master; const a = m.playerStore.list()[0]; m.startMatch({ mode: 'x01', startScore: 501, legsToWin: 2 }, [{ name: 'Anna', profileId: a.id }, { name: 'Ben' }], 'order'); });
  for (const k of ['T', '20', 'T', '20', 'T', '20']) await p.click(`#dart-pad [data-key="${k}"]`); await p.click('#btn-next'); await p.click('#dart-pad [data-key="19"]'); await p.waitForTimeout(300);
  const vorher = await stand(); ok('Ausgangslage in der alten Version', JSON.parse(vorher).rest.join() === '321,482' && JSON.parse(vorher).verlauf === 1, vorher);

  for (const [was, d, zurück] of [['Neue Version veröffentlicht', root, false], ['Rückfall auf die alte Version', alt, true], ['Noch einmal die neue Version', root, false]]) {
    jetzt = d; await auf(); await dienst(); for (let i = 0; i < 50 && (await p.evaluate(() => caches.keys())).join() !== name(d); i++) await p.waitForTimeout(200); // die alte Kopie verschwindet nach 1–2 s await auf();
    const w = await welche(); ok(`${was}: genau diese Version läuft`, w.app === summe(d) && w.speicher.join() === name(d), w.speicher.join());
    const s = await stand(); ok(`${was}: Spielstand, Spieler, Verlauf und Einstellungen unverändert`, s === vorher, s === vorher ? '' : s);
    if (!zurück) { await p.click('#dart-pad [data-key="1"]'); await p.waitForTimeout(150); ok(`${was}: weiterspielen und Rückgängig gehen`, JSON.parse(await stand()).rest[1] === 481); await p.click('#btn-undo'); await p.waitForTimeout(200); }
  }
  await c.setOffline(true); await p.goto(BASE); ok('Danach auch ohne Internet: neue Version startet', await p.waitForFunction(() => window.dartcam?.master, null, { timeout: 8000 }).then(() => true, () => false)); await c.setOffline(false);
  await b.close(); http.close(); rmSync(alt, { recursive: true, force: true }); ende(errs);
})().catch((e) => { console.error('FEHLER Abbruch:', e.message.split('\n').slice(0, 3).join(' ')); process.exit(1); });
