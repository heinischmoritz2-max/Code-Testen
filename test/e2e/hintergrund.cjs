// Vordergrund/Hintergrund: Was passiert, wenn DartKamm nicht mehr sichtbar ist (iPad: App-Wechsel)?
// Sichtbarkeit wird nachgestellt (im Testbrowser gibt es keinen echten App-Wechsel).
// TESTEMPFÄNGER an der Bridge prüft die Ereignisse detection_paused / detection_resumed.
const { chromium } = require('playwright');
const { ok, ende, fehlerVon } = require('./pruefer.cjs')();
const WebSocket = require('../../bridge/node_modules/ws');
(async () => {
  const dir = process.argv[2];
  const got = [];
  const rx = new WebSocket('ws://localhost:8787/ws?role=client');
  rx.on('message', (raw) => { const m = JSON.parse(raw); if (/detection_/.test(m.type)) got.push(`${m.type} ${JSON.stringify(m.payload)}`); });
  await new Promise((r) => rx.on('open', r));
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${dir}/board.y4m`] });
  const p = await (await b.newContext()).newPage();
  const errs = fehlerVon(p);
  await p.addInitScript(() => { if (!sessionStorage.getItem('i')) { sessionStorage.setItem('i', 1); localStorage.setItem('dartcam.settings', JSON.stringify({ speech: false, wsUrl: 'ws://localhost:8787/ws' })); } });
  await p.goto('http://localhost:8080/#master');
  await p.click('#btn-local-cam');
  await p.waitForFunction(() => window.dartcam.master.localCam?.running, null, { timeout: 10000 });
  await p.waitForFunction(() => /verbunden/.test(document.querySelector('#api-status').textContent), null, { timeout: 10000 });
  const vis = (v) => p.evaluate((v) => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v }); document.dispatchEvent(new Event('visibilitychange')); }, v);
  await vis('hidden'); await p.waitForTimeout(2500); await vis('visible'); await p.waitForTimeout(600);
  const pause = Number(got[1]?.match(/"pausedMs":(\d+)/)?.[1]);
  ok('Empfänger: Pause mit Grund, danach weiter mit Dauer (2,5 s ± 0,6)', got.length === 2 && /^detection_paused .*"reason":"background"/.test(got[0]) && /^detection_resumed/.test(got[1]) && Math.abs(pause - 2500) < 600, got.join(' | '));
  ok('Hinweis sichtbar, Kamera läuft (kein Knopf nötig)', await p.isVisible('#bg-warning') && !(await p.isVisible('#btn-bg-restart')));
  // iOS verweigert den Neustart ohne Antippen (nachgestellt): Knopf muss erscheinen
  await p.click('#btn-bg-ok');
  await p.evaluate(() => {
    const m = window.dartcam.master;
    const orig = m.localCam.start.bind(m.localCam);
    m.localCam.start = async () => { m.localCam.start = orig; throw Object.assign(new Error('verweigert'), { name: 'NotAllowedError' }); };
    m.localCam.stream.getVideoTracks()[0].stop(); // Kamera von iOS beendet
    m.lastRevive = 0;
    m.reviveLocalCam();
  });
  await p.waitForTimeout(800);
  const hinweis = await p.textContent('#bg-warning-text');
  ok('Neustart verweigert → Knopf und Erklärung', await p.isVisible('#btn-bg-restart') && /nach einem Tipp wieder starten/.test(hinweis), hinweis);
  await p.click('#btn-bg-restart');
  await p.waitForTimeout(1500);
  ok('Tipp auf den Knopf: Kamera läuft wieder, Hinweis weg', await p.evaluate(() => window.dartcam.master.localCam.alive) && !(await p.isVisible('#bg-warning')));
  await b.close(); rx.close(); ende(errs);
})();
