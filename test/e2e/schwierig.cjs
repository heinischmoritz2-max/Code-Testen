// Schwierige Fälle: Dart am Draht, Abpraller, Ziehen mit offener Rückfrage, verschobene Kamera.
const { chromium } = require('playwright');
(async () => {
  const dir = process.argv[2];
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${dir}/board2.y4m`] });
  const p = await (await b.newContext({ viewport: { width: 1180, height: 900 } })).newPage();
  p.on('pageerror', (e) => console.log('pageerror', e.message));
  await p.addInitScript(() => {
    window.__said = [];
    window.speechSynthesis.speak = (u) => window.__said.push(u.text);
    localStorage.setItem('dartcam.calib.local', JSON.stringify([{x:0.5,y:0.168},{x:0.81125,y:0.5},{x:0.5,y:0.832},{x:0.18875,y:0.5}]));
    localStorage.setItem('dartcam.settings', JSON.stringify({ speech: true, commitSeconds: 2 }));
  });
  await p.goto('http://localhost:8080/#master');
  await p.waitForTimeout(800);
  await p.click('#btn-local-cam');
  const t0 = Date.now(); let last = ''; let done = false;
  const state = () => p.evaluate(() => { const m = window.dartcam.master; const g = m.game; return JSON.stringify({ cur: g.state.turn.darts.map((d) => (d.unknown ? `?${JSON.stringify(d.guesses)}[${d.reasons}]` : d.name)), turns: g.state.turns.map((t) => t.darts.join(',') + '=' + t.score), moved: [...m.cams.values()].some((c) => c.moved) }); });
  while (Date.now() - t0 < 19500) {
    const s = await state();
    if (s !== last) { console.log(((Date.now() - t0) / 1000).toFixed(1) + 's ' + s); last = s; }
    if (!done && Date.now() - t0 > 13500) {
      done = true;
      await p.click('#uncertain-choices [data-guess]');            // Dart 1: wahrscheinlichstes Feld wählen
      await p.click('#uncertain-choices [data-guess="Miss"]');     // Dart 2: abgeprallt
      console.log('nach Auswahl:', await state());
    }
    await p.waitForTimeout(250);
  }
  console.log('Ansagen:', JSON.stringify(await p.evaluate(() => window.__said)));
  await b.close();
})();
