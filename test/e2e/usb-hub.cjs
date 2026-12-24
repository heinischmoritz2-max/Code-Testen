// Aufruf: node test/e2e/usb-hub.cjs /tmp/dartcam-e2e   (braucht board.y4m aus gen-video-normal.cjs; liefert die App selbst aus, kein Server nötig)
// Mehrere Kameras an EINEM Gerät (USB-Hub am iPad): gleichzeitig laufen, gemeinsame Auswertung, Hub ab/an, Neuladen.
//   A: drei nachgebaute USB-Kameras (eigene Kennungen/Namen, jede liefert eine eigene Spur des Testvideos)
//   B: drei getrennte Chromium-Testkameras (ohne Video-Datei) – echte gleichzeitige Aufnahme von drei Geräten
// Beides läuft in Chromium. Ob Safari auf dem iPad mehrere USB-Kameras gleichzeitig freigibt, prüft das NICHT.
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const ROOT = path.resolve(__dirname, '../..');
const results = []; const ok = (n, c, i = '') => results.push(`${c ? 'OK    ' : 'FEHLER'} ${n}${i ? ' – ' + i : ''}`);
const TYPES = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const serve = (ctx) => ctx.route('http://localhost:8080/**', (r) => { let u = new URL(r.request().url()).pathname; if (u === '/') u = '/index.html'; const f = path.join(ROOT, u); if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: '' }); r.fulfill({ body: fs.readFileSync(f), contentType: TYPES[path.extname(f)] || 'application/octet-stream' }); });
const PTS = [{ x: 0.5, y: 0.168 }, { x: 0.81125, y: 0.5 }, { x: 0.5, y: 0.832 }, { x: 0.18875, y: 0.5 }];

function hubShim() {
  const md = navigator.mediaDevices; const gum = md.getUserMedia.bind(md); const en = md.enumerateDevices.bind(md);
  const mk = (deviceId, label) => ({ deviceId, label, kind: 'videoinput', groupId: 'hub' });
  window.__hub = { devs: [mk('c920-a', 'Logitech C920'), mk('c920-b', 'Logitech C920'), mk('cap-1', 'USB Capture HDMI')], tracks: [] };
  md.enumerateDevices = async () => [...(await en()).filter((d) => d.kind !== 'videoinput'), ...window.__hub.devs];
  md.getUserMedia = async (c) => {
    const id = c?.video?.deviceId?.exact;
    if (!id) return gum(c);
    const d = window.__hub.devs.find((x) => x.deviceId === id);
    if (!d) throw new DOMException('nicht angeschlossen', 'NotFoundError');
    const s = await gum({ video: { width: c.video.width, height: c.video.height }, audio: false });
    const t = s.getVideoTracks()[0]; const gs = t.getSettings.bind(t);
    Object.defineProperty(t, 'label', { value: d.label });
    t.getSettings = () => ({ ...gs(), deviceId: id });
    window.__hub.tracks.push({ id, t });
    return s;
  };
  window.__hub.unplug = (ids) => {
    window.__hub.devs = window.__hub.devs.filter((d) => !ids.includes(d.deviceId));
    for (const x of window.__hub.tracks) if (ids.includes(x.id) && x.t.readyState === 'live') { x.t.stop(); x.t.dispatchEvent(new Event('ended')); }
    md.dispatchEvent(new Event('devicechange'));
  };
  window.__hub.plug = (devs) => { window.__hub.devs.push(...devs.map((d) => mk(d[0], d[1]))); md.dispatchEvent(new Event('devicechange')); };
}

function preset(pts) {
  if (localStorage.getItem('dartcam.usbCams')) return; // nur beim ersten Laden
  for (const id of ['links', 'rechts', 'mitte']) localStorage.setItem(`dartcam.calib.usb.${id}`, JSON.stringify({ points: pts }));
  localStorage.setItem('dartcam.usbCams', JSON.stringify({ slots: [
    { id: 'links', name: 'Webcam links', deviceId: '', label: '', labelIdx: 0, want: true },
    { id: 'rechts', name: 'Webcam rechts', deviceId: '', label: '', labelIdx: 0, want: true },
    { id: 'mitte', name: 'Actioncam', deviceId: '', label: '', labelIdx: 0, want: true },
  ] }));
  localStorage.setItem('dartcam.settings', JSON.stringify({ speech: false }));
}

const state = (p) => p.evaluate(() => {
  const m = window.dartcam.master;
  return {
    cams: [...m.cams.values()].map((c) => ({ name: c.name, usb: !!c.extra, cal: !!c.calibrated })),
    slots: m.usbCams.slots.map((s) => ({ name: s.name, state: m.usbCams.run(s.id).state, dev: s.deviceId, label: s.label })),
    streams: m.streamList().length,
    videos: [...document.querySelectorAll('#usb-cams video')].filter((v) => v.videoWidth > 0).length,
  };
});
const running = (s) => s.slots.filter((x) => x.state === 'running').length;

(async () => {
  const dir = process.argv[2];
  // ---------------- A: nachgebauter Hub mit drei Kameras
  {
    const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${dir}/board.y4m`] });
    const ctx = await b.newContext({ viewport: { width: 1180, height: 1400 } }); await serve(ctx);
    await ctx.grantPermissions(['camera'], { origin: 'http://localhost:8080' });
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('dialog', (d) => d.accept());
    await p.addInitScript(hubShim); await p.addInitScript(preset, PTS);
    await p.goto('http://localhost:8080/#master');
    // Erkennung: alle drei Kameras liefern dasselbe Testvideo → jeder Dart genau einmal (zusammengeführt)
    const t0 = Date.now(); let firstThree = null, turns = [];
    while (Date.now() - t0 < 20000) {
      const g = await p.evaluate(() => { const gm = window.dartcam.master.game; return { cur: gm.state.turn.darts.map((d) => (d.unknown ? '?' : d.name)), turns: gm.state.turns.map((t) => t.darts.join(',') + '=' + t.score) }; });
      if (!firstThree && g.cur.length === 3) firstThree = g.cur;
      turns = g.turns;
      const btn = p.locator('#uncertain-bar:not([hidden]) #uncertain-choices [data-guess="D12"], #uncertain-bar:not([hidden]) #uncertain-choices [data-guess="T20"]');
      if (Date.now() - t0 > 12000 && await btn.count()) await btn.first().click();
      if (turns.length) break;
      await p.waitForTimeout(250);
    }
    let s = await state(p);
    ok('Mit Kameraerlaubnis starten die gemerkten Kameras beim Öffnen von selbst', running(s) === 3, JSON.stringify(s.slots.map((x) => x.state)));
    ok('Drei USB-Kameras gleichzeitig mit Live-Bild', s.videos === 3 && s.cams.filter((c) => c.usb).length === 3, `${s.videos} Bilder`);
    ok('Zwei gleiche Webcams bekommen verschiedene Geräte', new Set(s.slots.map((x) => x.dev)).size === 3, s.slots.map((x) => x.dev).join(','));
    ok('Alle drei kalibriert und in der Auswertung', s.cams.every((c) => c.cal));
    ok('Drei Live-Bilder für Gegner/Zuschauer', s.streams === 3);
    ok('Jeder Dart einmal gezählt, nicht dreifach (3 Darts im ersten Wurf)', firstThree?.length === 3, JSON.stringify(firstThree));
    ok('Aufnahme gewertet: T20, D12, 25 = 109', turns[0] === 'T20,D12,25=109', turns[0] || 'keine');
    // Eine Kamera abziehen
    await p.evaluate(() => window.__hub.unplug(['c920-b']));
    await p.waitForTimeout(1200);
    s = await state(p);
    ok('Eine Kamera abgezogen: nur sie wartet, zwei laufen weiter', running(s) === 2 && s.slots[1].state === 'waiting' && s.cams.length === 2);
    // ganzer Hub ab, mit neuen Kennungen in anderer Reihenfolge wieder an
    await p.evaluate(() => window.__hub.unplug(['c920-a', 'cap-1']));
    await p.waitForTimeout(1200);
    s = await state(p);
    ok('Hub abgezogen: alle warten, keine tote Kamera in der Auswertung', running(s) === 0 && s.cams.length === 0);
    await p.evaluate(() => window.__hub.plug([['cap-9', 'USB Capture HDMI'], ['c920-x', 'Logitech C920'], ['c920-y', 'Logitech C920']]));
    await p.waitForTimeout(3000);
    s = await state(p);
    ok('Hub wieder angesteckt: alle laufen von selbst wieder', running(s) === 3, JSON.stringify(s.slots.map((x) => x.state)));
    ok('Jede Kamera wieder an ihrem Platz (Name + Reihenfolge)', s.slots.map((x) => x.dev).join(',') === 'c920-x,c920-y,cap-9', s.slots.map((x) => x.dev).join(','));
    ok('Kalibrierungen bleiben erhalten', s.cams.length === 3 && s.cams.every((c) => c.cal));
    await p.reload(); await p.waitForTimeout(2500);
    s = await state(p);
    ok('Nach Neuladen wieder drei Kameras', running(s) === 3 && s.cams.length === 3);
    // Ein-Kamera-Grenze nachstellen: nächste Kamera beendet alle anderen (wie Safari auf dem iPhone)
    await p.evaluate(() => {
      const md = navigator.mediaDevices; const g = md.getUserMedia;
      md.getUserMedia = async (c) => { for (const x of window.__hub.tracks) if (x.t.readyState === 'live') { x.t.stop(); x.t.dispatchEvent(new Event('ended')); } return g(c); };
      window.__hub.plug([['c920-z', 'Logitech C920']]);
    });
    await p.click('.tab[data-tab="cams"]').catch(() => {});
    await p.click('#usb-cams [data-usb="add"]');
    await p.waitForTimeout(2500);
    const lim = await p.evaluate(() => ({ limit: window.dartcam.master.usbCams.limit, text: document.querySelector('#usb-cams .usb-limit').textContent, hidden: document.querySelector('#usb-cams .usb-limit').hidden }));
    ok('Browser gibt nur eine Kamera frei → erkannt und klar gemeldet', lim.limit && !lim.hidden && /nur eine Kamera gleichzeitig/.test(lim.text));
    ok('Keine Seitenfehler (A)', errs.length === 0, errs.join(' | '));
    await b.close();
  }
  // ---------------- B: drei getrennte Testkameras gleichzeitig
  {
    const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream=device-count=3'] });
    const ctx = await b.newContext({ viewport: { width: 1180, height: 1400 } }); await serve(ctx);
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.addInitScript(() => localStorage.setItem('dartcam.settings', JSON.stringify({ speech: false })));
    await p.goto('http://localhost:8080/#master'); await p.waitForTimeout(800);
    await p.click('.tab[data-tab="cams"]').catch(() => {});
    for (let i = 0; i < 3; i++) { await p.click('#usb-cams [data-usb="add"]'); await p.waitForTimeout(1800); }
    const s = await state(p);
    ok('Drei getrennte Kameras laufen gleichzeitig', running(s) === 3 && s.videos === 3, JSON.stringify(s.slots.map((x) => x.label)));
    ok('Ohne Kalibrierung: „nicht kalibriert“, keine Erkennung', s.cams.every((c) => !c.cal) && /nicht kalibriert/.test(await p.textContent('#usb-cams .usb-state')));
    await p.locator('#usb-cams').screenshot({ path: path.join(dir, 'usb-hub.png') });
    ok('Keine Seitenfehler (B)', errs.length === 0, errs.join(' | '));
    await b.close();
  }
  console.log(results.join('\n'));
  console.log(`${results.filter((r) => r.startsWith('OK')).length} / ${results.length} bestanden`);
  process.exit(results.some((r) => r.startsWith('FEHLER')) ? 1 : 0);
})();
