// Ausbullen per Kamera. Die Spitzen im Video (gen-video-bulloff.cjs) liegen 9,0 und 9,5 mm (Runde 1) bzw. 30 und 20 mm (Runde 2)
// neben der Mitte; die Messung darf höchstens 2,5 mm danebenliegen.
const { chromium } = require('playwright');
const { ok, ende, fehlerVon } = require('./pruefer.cjs')();
(async () => {
  const dir = process.argv[2];
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${dir}/board3.y4m`] });
  const p = await (await b.newContext({ viewport: { width: 1180, height: 900 } })).newPage();
  const errs = fehlerVon(p);
  await p.addInitScript(() => {
    window.__said = []; window.speechSynthesis.speak = (u) => window.__said.push(u.text);
    localStorage.setItem('dartcam.calib.local', JSON.stringify([{x:0.5,y:0.168},{x:0.81125,y:0.5},{x:0.5,y:0.832},{x:0.18875,y:0.5}]));
    localStorage.setItem('dartcam.settings', JSON.stringify({ speech: true }));
  });
  await p.goto('http://localhost:8080/#master'); await p.waitForTimeout(500);
  await p.evaluate(() => window.dartcam.master.startMatch({ startScore: 501, outMode: 'double', inMode: 'single', legsToWin: 1 }, [{ name: 'Anna' }, { name: 'Ben' }], 'bull'));
  const t0 = Date.now();
  await p.click('#btn-local-cam');
  let last = '', shot = false; const seen = [];
  while (Date.now() - t0 < 26000) {
    const s = await p.evaluate(() => { const m = window.dartcam.master; return JSON.stringify({ phase: m.phase, status: document.querySelector('#bulloff-status').textContent, list: document.querySelector('#bulloff-list').textContent.replace(/\s+/g, ' '), first: m.phase === 'game' ? m.game.config.players[m.game.config.firstPlayer] : null }); });
    if (s !== last) { console.log(((Date.now() - t0) / 1000).toFixed(1) + 's ' + s); last = s; seen.push(JSON.parse(s)); }
    if (!shot && s.includes('werfen neu')) { shot = true; await p.screenshot({ path: dir + '/bull-tie.png' }); }
    await p.waitForTimeout(250);
  }
  const said = await p.evaluate(() => window.__said);
  const mm = (s, name) => Number(s?.list.match(new RegExp(`${name}([\\d.]+) mm`))?.[1] ?? NaN);
  const nah = (ist, soll) => Math.abs(ist - soll) <= 2.5;
  const tie = seen.find((s) => /werfen neu/.test(s.status)), win = seen.find((s) => /beginnt/.test(s.status));
  ok('Runde 1: beide im 25er-Ring → neu werfen', !!tie && nah(mm(tie, 'Anna'), 9) && nah(mm(tie, 'Ben'), 9.5), tie && `${tie.status} ${tie.list}`);
  ok('Runde 2 in umgekehrter Reihenfolge: Ben zuerst', seen.some((s) => /^Runde 2: Ben wirft/.test(s.status)));
  ok('Runde 2: Anna (20 mm) schlägt Ben (30 mm)', !!win && /Anna beginnt/.test(win.status) && nah(mm(win, 'Ben'), 30) && nah(mm(win, 'Anna'), 20), win && `${win.status} ${win.list}`);
  const letzter = seen[seen.length - 1];
  ok('Spiel startet, Anna am Wurf', letzter.phase === 'game' && letzter.first === 'Anna', JSON.stringify(letzter));
  ok('Ansagen: neu werfen und Beginner', said.some((t) => /Throw again/.test(t)) && said.some((t) => /Anna to throw first/.test(t)), JSON.stringify(said));
  await b.close(); ende(errs);
})();
