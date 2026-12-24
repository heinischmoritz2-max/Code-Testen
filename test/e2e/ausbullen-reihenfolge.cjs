// Aufruf: node test/e2e/ausbullen-reihenfolge.cjs [Ordner für Bildschirmfotos]        (App unter http://localhost:8080)
//
// Wer das Ausbullen gewinnt, steht danach vorne. Geworfen wird mit echten Klicks auf die Scheibe. Geprüft wird: Anzeige mit zwei, drei
// und vier Spielern, wechselnde Gewinner, Gleichstand, Beginner von Hand, Bot, Korrektur, „Weiter spielen“, Neuladen, Statistik je
// Spieler, Schnittstelle – und dass die Aufstellung unter „Neues Spiel“ und die anderen Arten zu beginnen unverändert bleiben.
const { chromium } = require('playwright');
const path = require('path');
const { ok, ende, fehlerVon } = require('./pruefer.cjs')();
const BASE = process.env.BASE || 'http://localhost:8080';
const OUT = process.argv[2] || require('os').tmpdir();
const J = JSON.stringify;

(async () => {
  const b = await chromium.launch(); const errs = [];
  const open = async ({ settings = {}, ...ctx } = {}) => {
    const c = await b.newContext({ viewport: { width: 1180, height: 820 }, ...ctx }); const p = await c.newPage(); fehlerVon(p, errs);
    await p.addInitScript((s) => {
      if (!localStorage.getItem('dartcam.settings')) localStorage.setItem('dartcam.settings', JSON.stringify({ speech: false, commitDelay: false, ...s }));
      if (!localStorage.getItem('dartcam.playMode')) localStorage.setItem('dartcam.playMode', JSON.stringify('manual'));
    }, settings);
    await p.goto(`${BASE}/#master`); await bereit(p); return p;
  };
  const bereit = async (p) => {
    await p.waitForFunction(() => window.dartcam?.master?.inited);
    await p.evaluate(() => { const m = window.dartcam.master; if (m.playMode !== 'manual') m.setPlayMode?.('manual'); const send = m.api.send.bind(m.api); window.__ev = []; m.api.send = (t, x) => { window.__ev.push(JSON.parse(JSON.stringify({ t, x: x ?? null }))); return send(t, x); }; });
  };
  const X01 = { mode: 'x01', startScore: 101, outMode: 'double', inMode: 'single', legsToWin: 1 };
  const start = (p, namen, art = 'bull', cfg = X01) => p.evaluate(([c, n, a]) => window.dartcam.master.startMatch(c, n.map((x) => (typeof x === 'string' ? { name: x } : x)), a), [cfg, namen, art]);
  /** Auf der Scheibe antippen: x mm neben der Mitte. */
  const wurf = async (p, x) => { await p.locator('#board svg').scrollIntoViewIfNeeded(); const r = await p.locator('#board svg').boundingBox(); await p.mouse.click(r.x + r.width * (x + 205) / 410, r.y + r.height / 2); };
  const los = (p) => p.waitForFunction(() => window.dartcam.master.phase === 'game', null, { timeout: 6000 });
  const bullen = async (p, ...mm) => { for (const x of mm) await wurf(p, x); await los(p); };
  /** Was auf dem Schirm steht: Namen von links nach rechts bzw. oben nach unten, wer dran ist – und was das Spiel meint. */
  const stand = (p) => p.evaluate(() => {
    const m = window.dartcam.master, k = [...document.querySelectorAll('#players .player')], r = k.map((e) => e.getBoundingClientRect());
    return {
      namen: k.map((e) => e.querySelector('.p-name').firstChild.textContent.trim()), dran: k.findIndex((e) => e.classList.contains('active')),
      sichtbarVorne: r.every((x, i) => !i || r[0].top < x.top - 2 || (Math.abs(r[0].top - x.top) <= 2 && r[0].left < x.left)),
      spiel: m.game.config.players, plaetze: m.participants.map((x) => x.name), cur: m.game.state.current, first: m.game.config.firstPlayer, punkte: m.game.state.players.map((x) => x.score),
    };
  });
  const passt = (s, ...soll) => J(s.namen) === J(soll) && J(s.spiel) === J(soll) && J(s.plaetze) === J(soll) && s.dran === 0 && s.cur === 0 && s.first === 0 && s.sichtbarVorne;
  const aktionen = (p, t) => p.evaluate((l) => { const m = window.dartcam.master; for (const a of l) { m.nextGuard = null; if (a.kind === 'next' && m.turnChange.active) m.finishTurnChange(); else m.action(a); } }, t);
  const D = (n, m) => ({ kind: 'dart', n, m });

  try {
    // 1) Über „Neues Spiel“, zwei Spieler: der Zweite gewinnt
    let p = await open();
    await p.click('#btn-new-game');
    for (const n of ['Anna', 'Ben']) { await p.fill('#ng-guest', n); await p.click('#ng-add-guest'); }
    while ((await p.$$('#ng-participants [data-ng=del]')).length > 2) await p.click('#ng-participants [data-ng=del]');
    await p.selectOption('#form-newgame select[name=starter]', 'bull');
    await p.click('#ng-start'); await p.waitForFunction(() => window.dartcam.master.phase === 'bulloff');
    ok('Ausbullen: Anna wirft zuerst (Aufstellung wie eingetragen)', /Runde 1: Anna wirft/.test(await p.textContent('#bulloff-status')));
    ok('Hinweis nennt es', /beginnt und steht vorne/.test(await p.textContent('#bulloff h3')));
    await bullen(p, 60, 25);
    let s = await stand(p);
    ok('Ben gewinnt → Ben steht vorne und ist dran', passt(s, 'Ben', 'Anna'), J(s));
    ok('Meldung nennt den Gewinner', /Ben beginnt/.test(await p.textContent('#toast')));
    await p.screenshot({ path: path.join(OUT, 'ausbullen-vorne.png') });
    const ev = await p.evaluate(() => window.__ev);
    const los1 = ev.findLast((e) => e.t === 'game_started');
    ok('Schnittstelle: erst die Entscheidung, dann das Spiel in neuer Reihenfolge', ev.findIndex((e) => e.t === 'bull_decided') < ev.indexOf(los1) && ev.find((e) => e.t === 'bull_decided').x.winner.name === 'Ben'
      && J(los1.x.config.players) === '["Ben","Anna"]' && J(los1.x.participants.map((x) => x.name)) === '["Ben","Anna"]' && los1.x.config.firstPlayer === 0, J(los1.x.participants));

    // 2) Neuladen mitten im Spiel
    await aktionen(p, [D(20, 1), D(20, 1), D(20, 1)]);
    await p.reload(); await bereit(p);
    s = await stand(p);
    ok('Nach dem Neuladen: gleiche Reihenfolge, Punkte bei Ben', J(s.namen) === '["Ben","Anna"]' && J(s.plaetze) === '["Ben","Anna"]' && J(s.punkte) === '[441,501]', J(s));

    // 3) „Neues Spiel“ zeigt weiter die eingetragene Aufstellung; diesmal gewinnt Anna
    await p.click('#btn-new-game');
    const auf = (await p.textContent('#ng-participants')).replace(/[↑↓✕]/g, '').replace(/\s+/g, ' ').trim();
    ok('„Neues Spiel“: Aufstellung wie eingetragen', /^1\. Anna.*2\. Ben/.test(auf), auf);
    await p.click('#ng-start'); await p.waitForFunction(() => window.dartcam.master.phase === 'bulloff');
    await bullen(p, 25, 60);
    s = await stand(p);
    ok('Diesmal gewinnt Anna → Anna steht vorne', passt(s, 'Anna', 'Ben'), J(s));

    // 4) Drei und vier Spieler: Gewinner vorne, danach in der gewohnten Folge
    const DREI = ['Anna', 'Ben', 'Cem'];
    for (const [mm, soll] of [[[20, 50, 80], ['Anna', 'Ben', 'Cem']], [[50, 20, 80], ['Ben', 'Cem', 'Anna']], [[80, 50, 20], ['Cem', 'Anna', 'Ben']]]) {
      await start(p, DREI); await bullen(p, ...mm); s = await stand(p);
      ok(`Drei Spieler, ${soll[0]} gewinnt: ${soll.join(', ')}`, passt(s, ...soll), J(s.namen));
    }
    const folge = [];
    for (let i = 0; i < 4; i++) { folge.push(await p.evaluate(() => { const m = window.dartcam.master; return m.game.state.players[m.game.state.current].name; })); await aktionen(p, [D(1, 1), D(1, 1), D(1, 1), { kind: 'next' }]); }
    ok('… geworfen wird genau in der angezeigten Folge', J(folge) === '["Cem","Anna","Ben","Cem"]', J(folge));
    await start(p, ['A', 'B', 'C', 'D']); await bullen(p, 90, 70, 20, 50); s = await stand(p);
    ok('Vier Spieler, der Dritte gewinnt: C, D, A, B', passt(s, 'C', 'D', 'A', 'B'), J(s.namen));

    // 5) Gleichstand (beide im roten Bull) → neu werfen in umgekehrter Folge, erst dann wird umgestellt
    await start(p, ['Anna', 'Ben']); await wurf(p, 0); await wurf(p, 1);
    ok('Gleichstand: noch wird nichts umgestellt', /werfen neu/.test(await p.textContent('#bulloff-status')) && J((await stand(p)).plaetze) === '["Anna","Ben"]');
    await p.click('#btn-bull-again'); await bullen(p, 20, 70); s = await stand(p);
    ok('Stechen: Ben wirft zuerst und gewinnt → Ben vorne', passt(s, 'Ben', 'Anna'), J(s));

    // 6) Wurf kurz vor dem Start zurücknehmen: der alte Gewinner darf nicht hängen bleiben
    await start(p, ['Anna', 'Ben']); await wurf(p, 60); await wurf(p, 25);
    await p.click('#btn-bull-undo'); await p.waitForTimeout(2800);
    ok('Rückgängig nach der Entscheidung: kein Start, keine Umstellung', await p.evaluate(() => window.dartcam.master.phase === 'bulloff' && window.dartcam.master.participants[0].name === 'Anna'));
    await bullen(p, 90); s = await stand(p);
    ok('… neuer Wurf daneben: jetzt gewinnt Anna und steht vorne', passt(s, 'Anna', 'Ben'), J(s));

    // 7) Beginner von Hand; die Knöpfe zeigen beim nächsten Ausbullen nicht die Namen vom letzten Mal
    await start(p, ['Anna', 'Ben']); await p.click('#btn-bull-manual'); await p.click('#bulloff-choose [data-first="1"]'); await los(p); s = await stand(p);
    ok('Beginner von Hand gewählt: Ben steht vorne', passt(s, 'Ben', 'Anna'), J(s));
    await start(p, ['Anna', 'Ben']); await p.click('#btn-bull-manual'); await bullen(p, 60, 25);
    await start(p, ['Cem', 'Dana']);
    ok('Nächstes Ausbullen: keine alten Namen zur Auswahl', !(await p.isVisible('#bulloff-choose')));

    // 8) Statistik: der Sieg und der Schnitt gehören zum richtigen Profil
    const ids = await p.evaluate(() => { const s2 = window.dartcam.master.playerStore; return ['Eva', 'Finn'].map((n) => { const r = s2.create(n); return r.id || r.player?.id || s2.list().find((x) => x.name === n).id; }); });
    await start(p, [{ name: 'Eva', profileId: ids[0] }, { name: 'Finn', profileId: ids[1] }]); await bullen(p, 60, 25);
    await aktionen(p, [D(20, 3), D(1, 1), D(20, 2)]); // Finn: 101 mit drei Darts
    await p.waitForFunction(() => window.dartcam.master.game.state.finished); await p.waitForTimeout(300);
    const profil = await p.evaluate((l) => { const s2 = window.dartcam.master.playerStore; return { e: s2.history[0].players.map((x) => [x.name, x.profileId, x.legs]), w: s2.history[0].winner, siege: l.map((i) => s2.get(i).stats?.wins ?? null) }; }, ids);
    ok('Finn hat gewonnen, der Verlauf ordnet Sieg und Profil richtig zu', J(profil.e) === J([['Finn', ids[1], 1], ['Eva', ids[0], 0]]) && profil.w === 0 && J(profil.siege) === '[0,1]', J(profil));

    // 9) „Weiter spielen“: Plätze und Gesamtstand bleiben, der Beginner wechselt wie bisher
    ok('Danach beginnt laut Anzeige Eva', /Es beginnt:\s*Eva/.test(await p.textContent('#rematch')));
    await p.click('#btn-rematch'); s = await stand(p);
    ok('„Weiter spielen“: Finn bleibt vorne stehen, Eva beginnt', J(s.namen) === '["Finn","Eva"]' && s.dran === 1 && s.first === 1, J(s));
    ok('… Gesamtstand gehört zu Finn', J(await p.evaluate(() => window.dartcam.master.series)) === '[1,0]');

    // 10) Mehrere Legs: der Beginner wechselt, die Plätze nicht
    await start(p, ['Anna', 'Ben'], 'bull', { ...X01, legsToWin: 2 }); await bullen(p, 60, 25);
    await aktionen(p, [D(20, 3), D(1, 1), D(20, 2), { kind: 'next' }]); s = await stand(p);
    ok('Zweites Leg: Ben bleibt vorne, Anna beginnt', J(s.namen) === '["Ben","Anna"]' && s.dran === 1, J(s));

    // 11) Reihenfolge, Zufall, fester Beginner: Plätze wie eingetragen
    for (const art of ['order', 'random', 1]) { await start(p, ['Anna', 'Ben'], art); s = await stand(p); ok(`Ohne Ausbullen (${art}): Plätze wie eingetragen`, J(s.namen) === '["Anna","Ben"]' && (art === 'random' || s.dran === (art === 1 ? 1 : 0)), J(s)); }

    // 12) Andere Spielarten
    for (const cfg of [{ mode: 'atc' }, { mode: 'cricket' }, { mode: 'shanghai' }, { mode: 'c121' }].map((c) => ({ ...X01, ...c }))) {
      await start(p, ['Anna', 'Ben'], 'bull', cfg); await bullen(p, 60, 25); s = await stand(p);
      ok(`${cfg.mode}: Ben steht vorne`, passt(s, 'Ben', 'Anna') && await p.evaluate((x) => window.dartcam.master.game.config.mode === x, cfg.mode), J(s.namen));
    }

    // 13) Gegen den Bot: gewinnt er, steht er vorne und wirft auch selbst
    await start(p, [{ name: 'Anna' }, { name: 'Bot (Profi)', bot: 6 }]); await wurf(p, 150);
    await los(p); s = await stand(p);
    ok('Bot gewinnt → Bot steht vorne', passt(s, 'Bot (Profi)', 'Anna'), J(s));
    await p.waitForFunction(() => window.dartcam.master.game.state.turn.darts.length > 0, null, { timeout: 8000 });
    ok('… und wirft selbst', await p.evaluate(() => window.dartcam.master.isBotTurn() || window.dartcam.master.game.state.current === 1));
    await p.context().close();

    // 14) iPhone hoch: vorne = links bzw. oben, auch mit langem Namen
    p = await open({ viewport: { width: 390, height: 844 } });
    await start(p, ['Anna', 'Maximilian Alexander von Hohenstein']); await bullen(p, 60, 25); s = await stand(p);
    ok('iPhone hoch, langer Name: Gewinner vorne', passt(s, 'Maximilian Alexander von Hohenstein', 'Anna'), J(s.namen));
    ok('… nichts ragt heraus', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await p.screenshot({ path: path.join(OUT, 'ausbullen-vorne-iphone.png') });
  } catch (e) { ok('Ablauf ohne Abbruch', false, e.stack); }
  await b.close(); ende(errs);
})();
