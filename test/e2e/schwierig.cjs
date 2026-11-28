const { chromium } = require('playwright');
(async () => {
  const dir = process.argv[2];
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${dir}/board2.y4m`] });
  const p = await (await b.newContext({ viewport: { width: 1180, height: 900 } })).newPage();
  p.on('pageerror', (e) => console.log('pageerror', e.message));
  await p.addInitScript(() => {
    localStorage.setItem('dartcam.calib.local', JSON.stringify([{x:0.5,y:0.168},{x:0.81125,y:0.5},{x:0.5,y:0.832},{x:0.18875,y:0.5}]));
    localStorage.setItem('dartcam.settings', JSON.stringify({ speech: false }));
  });
  await p.goto('http://localhost:8080/#master');
  await p.waitForTimeout(800);
  await p.click('#btn-local-cam');
  const t0 = Date.now(); let last = ''; let shot = false;
  while (Date.now() - t0 < 12000) {
    const s = await p.evaluate(() => { const m = window.dartcam.master; const g = m.game; return JSON.stringify({ cur: g.state.turn.darts.map(d=>`${d.name}${d.uncertain?'?['+d.reasons+']':''}`), turns: g.state.turns.length, msg: document.querySelector('#message').textContent.trim(), bar: !document.querySelector('#uncertain-bar').hidden, moved: [...m.cams.values()].some(c=>c.moved) }); });
    if (s !== last) { console.log(((Date.now()-t0)/1000).toFixed(1)+'s '+s); last = s; }
    if (!shot && s.includes('abgeprallt') ) {
      shot = true;
      await p.waitForTimeout(3500);
      await p.check('#measure-active', { force: true }).catch(()=>{});
      await p.evaluate(() => window.dartcam.master.measure.setActive(true));
      await p.click('#btn-unc-ok');
      console.log('nach Passt:', await p.textContent('#uncertain-text'));
      await p.click('#btn-unc-bounce');
      console.log('nach Abgeprallt:', await p.evaluate(() => window.dartcam.master.game.state.turn.darts.map(d=>d.name+(d.uncertain?'?':'')).join(',')), 'Leiste sichtbar:', await p.isVisible('#uncertain-bar'));
      await p.click('#btn-next');
      console.log('Aufnahmen:', await p.evaluate(() => JSON.stringify(window.dartcam.master.game.state.turns)));
    }
    await p.waitForTimeout(250);
  }
  await b.close();
})();
