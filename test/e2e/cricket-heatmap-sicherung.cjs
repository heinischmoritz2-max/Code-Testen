const { chromium } = require('playwright');
const { ok, ende, fehlerVon } = require('./pruefer.cjs')();
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1180, height: 1000 }, acceptDownloads: true });
  const p = await ctx.newPage();
  const errs = fehlerVon(p);
  await p.addInitScript(() => { window.__said = []; window.speechSynthesis.speak = (u) => window.__said.push(u.text); if (!localStorage.getItem('dartcam.settings')) localStorage.setItem('dartcam.settings', JSON.stringify({ commitDelay: false })); });
  await p.goto('http://localhost:8080/#master'); await p.waitForTimeout(400);
  await p.evaluate(() => window.dartcam.master.playerStore.create('Moritz'));
  // ---- Cricket über den Dialog: Moritz gegen Bot (Hobby)
  await p.click('#btn-new-game');
  while (await p.$('#ng-participants [data-ng=del]')) await p.click('#ng-participants [data-ng=del]');
  await p.selectOption('#ng-profile', { label: 'Moritz' }); await p.click('#ng-add-profile');
  await p.selectOption('#ng-bot', '2'); await p.click('#ng-add-bot');
  await p.selectOption('#form-newgame select[name=mode]', 'cricket');
  ok('Dialog: Cricket-Felder sichtbar, X01 versteckt', await p.isVisible('#ng-cricket') && await p.isHidden('#ng-x01'));
  await p.selectOption('#form-newgame select[name=starter]', 'order');
  await p.click('#ng-start'); await p.waitForTimeout(300);
  const kopf = `${await p.textContent('#leg-label')} | ${await p.textContent('#checkout')}`;
  ok('Kopfzeile und offene Felder', /Cricket · Standard.*Offen: 20, 19, 18, 17, 16, 15, Bull/.test(kopf), kopf);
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
  const tafel = (await p.textContent('#cricket-board')).replace(/\s+/g, ' ');
  ok('T20, T20, S20 → 20 zu, 80 Punkte', /20⊗/.test(tafel) && /Punkte800/.test(tafel), tafel);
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
  const ergebnis = await p.evaluate(() => { const s = window.dartcam.master.game.state; return { fin: s.finished, sieger: s.players[s.winner]?.name, darts: s.players.map((x) => x.darts) }; });
  ok('Moritz gewinnt mit lauter Triples', ergebnis.fin && ergebnis.sieger === 'Moritz' && /Moritz gewinnt das Spiel/.test(await p.textContent('#message')), JSON.stringify(ergebnis));
  const stat = (await p.textContent('#match-stats')).replace(/\s+/g, ' ');
  ok('Statistik mit MPR und denselben Darts', /MPR \(Marks pro Aufnahme\)[\d.]+/.test(stat) && stat.includes(`Darts${ergebnis.darts.join('')}`), stat);
  const said = (await p.evaluate(() => window.__said)).filter((t) => t.trim());
  ok('Es gab Ansagen', said.length > 3, JSON.stringify(said.slice(0, 6)));
  // ---- Heatmap im Spiel und im Profil
  await p.evaluate(() => window.scrollTo(0, 0));
  await p.click('#btn-heat-game');
  const heat = (await p.textContent('#heat-stats')).replace(/\s+/g, ' ');
  ok('Heatmap im Spiel zählt alle Darts von Moritz', heat.includes(`${ergebnis.darts[0]} Darts mit Position`), heat);
  await p.screenshot({ path: require('path').join(process.argv[2] || require('os').tmpdir(), 'heat.png') });
  await p.click('#dlg-heat button[value=cancel]');
  await p.click('#btn-players');
  await p.click('#pl-table [data-pl=show]');
  const profil = (await p.textContent('#pl-detail')).replace(/\s+/g, ' ');
  ok('Profil: Cricket-Sieg und Heatmap', /Cricket: Spiele 1 · Siege 1 · MPR [\d.]+/.test(profil) && profil.includes(`Treffer-Heatmap: ${ergebnis.darts[0]} Darts`), profil.slice(-260));
  await p.click('#pl-detail [data-pl=heat]');
  ok('Heatmap im Profil gleich', (await p.textContent('#heat-stats')).replace(/\s+/g, ' ').includes(`${ergebnis.darts[0]} Darts mit Position`));
  await p.click('#dlg-heat button[value=cancel]');
  // ---- Sicherung speichern
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#dlg-players [data-backup=save]')]);
  const file = require('path').join(process.argv[2] || require('os').tmpdir(), 'backup.json');
  await dl.saveAs(file);
  ok('Sicherungsdatei mit Datum', /^dartkamm-sicherung-\d{4}-\d\d-\d\d\.json$/.test(dl.suggestedFilename()), dl.suggestedFilename());
  // Daten löschen und Sicherung zurückspielen (Zusammenführen)
  await p.evaluate(() => { localStorage.removeItem('dartcam.players'); });
  await p.reload(); await p.waitForTimeout(400);
  ok('Spieler gelöscht (Ausgangslage)', await p.evaluate(() => window.dartcam.master.playerStore.list().length) === 0);
  await p.setInputFiles('#backup-file', file);
  await p.waitForSelector('#dlg-restore[open]');
  const vorschau = (await p.textContent('#restore-summary')).replace(/\s+/g, ' ');
  ok('Vorschau nennt Spieler, Spiele, Darts', /1 Spieler \(Moritz\)/.test(vorschau) && /1 Spiele im Verlauf/.test(vorschau) && vorschau.includes(`${ergebnis.darts[0]} Darts`), vorschau);
  await Promise.all([p.waitForEvent('load'), p.click('#dlg-restore button[value=merge]')]);
  await p.waitForTimeout(400);
  const after = await p.evaluate(() => { const ps = window.dartcam.master.playerStore; const m = ps.list()[0]; return { players: ps.list().map((x) => x.name), throws: ps.throws(m.id).length, history: ps.history.length, cricket: ps.summary(m.id).cricketMatches }; });
  ok('Nach dem Laden ist alles wieder da', after.players.join() === 'Moritz' && after.throws === ergebnis.darts[0] && after.history === 1 && after.cricket === 1, JSON.stringify(after));
  await p.setInputFiles('#backup-file', { name: 'kaputt.json', mimeType: 'application/json', buffer: Buffer.from('{"x":1}') });
  await p.waitForTimeout(300);
  ok('Fremde Datei wird abgelehnt', /keine DartKamm-Sicherung/.test(await p.textContent('#toast')));
  // ---- Umzug auf ein neues Gerät: Startseite → „Spieler & Statistik“ → „Sicherung laden“ → „Ersetzen“
  const neu = await (await b.newContext({ viewport: { width: 393, height: 852 }, hasTouch: true })).newPage();
  const errsNeu = fehlerVon(neu);
  await neu.goto('http://localhost:8080/');
  await neu.tap('#btn-home-players');
  const [wahl] = await Promise.all([neu.waitForEvent('filechooser'), neu.tap('#dlg-players [data-backup=load]')]);
  await wahl.setFiles(file);
  await neu.waitForSelector('#dlg-restore[open]');
  await Promise.all([neu.waitForEvent('load'), neu.tap('#dlg-restore button[value=replace]')]);
  await neu.waitForFunction(() => window.dartcam?.master?.playerStore?.history.length > 0, null, { timeout: 5000 }).catch(() => {});
  const da = await neu.evaluate(() => { const ps = window.dartcam.master.playerStore; const m = ps?.list()[0]; return { players: ps?.list().map((x) => x.name), throws: m && ps.throws(m.id).length, history: ps?.history.length, einstellung: JSON.parse(localStorage.getItem('dartcam.settings') || '{}').commitDelay }; });
  ok('Neues Gerät: Spieler, Darts, Verlauf und Einstellungen sind nach dem Laden da', da.players?.join() === 'Moritz' && da.throws === ergebnis.darts[0] && da.history === 1 && da.einstellung === false, JSON.stringify(da));
  await b.close(); ende([...errs, ...errsNeu]);
})();
