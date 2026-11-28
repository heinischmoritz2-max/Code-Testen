// „Weiter“ drücken, solange die Darts noch stecken – danach ziehen. Früher entstand dabei für den
// nächsten Spieler ein Phantom-Dart (neue Referenz mit Darts in der Scheibe). Erwartet: keiner.
const { chromium } = require('playwright');
(async () => {
  const dir = process.argv[2];
  const t0 = Date.now();
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${dir}/${process.argv[3] || "board.y4m"}`] });
  const p = await (await b.newContext({ viewport: { width: 1180, height: 900 } })).newPage();
  p.on('pageerror', (e) => console.log('pageerror', e.message));
  await p.addInitScript(() => {
    window.speechSynthesis.speak = () => {};
    localStorage.setItem('dartcam.calib.local', JSON.stringify([{ x: 0.5, y: 0.168 }, { x: 0.81125, y: 0.5 }, { x: 0.5, y: 0.832 }, { x: 0.18875, y: 0.5 }]));
    localStorage.setItem('dartcam.settings', JSON.stringify({ speech: false, game: { participants: [{ name: 'Anna' }, { name: 'Ben' }], starter: 'order' } }));
  });
  await p.goto('http://localhost:8080/#master');
  await p.waitForTimeout(800);
  await p.click('#btn-local-cam');
  const state = () => p.evaluate(() => { const g = window.dartcam.master.game; return { cur: g.state.turn.darts.map((d) => (d.unknown ? '?' : d.name)), player: g.state.turn.player, turns: g.state.turns.map((t) => `${t.player}:${t.darts.join(',')}=${t.score}`) }; });
  let pressed = false, last = '';
  while (Date.now() - t0 < (process.argv[3] ? 20500 : 19500)) {
    const s = await state();
    const js = JSON.stringify(s);
    if (js !== last) { console.log(((Date.now() - t0) / 1000).toFixed(1) + 's ' + js); last = js; }
    if (!pressed && s.cur.length === 3) {
      for (const want of ['T20', 'D12']) {
        const btn = p.locator(`#uncertain-bar:not([hidden]) [data-guess="${want}"]`);
        if (await btn.count()) await btn.click();
      }
      const s2 = await state();
      if (!s2.cur.includes('?')) { await p.click('#btn-next'); pressed = true; console.log(((Date.now() - t0) / 1000).toFixed(1) + 's → „Weiter“ gedrückt, Darts stecken noch'); }
    }
    await p.waitForTimeout(200);
  }
  const s = await state();
  const ok = pressed && s.turns.length === 1 && s.turns[0] === '0:T20,D12,25=109' && s.player === 1 && s.cur.length === 0;
  console.log(ok ? 'OK: kein Phantom-Dart nach dem Ziehen' : 'FEHLER: ' + JSON.stringify(s));
  await b.close();
  process.exit(ok ? 0 : 1);
})();
