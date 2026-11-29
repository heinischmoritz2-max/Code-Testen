// Live-Video: zwei Perspektiven (iPad + iPhone) an den Online-Gegner und an einen Zuschauer-Link,
// Synchronisation Spielstand ↔ Video, Hintergrund-Hinweis, Statusanzeigen.
// Alles lokal: eigener PeerJS-Server auf 127.0.0.1:9000, simulierte Kamerabilder (Y4M).
// NICHT getestet (kein Internet in der Testumgebung): Verbindungen über das Internet/TURN.
const { chromium, devices } = require('playwright');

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
  console.log('iPad Status:', JSON.stringify(await status(iPad)));

  // ---- Zuschauer-Link
  await iPad.click('.tab[data-tab=online]');
  await iPad.click('#btn-watch');
  await iPad.waitForSelector('#watch-share:not([hidden])', { timeout: 15000 });
  const url = await iPad.inputValue('#watch-url');
  console.log('Zuschauer-Link:', url.replace(/watch=\w+/, 'watch=…'));
  const viewer = await page(null, { ...devices['iPhone 13'] }, { s: peer });
  const t0 = Date.now();
  await viewer.goto(url);
  await viewer.waitForFunction(() => [...document.querySelectorAll('#watch-wall video')].filter((v) => v.videoWidth > 0).length >= 2, null, { timeout: 25000 }).catch(() => {});
  console.log(`Zuschauer: Videos ${await viewer.evaluate(() => [...document.querySelectorAll('#watch-wall video')].map((v) => `${v.videoWidth}x${v.videoHeight}`).join(', '))} nach ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  await viewer.waitForTimeout(2500);
  console.log('Zuschauer sieht:', (await viewer.textContent('#watch-score')).replace(/\s+/g, ' ').trim().slice(0, 120));
  console.log('Zuschauer Sync/Qualität:', await viewer.textContent('#watch-sync'), '|', await viewer.textContent('#watch-quality'), '|', await viewer.textContent('#watch-stream'));
  // Synchronisation: Aufnahme am iPad → wann zeigt der Zuschauer sie?
  const hold = await viewer.evaluate(() => window.dartcam.watchView.holdMs);
  const tA = Date.now();
  await iPad.evaluate(() => { const m = window.dartcam.master; for (const n of [20, 20, 20]) m.manualDart({ number: n, multiplier: 3, score: n * 3, name: 'T' + n }); });
  await viewer.waitForFunction(() => /T20/.test(document.querySelector('#watch-score').textContent), null, { timeout: 5000 });
  console.log(`Spielstand beim Zuschauer nach ${Date.now() - tA} ms (zurückgehalten um ${hold} ms, passend zur gemessenen Video-Verzögerung)`);
  console.log('Zuschauer Seitenbreite:', await viewer.evaluate(() => document.documentElement.scrollWidth), '| Fehler:', viewer.errs.length ? viewer.errs : 'keine');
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
  console.log('Gegner sieht:', await guest.evaluate(() => [...document.querySelectorAll('#remote-wall .vw-item')].map((i) => `${i.querySelector('.vw-label').textContent} ${i.querySelector('video').videoWidth}x${i.querySelector('video').videoHeight}`).join(' | ')));
  await iPad.waitForTimeout(1500);
  console.log('iPad Status online:', JSON.stringify(await status(iPad)));
  console.log('Gegner Status:', JSON.stringify(await status(guest)));
  // Sendeparameter: Erkennung behält volle Auflösung, Übertragung ist begrenzt
  console.log('Sendeparameter:', JSON.stringify(await iPad.evaluate(async () => { const out = []; for (const c of window.dartcam.master.online.calls.values()) for (const s of c.call.peerConnection.getSenders()) if (s.track?.kind === 'video') { const e = s.getParameters().encodings?.[0] || {}; out.push({ maxBitrate: e.maxBitrate, scale: e.scaleResolutionDownBy }); } return out; })));
  console.log('Erkennung arbeitet weiter mit:', await iPad.evaluate(() => `${window.dartcam.master.localCam.vw}x${window.dartcam.master.localCam.vh} (Feinstufe ${window.dartcam.master.localCam.fw} px)`));

  // ---- Hintergrund (Seite unsichtbar) am iPad nachstellen
  await iPad.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); });
  await iPad.waitForTimeout(3000);
  await iPad.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); document.dispatchEvent(new Event('visibilitychange')); });
  await iPad.waitForTimeout(300);
  console.log('Hintergrund-Hinweis:', await iPad.isVisible('#bg-warning'), '|', (await iPad.textContent('#bg-warning-text')).slice(0, 90), '| Kamera-Status:', (await status(iPad)).cam);

  // ---- Gegner trennt → „Verbindung zum Gegner unterbrochen“
  await browsers[3].close();
  await iPad.waitForFunction(() => /unterbrochen/.test(document.querySelector('[data-st=opponent] span').textContent), null, { timeout: 40000 }).catch(() => {});
  console.log('Nach Abbruch des Gegners:', (await status(iPad)).opponent);
  console.log('Seitenfehler iPad/iPhone:', [...iPad.errs, ...iPhone.errs].length ? [...iPad.errs, ...iPhone.errs] : 'keine');
  for (const b of browsers) await b.close().catch(() => {});
})();
