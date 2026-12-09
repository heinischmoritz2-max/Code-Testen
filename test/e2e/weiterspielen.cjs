// Nach dem Match weiterspielen: Legs vorher einstellen, Start erst mit „Weiter“, Beginner wechselt, Gesamtstand.
const { chromium } = require('playwright');
(async () => {
  const dir = process.argv[2] || '.';
  const b = await chromium.launch();
  let fails = 0;
  const check = (name, ok, info = '') => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${info ? ' – ' + info : ''}`); if (!ok) fails++; };
  const p = await (await b.newContext({ viewport: { width: 820, height: 1180 } })).newPage();
  p.on('pageerror', (e) => { console.log('pageerror', e.message); fails++; });
  await p.addInitScript(() => {
    if (!localStorage.getItem('dartcam.settings')) {
      localStorage.setItem('dartcam.settings', JSON.stringify({ speech: false, commitDelay: false,
        game: { startScore: 101, outMode: 'single', inMode: 'single', legsToWin: 1, players: ['Anna', 'Ben'], participants: [{ name: 'Anna' }, { name: 'Ben' }], starter: 'order' } }));
    }
  });
  await p.goto('http://localhost:8080/#master'); await p.waitForTimeout(500);
  const key = (k) => p.click(`#dart-pad [data-key="${k}"]`);
  const st = () => p.evaluate(() => { const m = window.dartcam.master; const g = m.game; return { fin: g.state.finished, legOver: g.state.legOver, cur: g.state.current, first: g.config.firstPlayer, legsToWin: g.config.legsToWin, scores: g.state.players.map((x) => x.score), legs: g.state.players.map((x) => x.legs), series: m.series }; });
  const finish = async () => { await key('T'); await key('20'); await key('D'); await key('20'); await key('1'); };
  const miss3 = async () => { await key('0'); await key('0'); await key('0'); };

  // Match 1: Anna beginnt und checkt 101
  await finish();
  let s = await st();
  check('Match 1 beendet', s.fin, JSON.stringify(s));
  check('Weiter-spielen-Bereich sichtbar', await p.isVisible('#rematch'));
  check('Knopf heißt „Weiter spielen ›“', (await p.textContent('#btn-next')).trim() === 'Weiter spielen ›');
  check('Legs vorbelegt mit 1', (await p.textContent('#rematch-legs')).trim() === '1');
  check('nächster Beginner Ben', /Es beginnt: Ben/.test(await p.textContent('#rematch')));
  await p.waitForTimeout(2500);
  check('startet NICHT von selbst', (await st()).fin);
  await p.click('[data-rlegs="1"]'); await p.click('[data-rlegs="1"]');
  check('Legs auf 3 gestellt', (await p.textContent('#rematch-legs')).trim() === '3');
  check('Hinweis Best of 5', /zuerst 3 Legs gewinnt \(höchstens 5 Legs\)/.test(await p.textContent('#rematch')));
  await p.click('[data-rlegs="-1"]'); await p.click('[data-rlegs="1"]');
  check('nach −/+ wieder 3', (await p.textContent('#rematch-legs')).trim() === '3');
  await p.screenshot({ path: dir + '/weiterspielen.png', fullPage: true });
  await p.click('#btn-rematch'); await p.waitForTimeout(300);
  s = await st();
  check('Match 2: First to 3, Ben beginnt, 101/101', !s.fin && s.legsToWin === 3 && s.cur === 1 && s.scores.join() === '101,101', JSON.stringify(s));
  check('Bereich weg, Knopf wieder „Weiter ›“', !(await p.isVisible('#rematch')) && (await p.textContent('#btn-next')).trim() === 'Weiter ›');
  check('Liga-Anzeige First to 3', /Leg 1/.test(await p.textContent('#leg-label')));

  // Neuladen mitten im Match: Gesamtstand bleibt
  await p.reload(); await p.waitForTimeout(600);
  s = await st();
  check('nach Neuladen: Gesamtstand gemerkt', JSON.stringify(s.series) === '[1,0]', JSON.stringify(s.series));

  // Ben gewinnt 3 Legs (Anna wirft daneben)
  for (let i = 0; i < 12 && !(await st()).fin; i++) {
    s = await st();
    if (s.legOver) { await p.click('#btn-next'); continue; }
    if (s.cur === 1) await finish(); else await miss3();
  }
  s = await st();
  check('Match 2 an Ben 3:0', s.fin && s.legs.join() === '0,3', JSON.stringify(s));
  check('Gesamtstand Anna 1 · Ben 1', /Gesamtstand: Anna 1 · Ben 1/.test(await p.textContent('#rematch')), await p.textContent('#rematch'));
  check('Legs vorbelegt mit 3', (await p.textContent('#rematch-legs')).trim() === '3');
  check('nächster Beginner Anna', /Es beginnt: Anna/.test(await p.textContent('#rematch')));
  // Diesmal der große Weiter-Knopf
  await p.click('#btn-next'); await p.waitForTimeout(300);
  s = await st();
  check('Match 3 über Weiter-Knopf: First to 3, Anna beginnt', !s.fin && s.legsToWin === 3 && s.cur === 0 && JSON.stringify(s.series) === '[1,1]', JSON.stringify(s));
  // Neues Spiel über den Dialog setzt den Gesamtstand zurück
  await p.click('#btn-new-game'); await p.click('#ng-start'); await p.waitForTimeout(300);
  check('Neues Spiel: Gesamtstand zurückgesetzt', (await st()).series == null);
  console.log(fails ? `${fails} Fehler` : 'alles OK');
  await b.close();
  process.exit(fails ? 1 : 0);
})();
