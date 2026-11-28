const { chromium } = require('playwright');
const WebSocket = require('../../bridge/node_modules/ws');
(async () => {
  const dir = process.argv[2];
  const events = [];
  const client = new WebSocket('ws://localhost:8787/ws?role=client');
  client.on('message', (m) => { const e = JSON.parse(m); if (e.type !== 'score_updated') events.push(`${e.type} ${e.payload.segment?.name ?? e.payload.score ?? ''} ${e.payload.uncertain ? 'UNSICHER' : ''} conf=${e.payload.confidence ?? ''} err=${e.payload.errMm ?? ''} id=${(e.eventId||'').slice(0,8)} match=${(e.matchId||'').slice(0,8)}`); });
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${dir}/board.y4m`] });
  const p = await (await b.newContext({ viewport: { width: 1180, height: 900 } })).newPage();
  p.on('pageerror', (e) => console.log('pageerror', e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/peerjs|WebSocket connection to 'wss:\/\/0/i.test(m.text())) console.log('console', m.text()); });
  await p.addInitScript(() => {
    localStorage.setItem('dartcam.calib.local', JSON.stringify([{x:0.5,y:0.168},{x:0.81125,y:0.5},{x:0.5,y:0.832},{x:0.18875,y:0.5}]));
    localStorage.setItem('dartcam.settings', JSON.stringify({ speech: false, wsUrl: 'ws://localhost:8787/ws' }));
  });
  await p.goto('http://localhost:8080/#master');
  await p.waitForTimeout(800);
  await p.click('.tab[data-tab=measure]'); await p.check('#measure-active');
  await p.click('.tab[data-tab=cams]');
  await p.click('#btn-local-cam');
  const t0 = Date.now(); let last = '';
  while (Date.now() - t0 < 15000) {
    const s = await p.evaluate(() => { const g = window.dartcam.master.game; return JSON.stringify({ cur: g.state.turn.darts.map(d=>`${d.name}${d.uncertain?'?':''}(${d.errMm}mm,${d.point?.x},${d.point?.y})`), turns: g.state.turns.map(t=>t.darts.join(',')+'='+t.score) }); });
    if (s !== last) { console.log(((Date.now()-t0)/1000).toFixed(1)+'s '+s); last = s; }
    await p.waitForTimeout(250);
  }
  console.log('Messung:', JSON.stringify(await p.evaluate(() => window.dartcam.master.measure.stats().gesamt)));
  const stored = await p.evaluate(() => { const v = JSON.parse(localStorage.getItem('dartcam.calib.local')); return Array.isArray(v) ? 'array' : Object.keys(v).join(',') + ' ref ' + (v.ref ? v.ref.w + 'x' + v.ref.h : '-'); });
  console.log('calib stored:', stored);
  console.log('events:\n ' + events.join('\n '));
  await p.click('.tab[data-tab=measure]');
  await p.evaluate(() => window.scrollTo(0, 0));
  await p.screenshot({ path: dir + '/normal.png', fullPage: true });
  await b.close(); client.close();
})();
