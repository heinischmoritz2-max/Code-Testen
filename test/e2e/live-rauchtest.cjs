// Kurzer Rauchtest der veröffentlichten Seite in einem echten Browser – nach jeder Veröffentlichung.
//
//   node test/e2e/live-rauchtest.cjs --schluessel-datei <pfad>        Zugang wie „Prüfung (Skript)“, legt kein Gerät an
//   node test/e2e/live-rauchtest.cjs --link "<Freigabe-Link>"         prüft zusätzlich das Einlösen (verbraucht den Link!)
//   … --seite https://andere-adresse   --bilder <ordner>
//
// Prüft: ohne Freigabe zu · App startet · keine Fehler, keine fehlenden Dateien · 501 spielen, Rückgängig, Neuladen ·
// Offline-Start über den Service Worker · Einmal-Link gilt nur einmal.
// Spielt nur in einem leeren Browser-Profil; auf der Seite selbst wird nichts gespeichert (außer dem Gerät beim --link).
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const args = process.argv.slice(2);
const opt = (n, f) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : f; };
const BASE = opt('seite', 'https://dartkamm-app.netlify.app').replace(/\/+$/, '');
const LINK = opt('link'); const BILDER = opt('bilder');
let bad = 0;
const ok = (n, c, i = '') => { if (!c) bad++; console.log(`${c ? 'OK    ' : 'FEHLER'} ${n}${i ? ' – ' + i : ''}`); };
const shot = (p, n) => (BILDER ? p.screenshot({ path: path.join(BILDER, n) }) : null);

(async () => {
  const keyFile = opt('schluessel-datei');
  const secret = (keyFile ? fs.readFileSync(keyFile, 'utf8') : process.env.DARTKAMM_ZUGANG_SECRET || '').trim();
  if (!LINK && secret.length < 32) { console.error('Bitte --schluessel-datei <pfad> oder --link "<Freigabe-Link>" angeben.'); process.exit(2); }
  const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const device = { viewport: { width: 820, height: 1180 }, isMobile: true, hasTouch: true };

  // Ohne Freigabe
  const fremd = await browser.newContext(device);
  const f = await fremd.newPage();
  const r0 = await f.goto(BASE + '/');
  ok('Ohne Freigabe: „Seite nicht gefunden“, kein App-Name', r0.status() === 404 && !/dartkamm/i.test(await f.content()), String(r0.status()));

  // Mit Freigabe
  const ctx = await browser.newContext(device);
  const p = await ctx.newPage();
  const errors = [], failed = []; let offline = false; // ohne Internet fehlen Anfragen zu Recht
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !offline) errors.push(`${m.text()} ${m.location().url}`); });
  p.on('response', (r) => { if (r.status() >= 400 && !offline) failed.push(`${r.status()} ${r.url()}`); });
  p.on('requestfailed', (r) => { if (!offline) failed.push(`${r.failure()?.errorText} ${r.url()}`); });
  let t0 = Date.now();
  if (LINK) {
    await p.goto(LINK);
    ok('Freigabe-Link eingelöst, Adresse danach ohne Link', !p.url().includes('freigabe') && await p.isVisible('[data-play="manual"]'), p.url());
    await f.goto(LINK);
    ok('Derselbe Link auf einem zweiten Gerät: abgelehnt', /schon benutzt/.test(await f.textContent('h1')));
  } else {
    const { sign, randomId, COOKIE } = await import(path.join(__dirname, '../../netlify/zugang/core.js'));
    const now = Date.now();
    await ctx.addCookies([{ name: COOKIE, value: await sign({ t: 'acc', id: `pruefung-${randomId(6)}`, inv: 'skript', role: 'device', name: 'Prüfung (Skript)', iat: now, exp: now + 10 * 60e3 }, secret), url: BASE, httpOnly: true, secure: true, sameSite: 'Lax' }]);
    t0 = Date.now();
    await p.goto(BASE + '/');
  }
  await p.waitForFunction(() => window.dartcam?.master);
  ok('App startet', await p.isVisible('[data-play="camera"]') && await p.isVisible('[data-play="manual"]'), `${Date.now() - t0} ms bis zur bedienbaren App`);
  await shot(p, 'live-start.png');

  // Spielen
  await p.evaluate(() => { localStorage.setItem('dartcam.settings', JSON.stringify({ speech: false, commitDelay: true, commitSeconds: 30 })); });
  await p.reload(); await p.waitForFunction(() => window.dartcam?.master);
  await p.click('[data-play="manual"]'); await p.waitForSelector('#dlg-newgame[open]');
  await p.selectOption('#form-newgame select[name="startScore"]', '501');
  await p.selectOption('#form-newgame select[name="starter"]', 'order');
  await p.click('#ng-start'); await p.waitForTimeout(400);
  const st = () => p.evaluate(() => { const s = window.dartcam.master.summary(); return { p: s.players.map((x) => x.score), cur: s.current, darts: s.turn.darts.map((d) => d.name) }; });
  for (let i = 0; i < 3; i++) for (const k of ['T', '20']) await p.click(`#dart-pad [data-key="${k}"]`);
  const s1 = await st();
  ok('501: 3 × T20 → 321', s1.p[0] === 321, JSON.stringify(s1));
  await p.click('#btn-undo'); const s2 = await st();
  ok('Rückgängig: 381', s2.p[0] === 381, JSON.stringify(s2));
  await shot(p, 'live-spiel.png');
  await p.reload(); await p.waitForFunction(() => window.dartcam?.master);
  const s3 = await st();
  ok('Spiel übersteht Neuladen', s3.p[0] === 381, JSON.stringify(s3));

  // Offline
  await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForTimeout(1500);
  const cached = await p.evaluate(async () => { const n = await caches.keys(); return { n, z: (await (await caches.open(n[0])).keys()).length }; });
  ok('Offline-Kopie gespeichert', cached.n.length === 1 && cached.z > 50, JSON.stringify(cached));
  offline = true; await ctx.setOffline(true);
  await p.reload(); await p.waitForFunction(() => window.dartcam?.master, null, { timeout: 15000 }).catch(() => {});
  ok('App startet ohne Internet', await p.evaluate(() => !!window.dartcam?.master));
  await ctx.setOffline(false);

  ok('Keine Fehler in der Browser-Konsole', !errors.length, errors.slice(0, 5).join(' | '));
  ok('Keine fehlenden Dateien', !failed.length, failed.slice(0, 5).join(' | '));
  await browser.close();
  console.log(bad ? `\n${bad} FEHLER` : '\nAlles in Ordnung');
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error('FEHLER Abbruch:', e.message.split('\n')[0]); process.exit(1); });
