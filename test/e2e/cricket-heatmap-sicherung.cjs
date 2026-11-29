const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1180, height: 1000 }, acceptDownloads: true });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('pageerror', e.message));
  await p.addInitScript(() => { window.__said = []; window.speechSynthesis.speak = (u) => window.__said.push(u.text); if (!localStorage.getItem('dartcam.settings')) localStorage.setItem('dartcam.settings', JSON.stringify({ commitDelay: false })); });
  await p.goto('http://localhost:8080/#master'); await p.waitForTimeout(400);
  await p.evaluate(() => window.dartcam.master.playerStore.create('Moritz'));
  // ---- Cricket über den Dialog: Moritz gegen Bot (Hobby)
  await p.click('#btn-new-game');
  while (await p.$('#ng-participants [data-ng=del]')) await p.click('#ng-participants [data-ng=del]');
  await p.selectOption('#ng-profile', { label: 'Moritz' }); await p.click('#ng-add-profile');
  await p.selectOption('#ng-bot', '2'); await p.click('#ng-add-bot');
  await p.selectOption('#form-newgame select[name=mode]', 'cricket');
  console.log('Cricket-Felder sichtbar:', await p.isVisible('#ng-cricket'), '| X01 versteckt:', await p.isHidden('#ng-x01'));
  await p.selectOption('#form-newgame select[name=starter]', 'order');
  await p.click('#ng-start'); await p.waitForTimeout(300);
  console.log('Kopf:', await p.textContent('#leg-label'), '|', await p.textContent('#checkout'));
  const box = await p.locator('#board svg').boundingBox();
  const SEG = [20,1,18,4,13,6,10,15,2,17,3,19,7,16,8,11,14,9,12,5];
  const tapAt = async (x, y) => {
    // Position jedes Mal neu bestimmen – Klicks auf Knöpfe scrollen die Seite
    await p.locator('#board svg').scrollIntoViewIfNeeded();
    const bb = await p.locator('#board svg').boundingBox();
    await p.mouse.click(bb.x + bb.width * (x + 205) / 410, bb.y + bb.height * (y + 205) / 410);
  };
  const tapTriple = (n, jx = 0, jy = 0) => { const a = SEG.indexOf(n) * 18 * Math.PI / 180; return tapAt(Math.sin(a) * 103 + jx, -Math.cos(a) * 103 + jy); };
  // Moritz: T20, T20 (60 Punkte), S20 – mit leichter Streuung links unten
  await tapTriple(20, -3, 2); await tapTriple(20, -4, 3);
  const a = SEG.indexOf(20) * 18 * Math.PI / 180; await tapAt(-5, -125);
  await p.waitForTimeout(200);
  console.log('Aufnahme:', (await p.textContent('#turn-darts')).replace(/\s+/g, ' '), '| Marks:', await p.textContent('#turn-total'));
  console.log('Tafel:', (await p.textContent('#cricket-board')).replace(/\s+/g, ' '));
  console.log('Box:', (await p.textContent('#avg-grid')).replace(/\s+/g, ' '), '| MPR groß:', await p.textContent('#avg-match'));
  await p.evaluate(() => window.scrollTo(0, 0));
  await p.screenshot({ path: require('path').join(process.argv[2] || require('os').tmpdir(), 'cricket.png') });
  // Spiel zu Ende bringen: Moritz trifft Triples auf seine offenen Felder
  let guard = 0;
  while (!(await p.evaluate(() => window.dartcam.master.game.state.finished)) && guard++ < 1200) {
    const s = await p.evaluate(() => { const g = window.dartcam.master.game; return { cur: g.state.current, complete: g.state.turn.complete, open: g.openNumbers(0), opp: g.openNumbers(1) }; });
    if (s.cur === 0) {
      if (s.complete) await p.click('#btn-next');
      else {
        const n = s.open[0] ?? s.opp.find((x) => !s.open.includes(x)) ?? 20;
        if (n === 25) await tapAt(1, 1); else await tapTriple(n, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4);
      }
    }
    await p.waitForTimeout(220);
  }
  console.log('Ende:', await p.textContent('#message'));
  console.log('Statistik:', (await p.textContent('#match-stats')).replace(/\s+/g, ' '));
  console.log('Ansagen:', JSON.stringify((await p.evaluate(() => window.__said)).filter((t) => /Mark|Leg|Spiel/.test(t)).slice(0, 6)));
  // ---- Heatmap im Spiel und im Profil
  await p.evaluate(() => window.scrollTo(0, 0));
  await p.click('#btn-heat-game');
  console.log('Heatmap (Spiel):', (await p.textContent('#heat-stats')).replace(/\s+/g, ' ').slice(0, 160));
  await p.screenshot({ path: require('path').join(process.argv[2] || require('os').tmpdir(), 'heat.png') });
  await p.click('#dlg-heat button[value=cancel]');
  await p.click('#btn-players');
  await p.click('#pl-table [data-pl=show]');
  console.log('Profil:', (await p.textContent('#pl-detail')).replace(/\s+/g, ' ').match(/Cricket:[^·]*·[^·]*·[^T]*|Treffer-Heatmap: \d+ Darts/g));
  await p.click('#pl-detail [data-pl=heat]');
  console.log('Heatmap (Profil):', (await p.textContent('#heat-stats')).replace(/\s+/g, ' ').slice(0, 60));
  await p.click('#dlg-heat button[value=cancel]');
  // ---- Sicherung speichern
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#dlg-players [data-backup=save]')]);
  const file = process.argv[2] + '/backup.json';
  await dl.saveAs(file);
  console.log('Sicherungsdatei:', dl.suggestedFilename());
  // Daten löschen und Sicherung zurückspielen (Zusammenführen)
  await p.evaluate(() => { localStorage.removeItem('dartcam.players'); });
  await p.reload(); await p.waitForTimeout(400);
  console.log('nach Löschen:', await p.evaluate(() => window.dartcam.master.playerStore.list().length), 'Spieler');
  await p.setInputFiles('#backup-file', file);
  await p.waitForSelector('#dlg-restore[open]');
  console.log('Vorschau:', (await p.textContent('#restore-summary')).replace(/\s+/g, ' '));
  await Promise.all([p.waitForEvent('load'), p.click('#dlg-restore button[value=merge]')]);
  await p.waitForTimeout(400);
  const after = await p.evaluate(() => { const ps = window.dartcam.master.playerStore; const m = ps.list()[0]; return { players: ps.list().map((x) => x.name), throws: ps.throws(m.id).length, history: ps.history.length, cricket: ps.summary(m.id).cricketMatches }; });
  console.log('nach Laden:', JSON.stringify(after));
  await p.setInputFiles('#backup-file', { name: 'kaputt.json', mimeType: 'application/json', buffer: Buffer.from('{"x":1}') });
  await p.waitForTimeout(300);
  console.log('ungültige Datei:', await p.textContent('#toast'));
  await b.close();
})();
