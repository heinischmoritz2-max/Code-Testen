const { chromium } = require('playwright');
const WebSocket = require('../../bridge/node_modules/ws');
(async () => {
  const dir = process.argv[2]; const video = process.argv[3] || 'board.y4m'; const extra = JSON.parse(process.argv[4] || '{}');
  const t0 = Date.now(); const ev = [];
  const client = new WebSocket('ws://localhost:8787/ws?role=client');
  client.on('message', (m) => { const e = JSON.parse(m); if (e.type !== 'score_updated') ev.push(`${((Date.now()-t0)/1000).toFixed(1)}s ${e.type} ${e.payload.segment?.name ?? (e.payload.uncertain ? '?' : '')}${e.payload.score !== undefined ? ' score=' + e.payload.score : ''}`); });
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${dir}/${video}`] });
  const p = await (await b.newContext({ viewport: { width: 1180, height: 900 } })).newPage();
  p.on('pageerror', (e) => console.log('pageerror', e.message));
  await p.addInitScript((extra) => {
    // Sprachausgabe mitschneiden
    window.__said = [];
    const orig = window.speechSynthesis.speak.bind(window.speechSynthesis);
    window.speechSynthesis.speak = (u) => { window.__said.push(u.lang + ':' + u.text); };
    localStorage.setItem('dartcam.calib.local', JSON.stringify([{x:0.5,y:0.168},{x:0.81125,y:0.5},{x:0.5,y:0.832},{x:0.18875,y:0.5}]));
    localStorage.setItem('dartcam.settings', JSON.stringify({ speech: true, wsUrl: 'ws://localhost:8787/ws', ...extra }));
  }, extra);
  await p.goto('http://localhost:8080/#master');
  await p.waitForTimeout(800);
  await p.click('#btn-local-cam');
  let last = ''; let shot = false;
  while (Date.now() - t0 < 23000) {
    const s = await p.evaluate(() => { const g = window.dartcam.master.game; return JSON.stringify({ cur: g.state.turn.darts.map(d=>d.unknown ? '?'+JSON.stringify(d.guesses) : d.name), turns: g.state.turns.map(t=>t.darts.join(',')+'='+t.score), bar: document.querySelector('#commit-bar').hidden ? '' : document.querySelector('#commit-text').textContent }); });
    if (s !== last) { console.log(((Date.now()-t0)/1000).toFixed(1)+'s '+s); last = s; }
    // Nach dem Ziehen: jeden nicht erkannten Dart mit dem richtigen Feld auflösen (T20, dann D12)
    if (Date.now() - t0 > 14000) {
      for (const want of ['T20', 'D12']) {
        const btn = p.locator(`#uncertain-bar:not([hidden]) #uncertain-choices [data-guess="${want}"]`);
        if (await btn.count()) { await btn.click(); console.log(((Date.now()-t0)/1000).toFixed(1) + `s → ${want} ausgewählt`); break; }
      }
    }
    if (!shot && s.includes('Wertung in')) { shot = true; await p.evaluate(() => window.scrollTo(0,0)); await p.screenshot({ path: dir + '/countdown.png' }); }
    await p.waitForTimeout(250);
  }
  console.log('Ansagen:', JSON.stringify(await p.evaluate(() => window.__said)));
  console.log('Ereignisse:\n ' + ev.join('\n '));
  await b.close(); client.close();
})();
