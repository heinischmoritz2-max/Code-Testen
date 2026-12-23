// Mehrere Kameras gleichzeitig: iPad (eigene Kamera, Video A) + N−1 Zusatzkameras (Videos B, C, D)
// Alle Videos beginnen auf ein gemeinsames Startsignal: Am echten Board sehen alle Kameras denselben Einschlag auch
// gleichzeitig. Nacheinander gestartet lagen die Meldungen bis zu 950 ms auseinander – knapp außerhalb des Sammelfensters.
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
  const results = [];
  const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'OK    ' : 'FEHLER'} ${name}${info ? ` – ${info}` : ''}`); };
  const onSignal = () => { // Kamera erst auf das Startsignal öffnen
    const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    const go = new Promise((r) => { window.__go = r; });
    navigator.mediaDevices.getUserMedia = async (c) => { await go; return open(c); };
  };
  const bA = await chromium.launch({ args: args(views[0].video) }); browsers.push(bA);
  const iPad = await (await bA.newContext({ viewport: { width: 1180, height: 1100 } })).newPage();
  iPad.on('pageerror', (e) => console.log('iPad pageerror', e.message));
  await iPad.addInitScript(({ s, c }) => { localStorage.setItem('dartcam.settings', JSON.stringify(s)); localStorage.setItem('dartcam.calib.local', JSON.stringify(c)); }, { s: settings, c: views[0].calib });
  await iPad.addInitScript(onSignal);
  await iPad.goto('http://localhost:8080/#master');
  await iPad.waitForFunction(() => /^[A-Z0-9]{6}$/.test(document.querySelector('#pair-code').textContent), null, { timeout: 15000 });
  const code = await iPad.textContent('#pair-code');
  const phones = [];
  for (const v of views.slice(1)) {
    const b = await chromium.launch({ args: args(v.video) }); browsers.push(b);
    const ph = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    ph.on('pageerror', (e) => console.log(v.video, 'pageerror', e.message));
    await ph.addInitScript(({ s, c }) => { localStorage.setItem('dartcam.settings', JSON.stringify(s)); localStorage.setItem('dartcam.calib.cam-default', JSON.stringify(c)); }, { s: settings, c: v.calib });
    await ph.addInitScript(onSignal);
    await ph.goto(`http://localhost:8080/?join=${code}#camera`);
    await iPad.waitForFunction((n) => window.dartcam.master.cams.size >= n, phones.length + 1, { timeout: 15000 }); // Reihenfolge = Name (Kamera, Kamera 2, …)
    phones.push(ph);
  }
  await iPad.click('#btn-local-cam');
  await Promise.all([iPad, ...phones].map((p) => p.evaluate(() => window.__go())));
  const t0 = Date.now();
  for (const ph of phones) await ph.waitForFunction(() => window.dartcam.camView.cam?.running, null, { timeout: 20000 });
  await iPad.waitForTimeout(2500);
  console.log(`Kameras am iPad (${N}):`, await iPad.evaluate(() => [...window.dartcam.master.cams.values()].map((c) => `${c.name}:${c.calibrated ? 'kalibriert' : '–'}`).join(', ')));
  let last = '', best = '[]'; // best: Stand mit den meisten Darts (am Ende werden sie gezogen)
  while (Date.now() - t0 < 14000) {
    const s = await iPad.evaluate(() => { const g = window.dartcam.master.game; return JSON.stringify(g.state.turn.darts.map((d) => `${d.unknown ? '?' : d.name}[${d.method || '-'}/${d.cams || 0} Kam.]`)); });
    if (s !== last) { console.log(((Date.now() - t0) / 1000).toFixed(1) + 's ' + s); last = s; if (JSON.parse(s).length >= JSON.parse(best).length) best = s; }
    if (s.includes('25') && !globalThis.shot) { globalThis.shot = true; await iPad.waitForTimeout(500); await iPad.evaluate(() => window.scrollTo(0, 0)); await iPad.screenshot({ path: `${dir}/multicam-${N}.png`, fullPage: true }); }
    await iPad.waitForTimeout(250);
  }
  const darts = JSON.parse(best);
  const cams = process.env.BADCAM ? N - 1 : N; // die falsch kalibrierte Kamera wird überstimmt
  check('Drei Darts gezählt', darts.length === 3, `${darts.length}`);
  check(`Jeder Dart aus ${cams} Kameras`, darts.every((d) => d.endsWith(`/${cams} Kam.]`)), darts.join(' '));
  // „?“ ist nahe am Draht richtig (T20 und D12 liegen hier 3 mm daneben), ein falsches Feld nie
  check('Nie ein falsches Feld, Bull erkannt', /^(T20|\?)\[/.test(darts[0]) && /^(D12|\?)\[/.test(darts[1]) && /^25\[/.test(darts[2]));
  const hints = await iPad.evaluate(() => [...window.dartcam.master.camHints.values()].map((h) => h.dets.map((d) => `${d.x.toFixed(1)},${d.y.toFixed(1)}`).join(' | ') + ' → ' + `${h.point.x.toFixed(1)},${h.point.y.toFixed(1)}`));
  const soll = [[0, -103], [-87, -140], [3, 9]];
  const off = hints.map((h, i) => { const [x, y] = h.split(' → ')[1].split(',').map(Number); return Math.hypot(x - soll[i][0], y - soll[i][1]); });
  check('Position auf 2 mm genau', off.length === 3 && off.every((d) => d <= 2), off.map((d) => `${d.toFixed(1)} mm`).join(', '));
  console.log('Je Kamera → Ergebnis (mm), Soll T20 (0,−103), D12 (−87,−140), 25 (3,9):\n ' + hints.join('\n '));
  const log = await iPad.evaluate(() => window.dartcam.master.apiLog.filter((l) => /überstimmt|Dart/.test(l)).slice(0, 8));
  console.log('Protokoll:', JSON.stringify(log));
  check('Keine späte Meldung', !log.some((l) => /späte Meldung/.test(l)));
  check('Überstimmt wird nur die falsch kalibrierte Kamera', log.filter((l) => /überstimmt/.test(l)).length === (process.env.BADCAM ? 3 : 0));
  console.log('Live-Bilder am iPad:', await iPad.evaluate(() => [...document.querySelectorAll('#remote-cams video')].map((v) => `${v.videoWidth}x${v.videoHeight}`).join(', ')));
  for (const b of browsers) await b.close();
  const ok = results.every(Boolean);
  console.log(ok ? `alles OK (${results.length} Prüfungen)` : 'FEHLER gefunden');
  process.exit(ok ? 0 : 1);
})();
