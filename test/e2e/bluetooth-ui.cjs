// Aufruf: node test/e2e/bluetooth-ui.cjs /tmp/dartcam-e2e   (braucht board.y4m aus gen-video-normal.cjs; liefert die App selbst aus, kein Server nötig)
// Browser-Test der Bluetooth-Verwaltung: (A) ohne Web Bluetooth wie Safari, (B) mit nachgebautem Web Bluetooth + GoPro
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const ROOT = path.resolve(__dirname, '../..');
const results = []; const ok = (n, c, i = '') => results.push(`${c ? 'OK    ' : 'FEHLER'} ${n}${i ? ' – ' + i : ''}`);
const serve = (ctx) => ctx.route('http://localhost:8080/**', (r) => { let u = new URL(r.request().url()).pathname; if (u === '/') u = '/index.html'; const f = path.join(ROOT, u); if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: '' }); r.fulfill({ body: fs.readFileSync(f), contentType: { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' }[path.extname(f)] || 'application/octet-stream' }); });
const text = (p, sel) => p.evaluate((s) => document.querySelector(s)?.textContent.replace(/\s+/g, ' ').trim() || '', sel);
(async () => {
  const dir = process.argv[2];
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${dir}/board.y4m`] });

  // ---------------- A: Safari-artig (kein navigator.bluetooth), Fußpedal, Erkennung läuft
  {
    const ctx = await b.newContext({ viewport: { width: 1180, height: 900 } }); await serve(ctx);
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('dialog', (d) => d.accept());
    await p.addInitScript(() => {
      delete Navigator.prototype.bluetooth; Object.defineProperty(navigator, 'bluetooth', { value: undefined });
      localStorage.setItem('dartcam.calib.local', JSON.stringify([{ x: 0.5, y: 0.168 }, { x: 0.81125, y: 0.5 }, { x: 0.5, y: 0.832 }, { x: 0.18875, y: 0.5 }]));
      localStorage.setItem('dartcam.settings', JSON.stringify({ speech: false, commitDelay: false }));
    });
    await p.goto('http://localhost:8080/#master'); await p.waitForTimeout(900);
    ok('Tab heißt „Kameraverwaltung“', (await text(p, '.tab[data-tab="cams"]')) === 'Kameraverwaltung');
    const avail = await text(p, '#bt-avail');
    ok('Ohne Web Bluetooth: „Nicht unterstützt“ + Hinweis auf Tasten/Fußpedale', /Nicht unterstützt/.test(avail) && /Fußpedale funktionieren trotzdem/.test(avail), avail.slice(0, 80));
    ok('Suchknöpfe gesperrt', await p.evaluate(() => document.querySelector('#bt-search-gopro').disabled && document.querySelector('#bt-search-other').disabled));
    // Kamera starten → Erkennung muss wie immer laufen
    await p.click('#btn-local-cam');
    await p.click('#bt-add-pedal'); await p.waitForTimeout(100);
    ok('Fußpedal angelegt, „Nicht verbunden“ bis zum ersten Druck', /Nicht verbunden/.test(await text(p, '.bt-dev')));
    await p.click('.bt-dev button[data-act="learn"][data-action="undo"]');
    await p.waitForTimeout(50);
    ok('Lernmodus sichtbar', /Taste am Pedal drücken/.test(await text(p, '.bt-dev')));
    await p.keyboard.press('PageUp');
    await p.waitForTimeout(100);
    ok('Taste zugeordnet', /Bild auf/.test(await text(p, '.bt-keys')));
    // Eine zweite Aktion antippen, während die erste noch auf ihre Taste wartet: Es zählt die zweite, ihre Anzeige bleibt
    await p.click('.bt-dev button[data-act="learn"][data-action="undo"]'); await p.waitForTimeout(50);
    await p.click('.bt-dev button[data-act="learn"][data-action="commit"]'); await p.waitForTimeout(100);
    ok('Lernmodus gewechselt: Anzeige bleibt sichtbar', /Taste am Pedal drücken/.test(await text(p, '.bt-dev')));
    await p.keyboard.press('Escape'); await p.waitForTimeout(80);
    ok('Esc beendet das Lernen, die alte Zuordnung bleibt', !/Taste am Pedal drücken/.test(await text(p, '.bt-dev')) && /Bild auf/.test(await text(p, '.bt-keys')));
    // Erkennung: warten bis der erste Dart (T20, Rückfrage) erkannt ist
    let darts = 0;
    for (let i = 0; i < 40 && !darts; i++) { await p.waitForTimeout(250); darts = await p.evaluate(() => window.dartcam.master.game.state.turn.darts.length); }
    ok('Dart-Erkennung läuft mit Bluetooth-Abschnitt (ohne Bluetooth im Browser)', darts >= 1, `${darts} Dart(s)`);
    await p.keyboard.press('PageUp'); await p.waitForTimeout(150);
    const after = await p.evaluate(() => window.dartcam.master.game.state.turn.darts.length);
    ok('Pedal „Rückgängig“ nimmt genau einen Dart zurück', after === darts - 1, `${darts} → ${after}`);
    ok('Pedal danach „Verbunden“ (Tastendruck gesehen)', /Verbunden/.test(await text(p, '.bt-dev .bt-chip')));
    await p.focus('.bt-dev input[data-field="name"]'); await p.keyboard.type('Pedal'); await p.keyboard.press('PageUp');
    const after2 = await p.evaluate(() => window.dartcam.master.game.state.turn.darts.length);
    ok('Im Eingabefeld löst das Pedal nichts aus', after2 === after);
    await p.click('.bt-dev button[data-act="rename"]'); await p.waitForTimeout(80);
    ok('Umbenennen gespeichert', (await text(p, '.bt-dev .bt-head b')) === 'Pedal');
    await p.reload(); await p.waitForTimeout(900);
    ok('Nach Neuladen: Pedal mit Name und Taste noch da', (await text(p, '.bt-dev .bt-head b')) === 'Pedal' && /Bild auf/.test(await text(p, '.bt-keys')));
    ok('Keine Fehler (A)', errs.length === 0, errs.join(' | '));
    await p.screenshot({ path: `${dir}/bt-a.png`, fullPage: true });
    await ctx.close();
  }

  // ---------------- B: nachgebautes Web Bluetooth mit GoPro
  {
    const ctx = await b.newContext({ viewport: { width: 1180, height: 900 } }); await serve(ctx);
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('dialog', (d) => d.accept());
    await p.addInitScript(() => {
      localStorage.setItem('dartcam.settings', JSON.stringify({ speech: false }));
      let fake = null;
      const bt = {
        async getAvailability() { return true; },
        async getDevices() { return fake ? [fake.device] : []; },
        async requestDevice(opts) {
          window.__btOpts = opts;
          const { FakeGoPro, fakeNavigatorBluetooth } = await import('/test/bt-fakes.js');
          if (!fake) { const cam = new FakeGoPro({ battery: 85 }); fake = { cam, ...fakeNavigatorBluetooth(cam, { name: 'GoPro 4711', id: 'gp-4711' }) }; window.__fake = fake; }
          return fake.device;
        },
      };
      Object.defineProperty(navigator, 'bluetooth', { value: bt, configurable: true });
    });
    await p.goto('http://localhost:8080/#master'); await p.waitForTimeout(900);
    ok('Mit Web Bluetooth: verfügbar', /Bluetooth verfügbar \(Web Bluetooth\)/.test(await text(p, '#bt-avail')));
    await p.click('#bt-search-gopro');
    await p.waitForFunction(() => /Verbunden/.test(document.querySelector('.bt-dev .bt-chip')?.textContent || ''), null, { timeout: 5000 });
    const card = await text(p, '.bt-dev');
    ok('GoPro verbunden mit deutschem Status', /GoPro 4711/.test(card) && /Verbunden/.test(card));
    ok('Modell, Firmware, Akku angezeigt', /HERO12 Black/.test(card) && /Firmware H23/.test(card) && /Akku: 85 %/.test(card), card.slice(0, 160));
    ok('„Kamerasteuerung verfügbar“ und „Videoverbindung separat erforderlich“', /Kamerasteuerung verfügbar/.test(card) && /Videoverbindung separat erforderlich/.test(card));
    ok('Auswahl nur mit GoPro-Filter', await p.evaluate(() => JSON.stringify(window.__btOpts.filters).includes('0000fea6')));
    await p.click('.bt-dev button[data-act="rec-on"]');
    await p.waitForFunction(() => window.__fake.cam.encoding === 1, null, { timeout: 3000 });
    await p.waitForTimeout(100);
    ok('Aufnahme gestartet, Knopf zeigt „Aufnahme stoppen“', !!(await p.$('.bt-dev button[data-act="rec-off"]')));
    // Rolle „Videokamera“ gesperrt
    await p.click('.bt-dev summary');
    ok('Rolle „Videokamera“ gesperrt mit Erklärung', await p.evaluate(() => { const i = document.querySelector('.bt-dev input[data-role="video"]'); return i.disabled && /echter Videoverbindung/.test(i.closest('label').textContent); }));
    // Verbindung bricht ab → „Verbindung verloren“ → nach 1 s wieder verbunden
    await p.evaluate(() => window.__fake.device.gatt.disconnect());
    await p.waitForTimeout(50);
    ok('Abbruch → „Verbindung verloren“', /Verbindung verloren/.test(await text(p, '.bt-dev .bt-head')));
    await p.waitForFunction(() => /Verbunden/.test(document.querySelector('.bt-dev .bt-chip')?.textContent || ''), null, { timeout: 6000 });
    ok('Automatisch wieder verbunden', true);
    const sh = await p.evaluate(() => window.__fake.cam.writes.filter(([ch, pl]) => ch.includes('0072') && pl[0] === 1).length);
    ok('Aufnahme-Befehl nach dem Wiederverbinden nicht wiederholt', sh === 1, `${sh} Aufnahme-Befehl(e)`);
    // Pedal → Aufnahme umschalten
    await p.click('#bt-add-pedal'); await p.waitForTimeout(80);
    const pedalSel = '.bt-dev:last-child';
    await p.click(`${pedalSel} button[data-act="learn"][data-action="recordToggle"]`);
    await p.keyboard.press('KeyB'); await p.waitForTimeout(80);
    await p.keyboard.press('KeyB'); await p.waitForTimeout(400);
    ok('Pedal stoppt die laufende Aufnahme (Zielzustand)', await p.evaluate(() => window.__fake.cam.encoding === 0));
    // Vergessen
    await p.click('.bt-dev:first-child button[data-act="forget"]'); await p.waitForTimeout(150);
    ok('Vergessen entfernt die GoPro und gibt die Erlaubnis zurück', (await p.evaluate(() => document.querySelectorAll('.bt-dev').length)) === 1 && await p.evaluate(() => window.__fake.device.forgotten === true));
    ok('Keine Fehler (B)', errs.length === 0, errs.join(' | '));
    await p.screenshot({ path: `${dir}/bt-b.png`, fullPage: true });
    await ctx.close();
  }

  // ---------------- C: Handy-Breite, Bluetooth-Modul kaputt → App läuft weiter
  {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 }); await serve(ctx);
    await ctx.route('http://localhost:8080/js/bt/manager.js', (r) => r.fulfill({ status: 500, body: 'kaputt' }));
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto('http://localhost:8080/#master'); await p.waitForTimeout(900);
    ok('Modul nicht ladbar → Hinweis, App läuft', /konnte nicht geladen werden/.test(await text(p, '#bt-section')) && await p.evaluate(() => !!window.dartcam.master.game));
    ok('Handy: keine waagrechte Scrollleiste', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    ok('Keine Seitenfehler (C)', errs.length === 0, errs.join(' | '));
    await ctx.close();
  }
  await b.close();
  console.log(results.join('\n'));
  console.log(`${results.filter((r) => r.startsWith('OK')).length} / ${results.length} bestanden`);
  process.exit(results.some((r) => r.startsWith('FEHLER')) ? 1 : 0);
})();
