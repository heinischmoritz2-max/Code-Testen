// Tastenfeld im Spielbildschirm: Double, Triple, 25 (Single-Bull), Bull (50), Korrektur, Ein-/Ausblenden.
const { chromium } = require('playwright');
(async () => {
  const dir = process.argv[2] || '.';
  const b = await chromium.launch();
  let fails = 0;
  const check = (name, ok, info = '') => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${info ? ' – ' + info : ''}`); if (!ok) fails++; };
  const p = await (await b.newContext({ viewport: { width: 820, height: 1180 } })).newPage();
  p.on('pageerror', (e) => { console.log('pageerror', e.message); fails++; });
  await p.addInitScript(() => {
    if (!localStorage.getItem('dartcam.settings')) localStorage.setItem('dartcam.settings', JSON.stringify({ speech: false, commitDelay: false }));
  });
  await p.goto('http://localhost:8080/#master'); await p.waitForTimeout(500);
  const key = (k) => p.click(`#dart-pad [data-key="${k}"]`);
  const st = () => p.evaluate(() => { const g = window.dartcam.master.game; return { cur: g.state.current, scores: g.state.players.map((x) => x.score), darts: window.dartcam.master.summary().turn.darts.map((d) => d.name) }; });
  check('Tastenfeld sichtbar', await p.isVisible('#dart-pad [data-key="T"]'));
  const start = (await st()).scores[0];
  await key('T');
  check('Triple markiert, Tasten zeigen T20', (await p.textContent('#dart-pad [data-key="20"]')) === 'T20');
  await key('20'); await key('T'); await key('19');
  let s = await st();
  check('T20 T19', s.darts.join(' ') === 'T20 T19', s.darts.join(' '));
  check('nach dem Dart wieder Single', (await p.textContent('#dart-pad [data-key="20"]')) === '20');
  // Dart 2 korrigieren: antippen, dann T20
  await p.click('#turn-darts .dart-box[data-i="1"]'); await key('T'); await key('20');
  s = await st();
  check('Korrektur T19 → T20', s.darts.join(' ') === 'T20 T20', s.darts.join(' '));
  await key('T'); await key('20');
  s = await st();
  check('180 gewertet, Spieler 2 dran', s.scores[0] === start - 180 && s.cur === 1, JSON.stringify(s));
  // Spieler 2: 25, Bull, Double+25 (= Bull)
  await key('25'); await key('B');
  s = await st();
  check('25 Bull', s.darts.join(' ') === '25 Bull', s.darts.join(' '));
  check('Zwischensumme 75', (await p.textContent('#turn-total')).trim() === '75');
  await p.screenshot({ path: dir + '/tastenfeld-hochkant.png' });
  await key('D'); await key('25');
  s = await st();
  check('Double+25 = Bull, Summe 125', s.scores[1] === start - 125 && s.cur === 0, JSON.stringify(s));
  // Triple-Bull wird abgelehnt
  await key('T'); await key('B'); await p.waitForTimeout(100);
  s = await st();
  check('Triple-Bull abgelehnt', s.darts.length === 0 && /Triple-Bull/.test(await p.textContent('.toast')));
  await key('T'); // zurück auf Single
  await key('D'); await key('16'); await key('0');
  s = await st();
  check('D16 Miss', s.darts.join(' ') === 'D16 Miss', s.darts.join(' '));
  const dots = () => p.locator('#board .b-hit').count();
  check('Eingetippter Miss: kein Punkt auf der Scheibe (früher auf der Zahl 20)', await dots() === 1, `${await dots()}`);
  await p.click('#btn-undo');
  await p.locator('#board svg').click({ position: await p.locator('#board svg').evaluate((e) => ({ x: e.clientWidth * (0.5 + 180 / 410), y: e.clientHeight / 2 })) });
  s = await st();
  check('Neben die Scheibe getippt: Miss mit Punkt an dieser Stelle', s.darts.join(' ') === 'D16 Miss' && await dots() === 2, `${s.darts.join(' ')}, ${await dots()} Punkte`);
  check('Spielstand', JSON.stringify(s.scores) === JSON.stringify([start - 180 - 32, start - 125]), JSON.stringify(s.scores));
  // Ausblenden bleibt nach Neuladen gemerkt
  await p.click('#dart-pad-wrap > summary'); await p.waitForTimeout(150);
  await p.reload(); await p.waitForTimeout(500);
  check('ausgeblendet gemerkt', !(await p.isVisible('#dart-pad [data-key="T"]')));
  await p.click('#dart-pad-wrap > summary');
  check('wieder eingeblendet', await p.isVisible('#dart-pad [data-key="T"]'));
  // Dialog: gleiche Regeln
  await p.click('#btn-keypad');
  await p.click('#keypad-mode [data-kmode="dart"]').catch(() => {});
  const labels = await p.$$eval('#keys button.wide', (x) => x.map((e) => e.textContent));
  check('Dialog: Beschriftung', labels.join('|') === '25 (Single-Bull)|Bull (50)|Daneben', labels.join('|'));
  await p.click('#dlg-keypad button[value=cancel]');
  await p.setViewportSize({ width: 1180, height: 820 }); await p.waitForTimeout(200);
  await p.screenshot({ path: dir + '/tastenfeld-quer.png' });
  console.log(fails ? `${fails} Fehler` : 'alles OK');
  await b.close();
  process.exit(fails ? 1 : 0);
})();
