const { chromium } = require('playwright');
(async () => {
  const dir = process.argv[2];
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 1180, height: 900 } })).newPage();
  p.on('pageerror', (e) => console.log('pageerror', e.message));
  await p.addInitScript(() => {
    window.__said = [];
    window.speechSynthesis.speak = (u) => window.__said.push(u.text);
    if (!localStorage.getItem('dartcam.settings')) localStorage.setItem('dartcam.settings', JSON.stringify({ speech: true, commitDelay: false }));
  });
  await p.goto('http://localhost:8080/');
  // 1) Spieler anlegen
  await p.click('#btn-home-players');
  for (const n of ['Moritz', 'Anna', 'Moritz']) { await p.fill('#pl-new', n); await p.click('#pl-create'); }
  console.log('Fehlermeldung bei Duplikat:', await p.textContent('#pl-error'));
  console.log('Spielerliste:', (await p.$$eval('#pl-table td:first-child', (t) => t.map((x) => x.textContent.trim()))).join(', '));
  await p.click('#dlg-players button[value=cancel]');
  // 2) Neues Spiel: Moritz gegen Profi-Bot, Ausbullen
  await p.click('#btn-new-game');
  await p.$$eval('#ng-participants [data-ng=del]', () => {});
  while (await p.$('#ng-participants [data-ng=del]')) await p.click('#ng-participants [data-ng=del]');
  await p.selectOption('#ng-profile', { label: 'Moritz' }); await p.click('#ng-add-profile');
  await p.selectOption('#ng-bot', '6'); await p.click('#ng-add-bot');
  await p.selectOption('#form-newgame select[name=startScore]', '101');
  await p.selectOption('#form-newgame select[name=starter]', 'bull');
  console.log('Teilnehmer:', (await p.textContent('#ng-participants')).replace(/\s+/g, ' ').replace(/↑|↓|✕/g, '').trim());
  await p.screenshot({ path: dir + '/newgame.png' });
  await p.click('#ng-start');
  await p.waitForTimeout(300);
  console.log('Ausbullen:', await p.textContent('#bulloff-status'));
  // Moritz tippt seinen Dart an: 4 mm neben der Mitte
  const box = await p.locator('#board svg').boundingBox();
  const tap = (x, y) => p.mouse.click(box.x + box.width * (x + 205) / 410, box.y + box.height * (y + 205) / 410);
  await tap(30, 20);
  await p.waitForTimeout(1800);
  console.log('nach Bot-Wurf:', await p.textContent('#bulloff-status'), '|', (await p.textContent('#bulloff-list')).replace(/\s+/g, ' '));
  await p.screenshot({ path: dir + '/bulloff.png' });
  await p.waitForTimeout(3000);
  const st = () => p.evaluate(() => { const m = window.dartcam.master; const g = m.game; return { phase: m.phase, first: g.config.firstPlayer, cur: g.state.current, scores: g.state.players.map((x) => x.score), fin: g.state.finished, turns: g.state.turns.length }; });
  console.log('Spielstart:', JSON.stringify(await st()));
  // 3) spielen: Moritz trägt Summen ein, Bot wirft selbst
  let guard = 0;
  while (!(await st()).fin && guard++ < 60) {
    const s = await st();
    if (s.cur === 0) {
      await p.click('#btn-keypad');
      await p.click('#keypad-mode [data-kmode=total]');
      const rest = s.scores[0];
      const val = rest <= 40 && rest % 2 === 0 ? rest : 26;
      for (const ch of String(val)) await p.click(`#numpad button[value="${ch}"]`);
      await p.click('#numpad button[value=OK]');
      if (await p.isVisible('#checkout-darts')) { await p.click('#checkout-darts [data-darts]'); }
      await p.waitForTimeout(150);
      const s2 = await st();
      if (!s2.fin && s2.cur === 0) await p.click('#btn-next');
    }
    await p.waitForTimeout(1300);
  }
  const end = await st();
  console.log('Ende:', JSON.stringify(end));
  console.log('Statistik:', (await p.textContent('#match-stats')).replace(/\s+/g, ' ').slice(0, 300));
  await p.evaluate(() => window.scrollTo(0, 0));
  await p.screenshot({ path: dir + '/endstats.png' });
  await p.click('#btn-players');
  await p.click('#pl-table [data-pl=show]');
  console.log('Profil:', (await p.textContent('#pl-detail')).replace(/\s+/g, ' ').slice(0, 260));
  console.log('Verlauf:', (await p.textContent('#pl-history')).replace(/\s+/g, ' ').slice(0, 200));
  await p.screenshot({ path: dir + '/players.png' });
  console.log('Ansagen (Auswahl):', JSON.stringify((await p.evaluate(() => window.__said)).slice(0, 12)));
  await b.close();
})();
