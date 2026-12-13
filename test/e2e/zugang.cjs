// Aufruf: node test/e2e/zugang.cjs
// Braucht: Zugangs-Testserver unter http://localhost:8090 (node test/e2e/zugang-server.mjs) und
// PeerJS-Server unter 127.0.0.1:9000 (für den Kopplungscode und den Zuschauer-Link, siehe test/e2e/README.md).
//
// Prüft den Zugangsschutz im echten Browser (Chromium), mit getrennten Browser-Profilen als „Geräte“:
//   fremdes Gerät sieht nur „Seite nicht gefunden“ (404, kein Name – Seite UND Dateien) · Hauptschlüssel-Link → App ·
//   Verwalter erstellt Geräte-Link in der App · zweites Gerät löst ihn ein · drittes Gerät mit demselben Link abgelehnt ·
//   Link über das versteckte Feld (5× auf „Seite nicht gefunden“ tippen) einfügen ·
//   Sperren in der Geräteliste → Gerät ausgesperrt · Zuschauer-Link nur für die Zuschaueransicht · Kopplungs-QR mit Freigabe.
// Der Netlify-Rand ist hier nachgebaut (gleiche Logik, Speicher im Arbeitsspeicher). Das beweist NICHT, wie sich
// Safari/iPadOS (z. B. die Home-Bildschirm-App mit eigenem Cookie-Speicher) verhält.
const { chromium } = require('playwright');

const BASE = 'http://localhost:8090';
const results = [];
const ok = (n, c, i = '') => { results.push(`${c ? 'OK    ' : 'FEHLER'} ${n}${i ? ' – ' + i : ''}`); };
const SETTINGS = { speech: false, commitDelay: false, peerHost: '127.0.0.1', peerPort: '9000', peerPath: '/' };
const preset = (s) => { if (!localStorage.getItem('dartcam.settings')) localStorage.setItem('dartcam.settings', JSON.stringify(s)); };

(async () => {
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const errors = [];
  const device = async (name) => {
    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    await p.addInitScript(preset, SETTINGS);
    p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
    p.on('dialog', (d) => d.accept());
    return { ctx, p };
  };
  const text = (p) => p.evaluate(() => document.body.innerText);
  // Spielansicht öffnen (dort sind die Einstellungen); nur Anker ändern lädt die Seite nicht neu
  const openMaster = async (p) => { await p.goto(`${BASE}/#master`); await p.reload(); await p.waitForFunction(() => window.dartcam?.master?.inited, null, { timeout: 10000 }); };

  await fetch(`${BASE}/__test/reset`);
  // 1) Fremdes Gerät
  const fremd = await device('fremd');
  let r = await fremd.p.goto(`${BASE}/`);
  const fremdText = await text(fremd.p);
  ok('Fremdes Gerät: nur „Seite nicht gefunden“ (404)', r.status() === 404 && /Seite nicht gefunden/.test(fremdText) && await fremd.p.title() === 'Seite nicht gefunden');
  ok('… ohne App-Namen, Schloss oder sichtbares Eingabefeld', !/DartKamm|Freigabe|🔒/.test(await fremd.p.content()) && !(await fremd.p.locator('#k').isVisible()));
  r = await fremd.p.request.get(`${BASE}/js/app.js`);
  ok('Fremdes Gerät: auch Programmdateien „nicht gefunden“', r.status() === 404);
  r = await fremd.p.request.get(`${BASE}/_zugang/ich`);
  ok('Fremdes Gerät: Verwaltung „nicht gefunden“', r.status() === 404);
  const huelle = [];
  for (const p of ['/manifest.webmanifest', '/icons/icon-180.png', '/favicon.ico', '/bridge/userscript.user.js']) {
    r = await fremd.p.request.get(`${BASE}${p}`);
    huelle.push(`${p}:${r.status()}${r.headers()['x-dartkamm-zugang'] ? '+sperre' : ''}`);
  }
  ok('Auch Manifest, App-Symbol und Userscript „nicht gefunden“ (ohne Sperr-Kopfzeile)', huelle.every((x) => /:404$/.test(x)), huelle.join(' '));
  r = await fremd.p.request.get(`${BASE}/robots.txt`);
  ok('Nur robots.txt bleibt offen (verbietet Suchmaschinen alles)', r.status() === 200 && /Disallow: \//.test(await r.text()));

  // 2) Verwalter mit Hauptschlüssel (Speicher vorher leeren → jeder Lauf beginnt gleich)
  await fetch(`${BASE}/__test/reset`);
  const adminLink = await (await fetch(`${BASE}/__test/admin`)).text();
  const admin = await device('admin');
  r = await admin.p.goto(BASE + adminLink);
  await admin.p.waitForTimeout(1500);
  ok('Hauptschlüssel-Link öffnet die App', r.status() === 200 && !/freigabe=/.test(admin.p.url()) && await admin.p.locator('#btn-settings').count() === 1, admin.p.url());
  const cookies = await admin.ctx.cookies();
  const ck = cookies.find((c) => c.name === '__Host-dk_zugang');
  ok('Zugangs-Cookie: HttpOnly, Secure, ~400 Tage', ck && ck.httpOnly && ck.secure && (ck.expires - Date.now() / 1000) > 395 * 86400);
  r = await admin.p.reload();
  ok('Neu laden bleibt freigegeben', r.status() === 200);
  const mf = await admin.p.evaluate(async () => {
    const link = document.querySelector('link[rel=manifest]');
    const m = await fetch(link.href, { credentials: 'include' });
    const i = await fetch('/icons/icon-180.png');
    return { cors: link.getAttribute('crossorigin'), m: m.status, name: m.ok ? (await m.json()).short_name : '', i: i.status };
  });
  ok('Freigegebenes Gerät bekommt Manifest und App-Symbol (Home-Bildschirm)', mf.cors === 'use-credentials' && mf.m === 200 && mf.name === 'DartKamm' && mf.i === 200, JSON.stringify(mf));

  // Dialog „Zugang & Freigaben“ (Einstellungen in der Spielansicht)
  await openMaster(admin.p);
  await admin.p.evaluate(() => document.querySelector('#btn-settings').click());
  await admin.p.click('#btn-zugang');
  await admin.p.waitForSelector('#zg-make');
  ok('Dialog zeigt Rolle Verwalter', /Verwalter/.test(await admin.p.locator('#zg-body').innerText()));
  await admin.p.fill('#zg-name', 'Testhandy');
  await admin.p.click('#zg-make');
  await admin.p.waitForSelector('#zg-result:not([hidden])');
  const devLink = await admin.p.inputValue('#zg-url');
  ok('Geräte-Link erstellt (mit QR und Hinweis „einmal“)', devLink.startsWith(`${BASE}/?freigabe=`) && await admin.p.locator('#zg-qr svg').count() === 1 && /genau ein Gerät/.test(await admin.p.locator('#zg-info').innerText()));

  // 3) Zweites Gerät löst ein
  const handy = await device('handy');
  r = await handy.p.goto(devLink);
  ok('Zweites Gerät: Link öffnet die App', r.status() === 200 && await handy.p.locator('#btn-settings').count() === 1);
  r = await handy.p.goto(devLink);
  ok('Zweites Gerät: denselben Link nochmal öffnen geht', r.status() === 200);
  await openMaster(handy.p);
  await handy.p.evaluate(() => document.querySelector('#btn-settings').click());
  await handy.p.click('#btn-zugang');
  await handy.p.waitForSelector('#zg-logout');
  const hb = await handy.p.locator('#zg-body').innerText();
  ok('Normales Gerät: keine Verwaltung', /Testhandy/.test(hb) && /nur der Verwalter/.test(hb) && await handy.p.locator('#zg-make').count() === 0);
  r = await handy.p.request.post(`${BASE}/_zugang/link`, { data: { role: 'admin' }, headers: { origin: BASE } });
  ok('Normales Gerät darf keine Links erstellen (Server)', r.status() === 403);

  // 4) Drittes Gerät mit demselben Link
  const dritt = await device('dritt');
  r = await dritt.p.goto(devLink);
  ok('Weitergegebener Link auf drittem Gerät abgelehnt', r.status() === 403 && /schon benutzt/.test(await text(dritt.p)));

  // 5) Link über das versteckte Feld (z. B. Home-Bildschirm-App ohne Adresszeile)
  const ap = admin.p;
  await ap.selectOption('#zg-role', 'device');
  await ap.fill('#zg-name', 'Tablet');
  await ap.click('#zg-make');
  await ap.waitForFunction((old) => document.querySelector('#zg-url').value !== old, devLink);
  const link2 = await ap.inputValue('#zg-url');
  await dritt.p.goto(`${BASE}/`);
  for (let i = 0; i < 4; i++) await dritt.p.click('#h');
  const nachVier = await dritt.p.locator('#k').isVisible();
  await dritt.p.click('#h');
  ok('Feld erscheint erst nach 5 Tipps auf die Überschrift', !nachVier && await dritt.p.locator('#k').isVisible());
  await dritt.p.fill('#k', `Hier dein Link: ${link2}`);
  await Promise.all([dritt.p.waitForNavigation(), dritt.p.click('#f button')]);
  await dritt.p.waitForTimeout(800);
  ok('Link ins versteckte Feld einfügen → freigegeben', await dritt.p.locator('#btn-settings').count() === 1);

  // 6) Geräteliste und Sperren
  await ap.evaluate(() => document.querySelector('#zg-close').click());
  await ap.click('#btn-zugang');
  await ap.waitForSelector('.zg-dev');
  const listText = await ap.locator('#zg-list').innerText();
  ok('Geräteliste zeigt alle drei Geräte', /Testhandy/.test(listText) && /Tablet/.test(listText) && /dieses Gerät/.test(listText), listText.replace(/\s+/g, ' '));
  const ownBtn = await ap.locator('.zg-dev', { hasText: 'dieses Gerät' }).locator('[data-sperren]').count();
  ok('Eigenes Gerät hat keinen Sperren-Knopf', ownBtn === 0);
  await ap.locator('.zg-dev', { hasText: 'Testhandy' }).locator('[data-sperren]').click();
  await ap.waitForSelector('.zg-dev.revoked');
  ok('Gesperrtes Gerät in der Liste markiert', /gesperrt am/.test(await ap.locator('.zg-dev.revoked').innerText()));
  r = await handy.p.goto(`${BASE}/`);
  ok('Gesperrtes Gerät kommt nicht mehr rein', r.status() === 404 && /Seite nicht gefunden/.test(await text(handy.p)));
  const handyCk = (await handy.ctx.cookies()).find((c) => c.name === '__Host-dk_zugang');
  r = await handy.p.goto(`${BASE}/`);
  ok('… auch beim nächsten Aufruf nicht (Cookie gelöscht)', r.status() === 404 && !handyCk);
  r = await dritt.p.goto(`${BASE}/`);
  ok('Andere Geräte bleiben freigegeben', r.status() === 200);

  // 7) Zuschauer-Link aus dem Online-Bereich (mit eingebauter Freigabe)
  await ap.evaluate(() => document.querySelector('#zg-close').click());
  await ap.evaluate(() => document.querySelector('#btn-watch').click());
  await ap.waitForFunction(() => !document.querySelector('#watch-share').hidden, null, { timeout: 15000 }).catch(() => {});
  const watchUrl = await ap.inputValue('#watch-url');
  ok('Zuschauer-Link enthält Freigabe', /\?freigabe=/.test(watchUrl) && /Zuschauer-Freigabe/.test(await ap.locator('#watch-zugang').innerText()), watchUrl.slice(0, 60));
  const zus1 = await device('zuschauer1');
  const zus2 = await device('zuschauer2');
  r = await zus1.p.goto(watchUrl);
  await zus1.p.waitForTimeout(1500);
  const zurl = new URL(zus1.p.url());
  ok('Zuschauer 1 landet in der Zuschaueransicht', r.status() === 200 && zurl.searchParams.has('watch') && zurl.hash === '#watch' && await zus1.p.locator('#view-watch.active').count() === 1, zus1.p.url());
  r = await zus2.p.goto(watchUrl);
  ok('Zuschauer 2 mit demselben Link auch', r.status() === 200);
  r = await zus1.p.goto(`${BASE}/`);
  ok('Zuschauer kommt nicht in die eigentliche App', r.status() === 403 && /Nur Zuschauer/.test(await text(zus1.p)));

  // 8) Kopplungs-QR mit Freigabe fürs iPhone
  await ap.waitForFunction(() => /^[A-Z0-9]{4,8}$/.test(document.querySelector('#pair-code').textContent.trim()), null, { timeout: 15000 }).catch(() => {});
  const pairVisible = await ap.evaluate(() => !document.querySelector('#pair-freigabe').hidden);
  ok('Verwalter sieht „Freigabe-QR zeigen“ bei der Kopplung', pairVisible);
  const code = (await ap.locator('#pair-code').innerText()).trim();
  const before = await ap.evaluate(() => document.querySelector('#pair-qr').innerHTML);
  await ap.evaluate(() => document.querySelector('#btn-pair-freigabe').click());
  await ap.waitForFunction(() => !document.querySelector('#pair-freigabe-info').hidden, null, { timeout: 5000 }).catch(() => {});
  const after = await ap.evaluate(() => document.querySelector('#pair-qr').innerHTML);
  ok('Kopplungs-QR enthält jetzt die Freigabe', after && after !== before);
  const pairLink = await ap.evaluate(async (c) => (await (await fetch('/_zugang/link', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ role: 'device', name: 'iPhone-Kamera', next: `/?join=${c}#camera` }) })).json()).url, code);
  const iphone = await device('iphone');
  r = await iphone.p.goto(pairLink);
  const coupled = await ap.waitForFunction(() => [...window.dartcam.master.cams.values()].some((c) => !c.local), null, { timeout: 20000 }).then(() => true, () => false);
  ok('iPhone: Freigabe + Kopplung in einem Schritt (Kameraansicht, am Verwalter-Gerät verbunden)', r.status() === 200 && /#camera$/.test(iphone.p.url()) && coupled, iphone.p.url());
  const normalDev = await device('normal-ohne-schutz');
  await normalDev.ctx.close();

  // 9) Abmelden
  await openMaster(dritt.p);
  await dritt.p.evaluate(() => document.querySelector('#btn-settings').click());
  await dritt.p.click('#btn-zugang');
  await dritt.p.waitForSelector('#zg-logout');
  await Promise.all([dritt.p.waitForNavigation(), dritt.p.click('#zg-logout')]);
  ok('Abmelden sperrt das Gerät', /Seite nicht gefunden/.test(await text(dritt.p)));

  ok('Keine Programmfehler auf den Seiten', !errors.length, errors.join(' | '));
  await browser.close();
  console.log(results.join('\n'));
  const bad = results.filter((x) => x.startsWith('FEHLER')).length;
  console.log(bad ? `\n${bad} FEHLER` : `\nalles OK (${results.length} Prüfungen)`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
