// Aufruf: node test/e2e/weitere-spiele.cjs [Ordner für Bildschirmfotos]
// Braucht: App unter http://localhost:8080 (npm start).
//
// Spielt die weiteren Spielmodi in der echten App (Chromium): 121 Checkout (über den Dialog, gegen einen Bot),
// Shanghai (Sofortsieg), Halve-It (Halbieren, Ring-Ziel auf der Scheibe), Bob's 27 (Doppel-Ziel, Ausscheiden),
// Highscore (Summen-Eingabe). Geprüft werden Anzeige, Regeln, Ansagen, Statistik, Profil, Verlauf und Handy-Breite.
const { chromium, devices } = require('playwright');
const path = require('path');

const BASE = 'http://localhost:8080';
const OUT = process.argv[2] || require('os').tmpdir();
const results = [];
const ok = (n, c, i = '') => { results.push(`${c ? 'OK    ' : 'FEHLER'} ${n}${i ? ' – ' + i : ''}`); };

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const page = async (ctxOpts = { viewport: { width: 1180, height: 1000 } }) => {
    const p = await (await browser.newContext(ctxOpts)).newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('dialog', (d) => { console.log('DIALOG', d.message()); d.accept(); });
    await p.addInitScript(() => {
      window.__said = [];
      window.speechSynthesis.speak = (u) => window.__said.push(u.text);
      if (!localStorage.getItem('dartcam.settings')) localStorage.setItem('dartcam.settings', JSON.stringify({ commitDelay: false }));
    });
    await p.goto(`${BASE}/#master`);
    await p.waitForFunction(() => window.dartcam?.master?.inited, null, { timeout: 10000 });
    await p.evaluate(() => {
      // Dart wie per Hand eingetragen: "T20", "D14", "S5", "Bull", "25", "Miss"
      window.__d = (n) => {
        let seg;
        if (n === 'Bull') seg = { number: 25, multiplier: 2 };
        else if (n === '25') seg = { number: 25, multiplier: 1 };
        else if (n === 'Miss') seg = { number: 0, multiplier: 0 };
        else seg = { number: Number(n.slice(1)), multiplier: { S: 1, D: 2, T: 3 }[n[0]] };
        seg.score = seg.number * seg.multiplier;
        seg.name = n;
        window.dartcam.master.addDart(seg, { source: 'manual' });
      };
    });
    return p;
  };
  const text = (p, sel) => p.textContent(sel).then((t) => (t || '').replace(/\s+/g, ' ').trim());
  const game = (p) => p.evaluate(() => { const g = window.dartcam.master.game; return { finished: g.state.finished, winner: g.state.winner, current: g.state.current, complete: g.state.turn.complete, players: g.state.players.map((x) => ({ score: x.score, target: x.target, successes: x.successes, out: x.out, round: x.round })) }; });
  const next = (p) => p.click('#btn-next');
  // Leere Aufnahme beenden: ein zweites „Weiter“ binnen 1,5 s nach dem letzten wird absichtlich verworfen (Doppelklick-Schutz)
  const nextEmpty = async (p) => { await p.waitForTimeout(1600); await p.click('#btn-next'); };
  // Eine Aufnahme spielen. Ohne Kamera schaltet die App nach 3 Darts selbst weiter (Korrekturfenster hier aus);
  // bei weniger Darts „Weiter“ drücken.
  const play = async (p, ...darts) => {
    for (const x of darts) await p.evaluate((n) => window.__d(n), x);
    if (darts.length === 0) await nextEmpty(p);
    else if (darts.length < 3) await next(p);
    await p.waitForTimeout(150);
  };
  const lastTurn = (p) => p.evaluate(() => window.dartcam.master.game.state.turns.at(-1));

  // ---------- 121 Checkout über den Dialog: Moritz (Profil) gegen Bot ----------
  const p = await page();
  await p.evaluate(() => window.dartcam.master.playerStore.create('Moritz'));
  await p.click('#btn-new-game');
  while (await p.$('#ng-participants [data-ng=del]')) await p.click('#ng-participants [data-ng=del]');
  await p.selectOption('#ng-profile', { label: 'Moritz' }); await p.click('#ng-add-profile');
  await p.selectOption('#ng-bot', '6'); await p.click('#ng-add-bot');
  const opts = await p.$$eval('#form-newgame select[name=mode] option', (o) => o.map((x) => x.value));
  ok('Dialog bietet alle neuen Modi an', ['c121', 'bobs27', 'shanghai', 'halveit', 'highscore'].every((m) => opts.includes(m)), opts.join(','));
  await p.selectOption('#form-newgame select[name=mode]', 'c121');
  ok('121: eigene Einstellungen sichtbar, X01 ausgeblendet', await p.isVisible('#ng-c121') && await p.isHidden('#ng-x01') && await p.isHidden('#ng-shanghai'));
  await p.fill('#form-newgame input[name=coRounds]', '2');
  await p.selectOption('#form-newgame select[name=starter]', 'order');
  await p.screenshot({ path: path.join(OUT, 'spiele-dialog.png') });
  await p.click('#ng-start');
  await p.waitForTimeout(300);
  ok('121: Kopfzeile und Hinweis', /121 Checkout · Start 121 · 2 Versuche · 9 Darts/.test(await text(p, '#leg-label')) && /Ziel 121 · noch 9 Darts · Weg: T20 · T15 · D8/.test(await text(p, '#checkout')), `${await text(p, '#leg-label')} | ${await text(p, '#checkout')}`);
  await play(p, 'T20', 'T11', 'D14');
  let g = await game(p);
  ok('121: Checkout erkannt', g.players[0].successes === 1);
  ok('121: danach Ziel 122, Bot ist dran', g.players[0].target === 122 && g.current === 1, JSON.stringify(g.players[0]));
  ok('121: Spielerkarte zeigt Ziel und Geschafft', /Ziel 122/.test(await text(p, '.player')) && /Geschafft 1/.test(await text(p, '.player')), await text(p, '.player'));
  // Moritz spielt den Checkout-Weg, der Bot spielt selbst – bis zum Ende
  let guard = 0;
  while (!(g = await game(p)).finished && guard++ < 300) {
    if (g.current === 0) {
      if (g.complete) await next(p);
      else {
        const route = await p.evaluate(() => window.dartcam.master.game.summary().checkout);
        await p.evaluate((n) => window.__d(n), route ? route[0] : 'T20');
      }
    }
    await p.waitForTimeout(150);
  }
  ok('121: Spiel endet nach 2 Versuchen je Spieler', g.finished, JSON.stringify(g.players));
  const stats = await text(p, '#match-stats');
  ok('121: Statistik mit Geschafft/Erfolgsquote (in %)/Höchstes', /Geschafft/.test(stats) && /Erfolgsquote\s*\d+\.\d %/.test(stats) && /Höchstes geschafft/.test(stats), stats.slice(0, 160));
  ok('121: „Nochmal spielen“ ohne Legs-Auswahl', /Nochmal spielen/.test(stats) && !(await p.$('#match-stats [data-rlegs]')));
  await p.click('#btn-players');
  await p.click('#pl-table [data-pl=show]');
  const prof = await text(p, '#pl-detail');
  ok('121: Profil zählt das Spiel', /121 Checkout \(höchstes Ziel\): 1 Spiel · 1 Sieg · Bestwert 122/.test(prof), prof.slice(0, 200));
  const hist = await text(p, '#pl-history');
  ok('121: Verlauf zeigt Modus und Ergebnis', /121 Checkout \(Start 121\)/.test(hist) && /2× geschafft, bis 122/.test(hist), hist.slice(0, 200));
  await p.keyboard.press('Escape');

  // ---------- Shanghai ----------
  await p.evaluate(() => window.dartcam.master.startMatch({ mode: 'shanghai', shRounds: 7, shWin: true }, [{ name: 'Anna' }, { name: 'Ben' }], 'order'));
  await p.waitForTimeout(200);
  ok('Shanghai: Ziel 1 auf der Scheibe markiert', await p.locator('#board .b-target').count() === 1 && /Ziel: 1 · Runde 1\/7/.test(await text(p, '#checkout')));
  for (const x of ['T1', 'S20']) await p.evaluate((n) => window.__d(n), x);
  ok('Shanghai: Anzeige je Dart (Treffer/kein Treffer)', /✓ \+3/.test(await text(p, '#turn-darts')) && /kein Treffer/.test(await text(p, '#turn-darts')) && (await text(p, '#turn-total')).startsWith('+3'), await text(p, '#turn-darts'));
  await play(p, 'S1');
  ok('Shanghai: nur die 1 zählt (3 + 1)', (await lastTurn(p)).score === 4 && (await game(p)).players[0].score === 4);
  await play(p, 'S1');
  await play(p, 'S2', 'D2', 'T2');
  await p.waitForTimeout(300);
  g = await game(p);
  ok('Shanghai: S/D/T der 2 → Anna gewinnt sofort', g.finished && g.winner === 0 && /Anna gewinnt/.test(await text(p, '#message')), await text(p, '#message'));
  ok('Shanghai: Ansage „Shanghai!“', (await p.evaluate(() => window.__said)).includes('Shanghai!'));

  // ---------- Halve-It ----------
  await p.evaluate(() => window.dartcam.master.startMatch({ mode: 'halveit' }, [{ name: 'Anna' }], 'order'));
  await p.waitForTimeout(200);
  await play(p, 'T12', 'S12');
  await play(p, 'S1', 'S1', 'S1'); // 13 dreimal verfehlt → halbiert
  g = await game(p);
  ok('Halve-It: 48 → ohne Treffer halbiert auf 24', g.players[0].score === 24, String(g.players[0].score));
  const saidH = await p.evaluate(() => window.__said);
  ok('Halve-It: Ansage „Halved“ (Ansagen sind standardmäßig englisch)', saidH.includes('Halved'), JSON.stringify(saidH.slice(-6)));
  await play(p, 'S14');
  const ring = await p.evaluate(() => document.querySelector('#board .b-target')?.getAttribute('fill-rule'));
  ok('Halve-It: Doppel-Runde markiert den ganzen Doppel-Ring', ring === 'evenodd' && /Ziel: Doppel/.test(await text(p, '#checkout')), await text(p, '#checkout'));
  await p.evaluate(() => window.__d('D20'));
  ok('Halve-It: beliebiges Doppel zählt', /✓ \+40/.test(await text(p, '#turn-darts')));

  // ---------- Bob's 27 ----------
  await p.evaluate(() => window.dartcam.master.startMatch({ mode: 'bobs27' }, [{ name: 'Anna' }, { name: 'Ben' }], 'order'));
  await p.waitForTimeout(200);
  ok("Bob's 27: Start 27, Hinweis mit +/−", (await text(p, '.player .p-score')) === '27' && /Ziel: D1 · Treffer \+2, keiner −2/.test(await text(p, '#checkout')), await text(p, '#checkout'));
  await play(p, 'D1');
  // Ben verfehlt D1…D5 → 27 − 2 − 4 − 6 − 8 − 10 = −3 → raus (Anna trifft ihre Doppel)
  for (let r = 1; r <= 5; r++) {
    await play(p);
    if (r < 5) await play(p, `D${r + 1}`);
  }
  g = await game(p);
  const cards = await p.$$eval('.player', (els) => els.map((e) => e.className));
  ok("Bob's 27: Ben unter 0 → ausgeschieden und ausgegraut", g.players[1].out && g.players[1].score === -3 && /out/.test(cards[1]), JSON.stringify(g.players));

  // ---------- Highscore mit Summen-Eingabe ----------
  await p.evaluate(() => {
    // Ereignisse an die Schnittstelle mitschreiben (Spielende muss gemeldet werden, auch ohne Checkout-Dart)
    const api = window.dartcam.master.api; const send = api.send.bind(api);
    window.__events = []; api.send = (type, payload) => { window.__events.push(type); return send(type, payload); };
  });
  await p.evaluate(() => window.dartcam.master.startMatch({ mode: 'highscore', hsRounds: 2 }, [{ name: 'Anna' }], 'order'));
  await p.waitForTimeout(200);
  await p.evaluate(() => window.dartcam.master.enterTotal(140));
  await p.waitForTimeout(300);
  g = await game(p);
  ok('Highscore: Summe 140 eingetragen', g.players[0].score === 140, JSON.stringify(g.players));
  if (!g.finished && (await p.evaluate(() => window.dartcam.master.game.state.turn.complete))) await next(p);
  await play(p, 'T20', 'T20', 'T20');
  await p.waitForTimeout(300);
  g = await game(p);
  ok('Highscore: 2 Aufnahmen → Ende mit 320', g.finished && g.players[0].score === 320, JSON.stringify(g) + JSON.stringify(await p.evaluate(() => window.dartcam.master.game.state.turns)));
  const evs = await p.evaluate(() => window.__events);
  ok('Highscore: Spielende an die Schnittstelle gemeldet (genau einmal, kein Leg-Ereignis)', evs.filter((e) => e === 'match_completed').length === 1 && !evs.includes('leg_completed'), evs.join(','));
  ok('Highscore: Statistik zählt die 180', /180er\s*1\b/.test(await text(p, '#match-stats')), (await text(p, '#match-stats')).slice(0, 160));
  await p.close();

  // ---------- Handy-Breite: Dialog und Spiel ohne seitliches Scrollen ----------
  const q = await page({ ...devices['iPhone 13'], deviceScaleFactor: 1 });
  await q.click('#btn-new-game');
  await q.selectOption('#form-newgame select[name=mode]', 'c121');
  const wDlg = await q.evaluate(() => document.documentElement.scrollWidth);
  await q.screenshot({ path: path.join(OUT, 'spiele-dialog-handy.png') });
  await q.keyboard.press('Escape');
  await q.evaluate(() => window.dartcam.master.startMatch({ mode: 'bobs27' }, [{ name: 'Moritz' }, { name: 'Anna' }], 'order'));
  await q.waitForTimeout(300);
  const wGame = await q.evaluate(() => document.documentElement.scrollWidth);
  await q.screenshot({ path: path.join(OUT, 'spiele-bobs27-handy.png') });
  ok('Handy: kein seitliches Scrollen (Dialog und Spiel)', wDlg <= 390 && wGame <= 390, `${wDlg} / ${wGame}`);

  ok('Keine Programmfehler auf den Seiten', !errors.length, errors.join(' | '));
  await browser.close();
  console.log(results.join('\n'));
  const bad = results.filter((x) => x.startsWith('FEHLER')).length;
  console.log(bad ? `\n${bad} FEHLER` : `\nalles OK (${results.length} Prüfungen)`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
