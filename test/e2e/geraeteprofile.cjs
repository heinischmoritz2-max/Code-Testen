// Aufruf: BASE=http://localhost:8080 node test/e2e/geraeteprofile.cjs   (npm run test:alles startet ihn mit)
//
// Ein kurzes Spiel mit echten Berührungen (tap statt Mausklick) auf nachgestellten Geräten: iPad, iPhone, Android, Rechner.
// Nachgestellt heißt: Chromium mit Bildschirmgröße, Pixeldichte, Berührung und Browserkennung des Geräts – kein echtes Safari.
const { chromium, devices } = require('playwright');
const { ok, ende, fehlerVon } = require('./pruefer.cjs')();
const BASE = process.env.BASE || 'http://localhost:8080';
const GERAETE = ['iPad Mini', 'iPad Mini landscape', 'iPad (gen 11)', 'iPad (gen 11) landscape', 'iPad Pro 11', 'iPad Pro 11 landscape', 'iPhone SE (3rd gen)', 'iPhone SE (3rd gen) landscape', 'iPhone 15', 'iPhone 15 landscape', 'iPhone 15 Pro Max', 'Pixel 7', 'Galaxy S24', 'Galaxy Tab S9', 'Galaxy Tab S9 landscape', 'Desktop Edge', 'Desktop Chrome HiDPI'].filter((n) => devices[n]);
const BREIT = { 'Full HD': { viewport: { width: 1920, height: 1080 } }, 'WQHD': { viewport: { width: 2560, height: 1440 } } };

(async () => {
  const b = await chromium.launch(); const errs = [];
  for (const [name, d] of [...GERAETE.map((n) => [n, devices[n]]), ...Object.entries(BREIT)]) {
    const { defaultBrowserType, ...opt } = d; const c = await b.newContext({ ...opt, locale: 'de-DE' }); const p = await c.newPage(); fehlerVon(p, errs);
    const tipp = (s) => (opt.hasTouch ? p.tap(s) : p.click(s)); const schlecht = [];
    await p.addInitScript(() => { if (!localStorage.getItem('dartcam.settings')) localStorage.setItem('dartcam.settings', JSON.stringify({ speech: false, commitDelay: false })); });
    await p.goto(BASE); await p.waitForFunction(() => window.dartcam?.master);
    await tipp('[data-play="manual"]'); await p.waitForSelector('#dlg-newgame[open]');
    await p.selectOption('#form-newgame select[name="startScore"]', '301'); await p.selectOption('#form-newgame select[name="starter"]', 'order'); await tipp('#ng-start'); await p.waitForTimeout(250);
    const seite = () => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (await seite() > 1) schlecht.push('Seite seitlich verschiebbar');
    for (const k of ['T', '20', 'T', '20', 'T', '20']) await tipp(`#dart-pad [data-key="${k}"]`);
    const s = await p.evaluate(() => window.dartcam.master.game.state.players[0].score); if (s !== 121) schlecht.push(`Rest ${s} statt 121`);
    // Tasten: groß genug (Apple: 44 Punkte) und ohne Rollen erreichbar?
    const lage = await p.evaluate(() => { const r = [...document.querySelectorAll('#dart-pad [data-key]')].map((e) => e.getBoundingClientRect()); const w = document.querySelector('#btn-next').getBoundingClientRect(); return { klein: Math.round(Math.min(...r.map((x) => Math.min(x.width, x.height)))), weiter: Math.round(w.bottom - innerHeight + scrollY) }; });
    if (lage.klein < 44) schlecht.push(`kleinste Taste ${lage.klein} px`);
    await tipp('#btn-next'); const n = await p.evaluate(() => window.dartcam.master.game.state.current); if ((await p.evaluate(() => window.dartcam.master.game.state.players.length)) > 1 && n !== 1) schlecht.push('Spielerwechsel fehlt');
    ok(`${name} (${opt.viewport.width}×${opt.viewport.height}): 180 mit ${opt.hasTouch ? 'Fingertipps' : 'der Maus'}, Tasten ≥ 44 px`, !schlecht.length, schlecht.join(', ') || `kleinste Taste ${lage.klein} px, „Weiter“ ${lage.weiter > 0 ? `${lage.weiter} px unter dem Rand` : 'ohne Rollen sichtbar'}`);
    if (process.env.BILDER) await p.screenshot({ path: `${process.env.BILDER}/${name.replace(/\W+/g, '-')}.png` });
    await c.close();
  }
  await b.close(); ende(errs);
})().catch((e) => { console.error('FEHLER Abbruch:', e.message.split('\n').slice(0, 3).join(' ')); process.exit(1); });
