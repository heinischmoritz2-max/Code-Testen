// Live-Video: zwei Perspektiven (iPad + iPhone) an den Online-Gegner und an einen Zuschauer-Link,
// Synchronisation Spielstand ↔ Video, Hintergrund-Hinweis, Statusanzeigen.
// Alles lokal: eigener PeerJS-Server auf 127.0.0.1:9000, simulierte Kamerabilder (Y4M).
// NICHT getestet (kein Internet in der Testumgebung): Verbindungen über das Internet/TURN.
const { chromium, devices } = require('playwright');
const { ok, ende } = require('./pruefer.cjs')();

(async () => {
  const dir = process.argv[2];
  const args = (v) => ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${dir}/${v}`];
  const peer = { speech: false, commitDelay: false, peerHost: '127.0.0.1', peerPort: '9000', peerPath: '/' };
  const browsers = [];
  const page = async (video, ctxOpt, init) => {
    const b = await chromium.launch({ args: video ? args(video) : [] }); browsers.push(b);
    const p = await (await b.newContext(ctxOpt || { viewport: { width: 1180, height: 1000 } })).newPage();
    p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message));
    await p.addInitScript(({ s, calib }) => {
      if (sessionStorage.getItem('i')) return; sessionStorage.setItem('i', 1);
      localStorage.setItem('dartcam.settings', JSON.stringify(s));
      if (calib) localStorage.setItem(calib.key, JSON.stringify(calib.points));
    }, init);
    return p;
  };
  const C = (key, points) => ({ key, points });
  // iPad (Hauptgerät) mit eigener Kamera
  const iPad = await page('board.y4m', null, { s: { ...peer, myName: 'Moritz' }, calib: C('dartcam.calib.local', [{ x: 0.5, y: 0.168 }, { x: 0.81125, y: 0.5 }, { x: 0.5, y: 0.832 }, { x: 0.18875, y: 0.5 }]) });
  await iPad.goto('http://localhost:8080/#master');
  await iPad.waitForFunction(() => /^[A-Z0-9]{6}$/.test(document.querySelector('#pair-code').textContent), null, { timeout: 15000 });
  const pair = await iPad.textContent('#pair-code');
  await iPad.click('#btn-local-cam');
  // iPhone als zweite Perspektive
  const iPhone = await page('boardB.y4m', { viewport: { width: 390, height: 844 } }, { s: peer, calib: C('dartcam.calib.cam-default', [{ x: 0.42737, y: 0.21642 }, { x: 0.77234, y: 0.5415 }, { x: 0.57263, y: 0.78358 }, { x: 0.22766, y: 0.4585 }]) });
  await iPhone.goto(`http://localhost:8080/?join=${pair}#camera`);
  await iPad.waitForFunction(() => [...window.dartcam.master.cams.values()].some((c) => !c.local && c.stream), null, { timeout: 20000 });
  const status = (p) => p.evaluate(() => Object.fromEntries([...document.querySelectorAll('#status-panel > div')].map((d) => [d.dataset.st, d.querySelector('span').textContent])));
  const s0 = await status(iPad);
  ok('iPad: Kamera bereit, zweite Perspektive da, noch keine Übertragung', /Dart-Erkennung aktiv/.test(s0.cam) && /Zweite Perspektive verfügbar/.test(s0.video) && /Live-Übertragung aus/.test(s0.video), JSON.stringify(s0));

  // ---- Zuschauer-Link
  await iPad.click('.tab[data-tab=online]');
  await iPad.click('#btn-watch');
  await iPad.waitForSelector('#watch-share:not([hidden])', { timeout: 15000 });
  const url = await iPad.inputValue('#watch-url');
  ok('Zuschauer-Link', /\/\?watch=\w+#watch$/.test(url), url.replace(/watch=\w+/, 'watch=…'));
  const viewer = await page(null, { ...devices['iPhone 13'] }, { s: peer });
  const t0 = Date.now();
  await viewer.goto(url);
  await viewer.waitForFunction(() => [...document.querySelectorAll('#watch-wall video')].filter((v) => v.videoWidth > 0).length >= 2, null, { timeout: 25000 }).catch(() => {});
  const bilder = await viewer.evaluate(() => [...document.querySelectorAll('#watch-wall video')].map((v) => `${v.videoWidth}x${v.videoHeight}`));
  ok('Zuschauer sieht zwei Perspektiven', bilder.length === 2 && bilder.every((x) => x !== '0x0'), `${bilder.join(', ')} nach ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  await viewer.waitForTimeout(2500);
  const stand = await viewer.textContent('#watch-score');
  ok('Zuschauer sieht den Spielstand', /501 · Double Out/.test(stand) && /Am Wurf/.test(stand), stand);
  const sync = `${await viewer.textContent('#watch-sync')} | ${await viewer.textContent('#watch-quality')} | ${await viewer.textContent('#watch-stream')}`;
  ok('Verzögerung gemessen, Verbindung gut, live', /≈ \d+ ms/.test(sync) && /Verbindung gut/.test(sync) && /Live · 2 Perspektiven/.test(sync), sync);
  // Synchronisation: Aufnahme am iPad → wann zeigt der Zuschauer sie?
  const hold = await viewer.evaluate(() => window.dartcam.watchView.holdMs);
  const tA = Date.now();
  await iPad.evaluate(() => { const m = window.dartcam.master; for (const n of [20, 20, 20]) m.manualDart({ number: n, multiplier: 3, score: n * 3, name: 'T' + n }); });
  await viewer.waitForFunction(() => /T20/.test(document.querySelector('#watch-score').textContent), null, { timeout: 5000 });
  const dauer = Date.now() - tA;
  ok('Spielstand kommt passend zum Bild an (nicht vor der Video-Verzögerung, unter 3 s)', dauer >= hold && dauer < 3000, `${dauer} ms, zurückgehalten um ${hold} ms`);
  ok('Zuschauer: kein seitliches Scrollen', await viewer.evaluate(() => document.documentElement.scrollWidth) === 390);
  await viewer.screenshot({ path: `${dir}/zuschauer.png`, fullPage: true });

  // ---- Online-Gegner (DartKamm) bekommt beide Perspektiven
  await iPad.click('#btn-host');
  await iPad.waitForSelector('#online-status b.code', { timeout: 15000 });
  const code = await iPad.textContent('#online-status b.code');
  const guest = await page(null, null, { s: { ...peer, myName: 'Ben' } });
  await guest.goto('http://localhost:8080/#master');
  await guest.click('.tab[data-tab=online]');
  await guest.fill('#join-code', code); await guest.click('#btn-join');
  await guest.waitForFunction(() => window.dartcam.master.mode === 'online', null, { timeout: 15000 });
  await guest.waitForFunction(() => [...document.querySelectorAll('#remote-wall video')].filter((v) => v.videoWidth > 0).length >= 2, null, { timeout: 25000 }).catch(() => {});
  const gegner = await guest.evaluate(() => [...document.querySelectorAll('#remote-wall .vw-item')].map((i) => `${i.querySelector('.vw-label').textContent} ${i.querySelector('video').videoWidth}x${i.querySelector('video').videoHeight}`));
  ok('Gegner sieht beide Perspektiven mit Namen', gegner.length === 2 && gegner.every((x) => /\d{3,}x\d{3,}$/.test(x)), gegner.join(' | '));
  await iPad.waitForTimeout(1500);
  const s1 = await status(iPad), s2 = await status(guest);
  ok('iPad: Übertragung aktiv, verbunden mit Ben', /Live-Übertragung aktiv · 2 Perspektiven/.test(s1.video) && /Verbunden mit Ben/.test(s1.opponent), JSON.stringify(s1));
  ok('Gegner: verbunden mit Moritz', /Verbunden mit Moritz/.test(s2.opponent), s2.opponent);
  // Sendeparameter: Erkennung behält volle Auflösung, Übertragung ist begrenzt
  const senden = await iPad.evaluate(async () => { const out = []; for (const c of window.dartcam.master.online.calls.values()) for (const s of c.call.peerConnection.getSenders()) if (s.track?.kind === 'video') { const e = s.getParameters().encodings?.[0] || {}; out.push({ maxBitrate: e.maxBitrate, scale: e.scaleResolutionDownBy }); } return out; });
  ok('Bandbreite je Perspektive begrenzt', senden.length >= 2 && senden.every((x) => x.maxBitrate > 0 && x.maxBitrate <= 2.5e6), JSON.stringify(senden));
  const aufl = await iPad.evaluate(() => { const c = window.dartcam.master.localCam; return { vw: c.vw, vh: c.vh, fw: c.fw }; });
  ok('Erkennung behält die volle Auflösung', aufl.vw === 640 && aufl.vh === 480 && aufl.fw === 640, JSON.stringify(aufl));

  // ---- Hintergrund (Seite unsichtbar) am iPad nachstellen
  await iPad.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); });
  await iPad.waitForTimeout(3000);
  await iPad.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); document.dispatchEvent(new Event('visibilitychange')); });
  await iPad.waitForTimeout(300);
  const bg = (await status(iPad)).cam;
  ok('Hintergrund: Hinweis und Status „eingeschränkt“', await iPad.isVisible('#bg-warning') && /Hintergrundbetrieb eingeschränkt/.test(bg), bg);

  // ---- Gegner trennt → „Verbindung zum Gegner unterbrochen“
  await browsers[3].close();
  await iPad.waitForFunction(() => /unterbrochen/.test(document.querySelector('[data-st=opponent] span').textContent), null, { timeout: 40000 }).catch(() => {});
  const weg = (await status(iPad)).opponent;
  ok('Gegner weg → „Verbindung zum Gegner unterbrochen“', /unterbrochen/.test(weg), weg);
  for (const b of browsers) await b.close().catch(() => {});
  ende(iPad.errs, iPhone.errs, viewer.errs, guest.errs);
})();
