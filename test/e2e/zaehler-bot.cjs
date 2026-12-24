const { chromium } = require('playwright');
const { ok, ende, fehlerVon } = require('./pruefer.cjs')();
(async () => {
  const dir = process.argv[2];
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 1180, height: 900 } })).newPage();
  const errs = fehlerVon(p);
  await p.addInitScript(() => {
    window.__said = [];
    window.speechSynthesis.speak = (u) => window.__said.push(u.text);
    if (!localStorage.getItem('dartcam.settings')) localStorage.setItem('dartcam.settings', JSON.stringify({ speech: true, commitDelay: false }));
  });
  await p.goto('http://localhost:8080/');
  // 1) Spieler anlegen
  await p.click('#btn-home-players');
  for (const n of ['Moritz', 'Anna', 'Moritz']) { await p.fill('#pl-new', n); await p.click('#pl-create'); }
  ok('Doppelter Name wird abgelehnt', /gibt es schon/.test(await p.textContent('#pl-error')));
  const liste = (await p.$$eval('#pl-table td:first-child', (t) => t.map((x) => x.textContent.trim()))).join(', ');
  ok('Spielerliste', liste === 'Anna, Moritz', liste);
  await p.click('#dlg-players button[value=cancel]');
  // 2) Neues Spiel: Moritz gegen Profi-Bot, Ausbullen
  await p.click('#btn-new-game');
  await p.$$eval('#ng-participants [data-ng=del]', () => {});
  while (await p.$('#ng-participants [data-ng=del]')) await p.click('#ng-participants [data-ng=del]');
  await p.selectOption('#ng-profile', { label: 'Moritz' }); await p.click('#ng-add-profile');
  await p.selectOption('#ng-bot', '6'); await p.click('#ng-add-bot');
  await p.selectOption('#form-newgame select[name=startScore]', '101');
  await p.selectOption('#form-newgame select[name=starter]', 'bull');
  const teil = (await p.textContent('#ng-participants')).replace(/\s+/g, ' ').replace(/↑|↓|✕/g, '').trim();
  ok('Teilnehmer: Moritz und der Bot', /^1\. Moritz.*2\. Bot \(Profi\)/.test(teil), teil);
  await p.screenshot({ path: dir + '/newgame.png' });
  await p.click('#ng-start');
  await p.waitForTimeout(300);
  ok('Ausbullen: Moritz zuerst', /Runde 1: Moritz wirft/.test(await p.textContent('#bulloff-status')));
  // Moritz tippt seinen Dart an: 30/20 mm → 36,1 mm neben der Mitte
  const box = await p.locator('#board svg').boundingBox();
  const tap = (x, y) => p.mouse.click(box.x + box.width * (x + 205) / 410, box.y + box.height * (y + 205) / 410);
  await tap(30, 20);
  await p.waitForTimeout(1800);
  const bull = { status: await p.textContent('#bulloff-status'), list: (await p.textContent('#bulloff-list')).replace(/\s+/g, ' ') };
  const [mMoritz, mBot] = [...bull.list.matchAll(/([\d.]+) mm/g)].map((x) => Number(x[1]));
  ok('Getippter Abstand stimmt (36,1 mm ± 1,5)', Math.abs(mMoritz - 36.1) <= 1.5, bull.list);
  ok('Der Nähere beginnt', new RegExp(`${mMoritz < mBot ? 'Moritz' : 'Bot \\(Profi\\)'} beginnt`).test(bull.status), bull.status);
  await p.screenshot({ path: dir + '/bulloff.png' });
  await p.waitForTimeout(3000);
  const st = () => p.evaluate(() => { const m = window.dartcam.master; const g = m.game; return { phase: m.phase, first: g.config.firstPlayer, namen: g.config.players, cur: g.state.current, scores: g.state.players.map((x) => x.score), fin: g.state.finished, turns: g.state.turns.length }; });
  const start = await st();
  ok('Spiel startet mit dem Gewinner des Ausbullens', start.phase === 'game' && start.first === 0 && start.namen[0] === (mMoritz < mBot ? 'Moritz' : 'Bot (Profi)'), JSON.stringify(start));
  const ich = start.namen.indexOf('Moritz'); // der Gewinner steht vorne, Moritz also mal links, mal rechts
  // 3) spielen: Moritz trägt Summen ein, Bot wirft selbst
  let guard = 0;
  while (!(await st()).fin && guard++ < 60) {
    const s = await st();
    if (s.cur === ich) {
      await p.click('#btn-keypad');
      await p.click('#keypad-mode [data-kmode=total]');
      const rest = s.scores[ich];
      const val = rest <= 40 && rest % 2 === 0 ? rest : 26;
      for (const ch of String(val)) await p.click(`#numpad button[value="${ch}"]`);
      await p.click('#numpad button[value=OK]');
      if (await p.isVisible('#checkout-darts')) { await p.click('#checkout-darts [data-darts]'); }
      await p.waitForTimeout(150);
      const s2 = await st();
      if (!s2.fin && s2.cur === ich) await p.click('#btn-next');
    }
    await p.waitForTimeout(1300);
  }
  const end = await st();
  ok('101 zu Ende gespielt: genau ein Spieler steht auf 0', end.fin && end.scores.filter((x) => x === 0).length === 1, JSON.stringify(end));
  const sieger = end.scores[ich] === 0 ? 'Moritz' : 'Bot (Profi)';
  const stat = (await p.textContent('#match-stats')).replace(/\s+/g, ' ');
  ok('Statistik mit Average und Checkout', /Average[\d.]+/.test(stat) && /Checkout-%/.test(stat), stat);
  await p.evaluate(() => window.scrollTo(0, 0));
  await p.screenshot({ path: dir + '/endstats.png' });
  await p.click('#btn-players');
  await p.locator('#pl-table tr', { hasText: 'Moritz' }).locator('[data-pl=show]').click();
  const profil = (await p.textContent('#pl-detail')).replace(/\s+/g, ' ');
  ok('Profil Moritz zählt das Spiel', new RegExp(`Moritz.*Spiele 1 · Siege ${sieger === 'Moritz' ? 1 : 0}`).test(profil), profil);
  const verlauf = (await p.textContent('#pl-history')).replace(/\s+/g, ' ');
  ok('Verlauf nennt 101 und den Sieger', /101 DO/.test(verlauf) && verlauf.trim().endsWith(sieger), verlauf);
  await p.screenshot({ path: dir + '/players.png' });
  const said = await p.evaluate(() => window.__said);
  ok('Ansagen: Abstände, Beginner, Punkte', said.some((t) => /millimetres/.test(t)) && said.some((t) => /to throw first/.test(t)) && said.some((t) => /^\d+$/.test(t)), JSON.stringify(said.slice(0, 12)));
  await b.close(); ende(errs);
})();
