// Aufruf: node test/e2e/checkout-trainer-verlauf.cjs [Ordner für Bildschirmfotos]
// Braucht: App unter http://localhost:8080 (npm start).
//
// Checkout-Trainer über den Dialog spielen (10 Finishes, 7 geschafft) und danach „Entwicklung über die Zeit“
// im Spieler-Detail prüfen: Kennzahl-Auswahl, Diagramm (Punkte, Schnitt-Linie, Legende), Fadenkreuz/Tooltip mit
// Maus, Tippen und Pfeiltasten, Zeitraum, Vergleichskacheln, Tabelle, Handy-Breite.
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
    p.on('dialog', (d) => d.accept());
    await p.addInitScript(() => {
      window.__said = [];
      window.speechSynthesis.speak = (u) => window.__said.push(u.text);
      if (!localStorage.getItem('dartcam.settings')) localStorage.setItem('dartcam.settings', JSON.stringify({ commitDelay: false }));
    });
    await p.goto(`${BASE}/#master`);
    await p.waitForFunction(() => window.dartcam?.master?.inited, null, { timeout: 10000 });
    await p.evaluate(async () => {
      const { checkoutRoute } = await import('/js/game.js');
      window.__route = (n) => checkoutRoute(n, 3, 'double');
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
  const play = async (p, darts) => {
    for (const x of darts) await p.evaluate((n) => window.__d(n), x);
    if (darts.length < 3) await p.click('#btn-next');
    await p.waitForTimeout(120);
  };

  // ---------- Checkout-Trainer über den Dialog ----------
  const p = await page();
  await p.evaluate(() => window.dartcam.master.playerStore.create('Anna'));
  await p.click('#btn-new-game');
  while (await p.$('#ng-participants [data-ng=del]')) await p.click('#ng-participants [data-ng=del]');
  await p.selectOption('#ng-profile', { label: 'Anna' }); await p.click('#ng-add-profile');
  await p.selectOption('#form-newgame select[name=mode]', 'cotrain');
  ok('Dialog: Checkout-Trainer mit eigenen Einstellungen', await p.isVisible('#ng-cotrain') && await p.isHidden('#ng-x01') && await p.isHidden('#ng-c121'));
  await p.selectOption('#form-newgame select[name=ctRange]', 'mid');
  await p.selectOption('#form-newgame select[name=ctRounds]', '10');
  await p.screenshot({ path: path.join(OUT, 'trainer-dialog.png') });
  await p.click('#ng-start');
  await p.waitForTimeout(300);
  ok('Kopfzeile', /Checkout-Trainer · 41–100 · 10 Finishes · 3 Darts/.test(await text(p, '#leg-label')), await text(p, '#leg-label'));
  const targets = [];
  for (let k = 0; k < 10; k++) {
    const t = await p.evaluate(() => window.dartcam.master.game.state.players[0].target);
    targets.push(t);
    if (k === 0) ok('Hinweis zeigt Finish, Darts und Weg', new RegExp(`Finish ${t} · noch 3 Darts · Weg: `).test(await text(p, '#checkout')), await text(p, '#checkout'));
    if (k < 7) {
      const route = await p.evaluate((n) => window.__route(n), t);
      for (const x of route) await p.evaluate((n) => window.__d(n), x);
      await p.waitForTimeout(150);
      // ohne Kamera und ohne Korrekturzeit geht es nach dem Checkout sofort zum nächsten Finish
      if (k === 0) {
        const s0 = await p.evaluate(() => window.dartcam.master.game.state.players[0]);
        ok('Checkout erkannt, nächstes Finish steht an', s0.successes === 1 && s0.round === 1 && s0.target !== t, JSON.stringify({ successes: s0.successes, round: s0.round, target: s0.target }));
      }
    } else await play(p, ['Miss', 'Miss', 'Miss']);
  }
  ok('Alle Finishes im Bereich 41–100', targets.every((t) => t >= 41 && t <= 100) && targets.every((t, i) => i === 0 || t !== targets[i - 1]), targets.join(','));
  const st = await p.evaluate(() => ({ fin: window.dartcam.master.game.state.finished, s: window.dartcam.master.game.playerStats(0) }));
  ok('Ende: 7 von 10 = 70 %', st.fin && st.s.successes === 7 && st.s.attempts === 10 && st.s.result === 70, JSON.stringify(st.s).slice(0, 200));
  await p.screenshot({ path: path.join(OUT, 'trainer-ende.png') });
  const hist = await p.evaluate(() => window.dartcam.master.playerStore.history[0]);
  ok('Verlauf gespeichert (Modus, Bereich, Quote)', hist.mode === 'cotrain' && hist.ctRange === 'mid' && hist.ctRounds === 10 && hist.players[0].result === 70, JSON.stringify(hist).slice(0, 200));

  // ---------- Entwicklung über die Zeit ----------
  // Testdaten: 30 ältere X01-Spiele für Anna (aufsteigender Average) direkt in den Verlauf legen
  await p.evaluate(() => {
    const ps = window.dartcam.master.playerStore;
    const id = ps.list().find((x) => x.name === 'Anna').id;
    for (let k = 0; k < 30; k++) {
      const d = new Date(Date.UTC(2026, 9, 1 + k, 18)).toISOString();
      ps.history.push({ id: `fake-${k}`, date: d, mode: 'x01', startScore: 501, outMode: 'double', legsToWin: 1, winner: 0,
        players: [{ name: 'Anna', profileId: id, legs: 1, average: 40 + k + (k % 3) * 2, first9: 45 + k, darts: 30, checkoutPct: k % 4 ? 20 + k : null }] });
    }
    ps.history.sort((a, b) => String(b.date).localeCompare(String(a.date)));
    ps.persist();
  });
  await p.click('#btn-players');
  await p.click('#pl-table [data-pl=show]');
  await p.waitForSelector('#pg-chart svg');
  const opts = await p.$$eval('#pg-metric option', (o) => o.map((x) => x.textContent));
  ok('Kennzahlen nur mit Daten', opts.length === 4 && /3-Dart-Average \(30\)/.test(opts[0]) && opts.some((o) => /Checkout-Trainer – Quote \(1\)/.test(o)) && opts.some((o) => /Checkout-Quote \(22\)/.test(o)), opts.join(' | '));
  const chart = async () => p.evaluate(() => ({ dots: document.querySelectorAll('#pg-chart circle:not(.pg-focus)').length, line: !!document.querySelector('#pg-chart path'), legend: document.querySelectorAll('.pg-legend > span').length, tiles: [...document.querySelectorAll('.pg-tile')].map((t) => t.textContent.replace(/\s+/g, ' ').trim()) }));
  let c = await chart();
  ok('Diagramm: 30 Punkte, Schnitt-Linie, Legende mit 2 Einträgen', c.dots === 30 && c.line && c.legend === 2, JSON.stringify(c));
  ok('Vergleich erste/letzte 10', /Erste 10 Spiele/.test(c.tiles.join()) && /Letzte 10 Spiele/.test(c.tiles.join()) && /▲ \+/.test(c.tiles.join()), c.tiles.join(' | '));
  const box = await (await p.$('#pg-chart svg')).boundingBox();
  await p.mouse.move(box.x + box.width - 16, box.y + box.height / 2);
  await p.waitForTimeout(80);
  let tip = await text(p, '.pg-tip');
  ok('Maus: Tooltip am letzten Spiel', await p.isVisible('.pg-tip') && /Spiel 30 von 30/.test(tip) && /Schnitt \(5\)/.test(tip) && /501 DO/.test(tip), tip);
  ok('Fadenkreuz sichtbar', await p.evaluate(() => document.querySelector('.pg-cross').getAttribute('visibility') === 'visible'));
  await p.focus('#pg-chart svg');
  await p.keyboard.press('ArrowLeft');
  tip = await text(p, '.pg-tip');
  ok('Pfeiltaste: ein Spiel zurück', /Spiel 29 von 30/.test(tip), tip);
  await p.screenshot({ path: path.join(OUT, 'verlauf-diagramm.png') });
  await p.keyboard.press('Escape');
  ok('Escape schließt nur den Tooltip, nicht den Dialog', await p.isHidden('.pg-tip') && await p.isVisible('#dlg-players'));
  await p.selectOption('#pg-range', '20');
  c = await chart();
  ok('Zeitraum: letzte 20', c.dots === 20, JSON.stringify(c));
  await p.selectOption('#pg-metric', 'cotrain');
  c = await chart();
  ok('Checkout-Trainer: 1 Punkt, keine Linie, Legende nur Spiel', c.dots === 1 && !c.line && c.legend === 1 && /Bestwert\s*70\.0 %/.test(c.tiles.join()), JSON.stringify(c));
  await p.selectOption('#pg-metric', 'x01avg');
  await p.selectOption('#pg-range', 'all');
  await p.click('.pg details summary');
  const rows = await p.$$eval('.pg details tr', (r) => r.length);
  const first = await text(p, '.pg details tr:nth-child(2)');
  ok('Tabelle: 30 Zeilen, neueste zuerst', rows === 31 && /30\.10\.2026/.test(first), `${rows} | ${first}`);
  await p.close();

  // ---------- Handy ----------
  const q = await page({ ...devices['iPhone 13'] });
  await q.evaluate(() => {
    const ps = window.dartcam.master.playerStore;
    const a = ps.create('Ben');
    for (let k = 0; k < 60; k++) {
      ps.history.push({ id: `h-${k}`, date: new Date(Date.UTC(2026, 6, 1 + k, 19)).toISOString(), mode: 'cotrain', ctRange: 'all', ctRounds: 20, winner: 0,
        players: [{ name: 'Ben', profileId: a.id, legs: 1, result: 20 + Math.round(30 * Math.sin(k / 9) + k / 2), successes: 5, attempts: 20 }] });
    }
    ps.history.sort((x, y) => String(y.date).localeCompare(String(x.date)));
  });
  await q.click('#btn-players');
  await q.click('#pl-table [data-pl=show]');
  await q.waitForSelector('#pg-chart svg');
  await q.locator('#pg-box').scrollIntoViewIfNeeded();
  const qb = await (await q.$('#pg-chart svg')).boundingBox();
  await q.tap('#pg-chart svg', { position: { x: qb.width / 2, y: qb.height / 2 } });
  await q.waitForTimeout(80);
  const qtip = await text(q, '.pg-tip');
  const w = await q.evaluate(() => ({ doc: document.documentElement.scrollWidth, dlg: document.querySelector('#dlg-players').scrollWidth - document.querySelector('#dlg-players').clientWidth, svg: document.querySelector('#pg-chart svg').getBoundingClientRect().right, vw: innerWidth }));
  await q.screenshot({ path: path.join(OUT, 'verlauf-handy.png') });
  ok('Handy: Tippen zeigt Tooltip', /Spiel \d+\/60/.test(qtip) && /Checkout-Trainer/.test(qtip), qtip);
  ok('Handy: kein seitliches Scrollen, Diagramm passt', w.doc <= w.vw && w.dlg <= 0 && w.svg <= w.vw, JSON.stringify(w));

  ok('Keine Programmfehler auf den Seiten', !errors.length, errors.join(' | '));
  await browser.close();
  console.log(results.join('\n'));
  const bad = results.filter((x) => x.startsWith('FEHLER')).length;
  console.log(bad ? `\n${bad} FEHLER` : `\nalles OK (${results.length} Prüfungen)`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
