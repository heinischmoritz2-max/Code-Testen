const { chromium } = require('playwright');
(async () => {
  const dir = process.argv[2];
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${dir}/board3.y4m`] });
  const p = await (await b.newContext({ viewport: { width: 1180, height: 900 } })).newPage();
  p.on('pageerror', (e) => console.log('pageerror', e.message));
  await p.addInitScript(() => {
    window.__said = []; window.speechSynthesis.speak = (u) => window.__said.push(u.text);
    localStorage.setItem('dartcam.calib.local', JSON.stringify([{x:0.5,y:0.168},{x:0.81125,y:0.5},{x:0.5,y:0.832},{x:0.18875,y:0.5}]));
    localStorage.setItem('dartcam.settings', JSON.stringify({ speech: true }));
  });
  await p.goto('http://localhost:8080/#master'); await p.waitForTimeout(500);
  await p.evaluate(() => window.dartcam.master.startMatch({ startScore: 501, outMode: 'double', inMode: 'single', legsToWin: 1 }, [{ name: 'Anna' }, { name: 'Ben' }], 'bull'));
  const t0 = Date.now();
  await p.click('#btn-local-cam');
  let last = '', shot = false;
  while (Date.now() - t0 < 26000) {
    const s = await p.evaluate(() => { const m = window.dartcam.master; return JSON.stringify({ phase: m.phase, status: document.querySelector('#bulloff-status').textContent, list: document.querySelector('#bulloff-list').textContent.replace(/\s+/g, ' '), first: m.phase === 'game' ? m.game.config.players[m.game.config.firstPlayer] : null }); });
    if (s !== last) { console.log(((Date.now() - t0) / 1000).toFixed(1) + 's ' + s); last = s; }
    if (!shot && s.includes('werfen neu')) { shot = true; await p.screenshot({ path: dir + '/bull-tie.png' }); }
    await p.waitForTimeout(250);
  }
  console.log('Ansagen:', JSON.stringify(await p.evaluate(() => window.__said)));
  await b.close();
})();
