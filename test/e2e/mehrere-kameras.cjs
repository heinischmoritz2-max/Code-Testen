// Mehrere Kameras gleichzeitig: iPad (eigene Kamera, Video A) + N−1 Zusatzkameras (Videos B, C, D)
const { chromium } = require('playwright');
(async () => {
  const dir = process.argv[2]; const N = Number(process.argv[3] || 3);
  const views = [
    { video: 'board.y4m', calib: [{ x: 0.5, y: 0.168 }, { x: 0.81125, y: 0.5 }, { x: 0.5, y: 0.832 }, { x: 0.18875, y: 0.5 }] },
    { video: 'boardB.y4m', calib: [{ x: 0.42737, y: 0.21642 }, { x: 0.77234, y: 0.5415 }, { x: 0.57263, y: 0.78358 }, { x: 0.22766, y: 0.4585 }] },
    { video: 'boardC.y4m', calib: [{ x: 0.56484, y: 0.20604 }, { x: 0.74641, y: 0.44812 }, { x: 0.43516, y: 0.79396 }, { x: 0.25359, y: 0.55188 }] },
    { video: 'boardD.y4m', calib: [{ x: 0.5, y: 0.13687 }, { x: 0.72047, y: 0.5 }, { x: 0.5, y: 0.86313 }, { x: 0.27953, y: 0.5 }] },
  ].slice(0, N);
  if (process.env.BADCAM) views[N - 1].calib = views[N - 1].calib.map((p) => ({ x: p.x + 0.012, y: p.y }));  // eine Kamera falsch kalibriert
  const args = (v) => ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${dir}/${v}`];
  const browsers = [];
  const settings = { speech: false, commitDelay: false, peerHost: '127.0.0.1', peerPort: '9000', peerPath: '/' };
  const bA = await chromium.launch({ args: args(views[0].video) }); browsers.push(bA);
  const iPad = await (await bA.newContext({ viewport: { width: 1180, height: 1100 } })).newPage();
  iPad.on('pageerror', (e) => console.log('iPad pageerror', e.message));
  await iPad.addInitScript(({ s, c }) => { localStorage.setItem('dartcam.settings', JSON.stringify(s)); localStorage.setItem('dartcam.calib.local', JSON.stringify(c)); }, { s: settings, c: views[0].calib });
  await iPad.goto('http://localhost:8080/#master');
  await iPad.waitForFunction(() => /^[A-Z0-9]{6}$/.test(document.querySelector('#pair-code').textContent), null, { timeout: 15000 });
  const code = await iPad.textContent('#pair-code');
  const phones = [];
  for (const v of views.slice(1)) {
    const b = await chromium.launch({ args: args(v.video) }); browsers.push(b);
    const ph = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    ph.on('pageerror', (e) => console.log(v.video, 'pageerror', e.message));
    await ph.addInitScript(({ s, c }) => { localStorage.setItem('dartcam.settings', JSON.stringify(s)); localStorage.setItem('dartcam.calib.cam-default', JSON.stringify(c)); }, { s: settings, c: v.calib });
    await ph.goto(`http://localhost:8080/?join=${code}#camera`);
    phones.push(ph);
  }
  for (const ph of phones) await ph.waitForFunction(() => window.dartcam.camView.cam?.running, null, { timeout: 20000 });
  await iPad.waitForFunction((n) => window.dartcam.master.cams.size >= n - 1, N, { timeout: 15000 });
  await iPad.click('#btn-local-cam');
  const t0 = Date.now();
  await iPad.waitForTimeout(2500);
  console.log(`Kameras am iPad (${N}):`, await iPad.evaluate(() => [...window.dartcam.master.cams.values()].map((c) => `${c.name}:${c.calibrated ? 'kalibriert' : '–'}`).join(', ')));
  let last = '';
  while (Date.now() - t0 < 14000) {
    const s = await iPad.evaluate(() => { const g = window.dartcam.master.game; return JSON.stringify(g.state.turn.darts.map((d) => `${d.unknown ? '?' : d.name}[${d.method || '-'}/${d.cams || 0} Kam.]`)); });
    if (s !== last) { console.log(((Date.now() - t0) / 1000).toFixed(1) + 's ' + s); last = s; }
    if (s.includes('25') && !globalThis.shot) { globalThis.shot = true; await iPad.waitForTimeout(500); await iPad.evaluate(() => window.scrollTo(0, 0)); await iPad.screenshot({ path: `${dir}/multicam-${N}.png`, fullPage: true }); }
    await iPad.waitForTimeout(250);
  }
  const hints = await iPad.evaluate(() => [...window.dartcam.master.camHints.values()].map((h) => h.dets.map((d) => `${d.x.toFixed(1)},${d.y.toFixed(1)}`).join(' | ') + ' → ' + `${h.point.x.toFixed(1)},${h.point.y.toFixed(1)}`));
  console.log('Je Kamera → Ergebnis (mm), Soll T20 (0,−103), D12 (−87,−140), 25 (3,9):\n ' + hints.join('\n '));
  console.log('Protokoll:', JSON.stringify(await iPad.evaluate(() => window.dartcam.master.apiLog.filter((l) => /überstimmt|Dart/.test(l)).slice(0, 8))));
  console.log('Live-Bilder am iPad:', await iPad.evaluate(() => [...document.querySelectorAll('#remote-cams video')].map((v) => `${v.videoWidth}x${v.videoHeight}`).join(', ')));
  for (const b of browsers) await b.close();
})();
