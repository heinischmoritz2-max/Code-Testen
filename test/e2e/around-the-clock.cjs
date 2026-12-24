const { chromium, devices } = require('playwright');
const { ok, ende, fehlerVon } = require('./pruefer.cjs')();
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 1180, height: 1000 } })).newPage();
  const errs = fehlerVon(p);
  await p.addInitScript(() => { window.__said = []; window.speechSynthesis.speak = (u) => window.__said.push(u.text); localStorage.setItem('dartcam.settings', JSON.stringify({ commitDelay: false })); });
  await p.goto('http://localhost:8080/#master'); await p.waitForTimeout(400);
  await p.evaluate(() => window.dartcam.master.playerStore.create('Moritz'));
  // Dialog: Around the Clock, Moritz + Bot (Profi), mit Bull, Reihenfolge
  await p.click('#btn-new-game');
  while (await p.$('#ng-participants [data-ng=del]')) await p.click('#ng-participants [data-ng=del]');
  await p.selectOption('#ng-profile', { label: 'Moritz' }); await p.click('#ng-add-profile');
  await p.selectOption('#ng-bot', '6'); await p.click('#ng-add-bot');
  await p.selectOption('#form-newgame select[name=mode]', 'atc');
  ok('Dialog: X01-Felder versteckt, Around-the-Clock-Felder sichtbar', await p.isHidden('#ng-x01') && await p.isVisible('#ng-atc'));
  await p.check('#form-newgame input[name=atcBull]');
  await p.selectOption('#form-newgame select[name=starter]', 'order');
  await p.screenshot({ path: require('path').join(process.argv[2] || require('os').tmpdir(), 'atc-dialog.png') });
  await p.click('#ng-start'); await p.waitForTimeout(300);
  const kopf = `${await p.textContent('#leg-label')} | ${await p.textContent('#checkout')}`;
  ok('Kopfzeile und erstes Ziel', /Around the Clock.*mit Bull.*\| Ziel: 1$/.test(kopf), kopf);
  const box = await p.locator('#board svg').boundingBox();
  const tap = async (n) => { // Mitte des äußeren Singles von Feld n antippen
    const SEG = [20,1,18,4,13,6,10,15,2,17,3,19,7,16,8,11,14,9,12,5]; const a = SEG.indexOf(n) * 18 * Math.PI / 180;
    const x = Math.sin(a) * 135, y = -Math.cos(a) * 135;
    await p.mouse.click(box.x + box.width * (x + 205) / 410, box.y + box.height * (y + 205) / 410);
  };
  // Moritz: 1 Treffer, daneben, 2 Treffer
  await tap(1); await tap(5); await tap(2);
  await p.waitForTimeout(200);
  console.log('Aufnahme:', (await p.textContent('#turn-darts')).replace(/\s+/g, ' '), '| Felder:', await p.textContent('#turn-total'));
  const karte = (await p.textContent('.player')).replace(/\s+/g, ' ').trim();
  ok('1 getroffen, daneben, 2 getroffen → Ziel 3, 66,7 %, 3 Darts', /Ziel 3/.test(karte) && /66\.7 %/.test(karte) && /Darts 3/.test(karte), karte);
  console.log('Box:', (await p.textContent('#avg-box')).replace(/\s+/g, ' ').trim());
  await p.evaluate(() => window.scrollTo(0, 0));
  await p.screenshot({ path: require('path').join(process.argv[2] || require('os').tmpdir(), 'atc-game.png') });
  // Summen-Eingabe ist hier gesperrt
  await p.click('#btn-next'); await p.waitForTimeout(100);
  // Bot spielt, Moritz trifft immer sein Ziel
  let guard = 0;
  while (!(await p.evaluate(() => window.dartcam.master.game.state.finished)) && guard++ < 200) {
    const s = await p.evaluate(() => { const g = window.dartcam.master.game; return { cur: g.state.current, t: g.targetOf(0), complete: g.state.turn.complete }; });
    if (s.cur === 0) {
      if (s.complete) await p.click('#btn-next');
      else if (s.t === 25) await p.evaluate(() => window.dartcam.master.addDart({ number: 25, multiplier: 2, score: 50, name: 'Bull' }, { source: 'manual' }));
      else await tap(s.t);
    }
    await p.waitForTimeout(250);
  }
  const end = await p.evaluate(() => { const g = window.dartcam.master.game; return { finished: g.state.finished, wi: g.state.winner, winner: g.state.players[g.state.winner]?.name, darts: g.state.players.map((x) => x.darts), offen: g.targetOf(g.state.winner) }; });
  ok('Spiel zu Ende, Sieger hat mindestens 21 Darts für 20 Felder + Bull gebraucht', end.finished && ['Moritz', 'Bot (Profi)'].includes(end.winner) && end.darts[end.wi] >= 21, JSON.stringify(end));
  const stat = (await p.textContent('#match-stats')).replace(/\s+/g, ' ');
  ok('Statistik zeigt dieselben Darts', stat.includes(`Darts${end.darts.join('')}`), stat);
  const said = (await p.evaluate(() => window.__said)).filter((t) => t.trim());
  ok('Es gab Ansagen', said.length > 3, JSON.stringify(said.slice(0, 6)));
  await p.click('#btn-players');
  await p.click('#pl-table [data-pl=show]');
  const profil = (await p.textContent('#pl-detail')).replace(/\s+/g, ' ').split('Around')[1] || '';
  ok('Profil zählt das Spiel', new RegExp(`Spiele 1 · Siege ${end.wi === 0 ? 1 : 0}`).test(profil), profil);
  const verlauf = (await p.textContent('#pl-history')).replace(/\s+/g, ' ');
  ok('Verlauf nennt Spielart und Sieger', verlauf.includes('Around the Clock + Bull') && verlauf.trim().endsWith(end.winner), verlauf.slice(60, 200));
  await b.close();
  const b2 = await chromium.launch();
  const q = await (await b2.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1 })).newPage();
  const errsQ = fehlerVon(q);
  await q.goto('http://localhost:8080/#master'); await q.waitForTimeout(300);
  await q.evaluate(() => window.dartcam.master.startMatch({ mode: 'atc', legsToWin: 1, atcHit: 'double' }, [{ name: 'Moritz' }, { name: 'Anna' }], 'order'));
  await q.waitForTimeout(200);
  const breite = await q.evaluate(() => document.documentElement.scrollWidth);
  ok('iPhone: kein seitliches Scrollen', breite === 390, `${breite} px`);
  await q.screenshot({ path: require('path').join(process.argv[2] || require('os').tmpdir(), 'atc-phone.png') });
  await b2.close();
  ende(errs, errsQ);
})();
