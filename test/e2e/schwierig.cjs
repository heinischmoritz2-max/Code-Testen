// Schwierige Fälle: Dart am Draht, Abpraller, Ziehen mit offener Rückfrage, verschobene Kamera.
const { chromium } = require('playwright');
const { ok, ende, fehlerVon } = require('./pruefer.cjs')();
(async () => {
  const dir = process.argv[2];
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${dir}/board2.y4m`] });
  const p = await (await b.newContext({ viewport: { width: 1180, height: 900 } })).newPage();
  const errs = fehlerVon(p);
  await p.addInitScript(() => {
    window.__said = [];
    window.speechSynthesis.speak = (u) => window.__said.push(u.text);
    localStorage.setItem('dartcam.calib.local', JSON.stringify([{x:0.5,y:0.168},{x:0.81125,y:0.5},{x:0.5,y:0.832},{x:0.18875,y:0.5}]));
    localStorage.setItem('dartcam.settings', JSON.stringify({ speech: true, commitSeconds: 2 }));
  });
  await p.goto('http://localhost:8080/#master');
  await p.waitForTimeout(800);
  await p.click('#btn-local-cam');
  const t0 = Date.now(); let last = ''; let done = false; let vorher = null, nachher = null; const seen = [];
  const state = () => p.evaluate(() => { const m = window.dartcam.master; const g = m.game; return JSON.stringify({ cur: g.state.turn.darts.map((d) => (d.unknown ? `?${JSON.stringify(d.guesses)}[${d.reasons}]` : d.name)), turns: g.state.turns.map((t) => t.darts.join(',') + '=' + t.score), moved: [...m.cams.values()].some((c) => c.moved) }); });
  while (Date.now() - t0 < 19500) {
    const s = await state();
    if (s !== last) { console.log(((Date.now() - t0) / 1000).toFixed(1) + 's ' + s); last = s; seen.push(JSON.parse(s)); }
    if (!done && Date.now() - t0 > 13500) {
      done = true; vorher = JSON.parse(await state());
      await p.click('#uncertain-choices [data-guess]');            // Dart 1: wahrscheinlichstes Feld wählen
      await p.click('#uncertain-choices [data-guess="Miss"]');     // Dart 2: abgeprallt
      nachher = JSON.parse(await state());
      console.log('nach Auswahl:', JSON.stringify(nachher));
    }
    await p.waitForTimeout(250);
  }
  const said = await p.evaluate(() => window.__said);
  await b.close();
  ok('Beide Darts am Draht: nicht gewertet, Grund genannt', vorher?.cur.length === 2 && vorher.cur.every((d) => /^\?.*\[nahe am Draht\]$/.test(d)), JSON.stringify(vorher?.cur));
  ok('Ziehen mit offener Rückfrage wertet nichts', vorher && !vorher.turns.length);
  const wahl = vorher && JSON.parse(vorher.cur[0].slice(1, vorher.cur[0].indexOf(']') + 1))[0];
  ok('Auswahl übernommen (erstes Feld ist T20 oder S20, zweiter Dart abgeprallt)', ['T20', 'S20'].includes(wahl) && nachher?.cur.join() === `${wahl},Miss`, JSON.stringify(nachher?.cur));
  const schluss = seen[seen.length - 1];
  ok('Aufnahme danach richtig gewertet', schluss.turns[0] === `${wahl},Miss,Miss=${wahl === 'T20' ? 60 : 20}`, JSON.stringify(schluss.turns));
  ok('Warnung „Kamera bewegt“', schluss.moved === true && said.some((t) => /Camera moved/.test(t)), JSON.stringify(said));
  ende(errs);
})();
