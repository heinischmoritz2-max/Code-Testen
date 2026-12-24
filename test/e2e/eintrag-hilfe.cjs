// Eintrag-Hilfe für DartCounter und Darts Scorer 180 – Bedienung wie ein Spieler, mit echten Klicks (iPhone-Größe).
// Die andere App gibt es hier NICHT: Geprüft wird nur, was DartKamm anzeigt und wie es mit den Angaben des Spielers umgeht.
// Voraussetzung: App auf :8080 (siehe test/e2e/README.md)
const { chromium } = require('playwright');
const results = [];
const ok = (n, c, i = '') => { results.push(!!c); console.log(`${c ? 'OK    ' : 'FEHLER'} ${n}${i ? ` – ${i}` : ''}`); };

(async () => {
  const b = await chromium.launch();
  const open = async (settings = {}, mode = 'manual') => {
    const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true })).newPage();
    p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message)); p.on('dialog', (d) => d.accept());
    await p.addInitScript(([s, m]) => {
      if (sessionStorage.getItem('i')) return; sessionStorage.setItem('i', 1);
      localStorage.setItem('dartcam.playMode', JSON.stringify(m));
      localStorage.setItem('dartcam.settings', JSON.stringify({ speech: false, commitDelay: false, ...s }));
    }, [settings, mode]);
    await p.goto('http://localhost:8080/#master');
    await p.waitForFunction(() => window.dartcam?.master?.game, null, { timeout: 10000 });
    return p;
  };
  const card = (p) => p.evaluate(() => (document.querySelector('#transfer-cards').hidden ? '' : document.querySelector('#transfer-cards').innerText.replace(/\s*\n+\s*/g, ' | ')));
  const darts = (p, list) => p.evaluate((l) => { for (const n of l) { const m = /^([STD])(\d+)$/.exec(n); const k = m ? { S: 1, D: 2, T: 3 }[m[1]] : 0; window.dartcam.master.manualDart(m ? { number: +m[2], multiplier: k, score: m[2] * k, name: n } : { number: 0, multiplier: 0, score: 0, name: 'Miss' }); } }, list);
  const st = (p) => p.evaluate(() => { const s = window.dartcam.master.game.summary(); return { score: s.players.map((x) => x.score), legs: s.players.map((x) => x.legs), sets: s.players.map((x) => x.sets), cur: s.current, leg: s.legNo, over: s.legOver, fin: s.finished, win: s.winner }; });
  const tap = async (p, what) => { await p.click(`#transfer-cards [data-t=${what}]`); await p.waitForTimeout(80); };

  // ---- 1) Einschalten in den Einstellungen, Gegner in der anderen App über den Dialog
  const p = await open({}, 'camera');
  await p.click('.tab[data-tab=api]');
  await p.check('[data-c="dartcounter.on"]');
  ok('Einschalten: Karte erscheint, sagt was sie tut', /DartCounter \| Eintrag-Hilfe.*Nach jeder Aufnahme/.test(await card(p)), await card(p));
  await p.evaluate(() => { document.querySelector('[data-target=dartcounter] details').open = true; });
  ok('Begründung mit Quelle', /schriftliche Zustimmung/.test(await p.textContent('[data-target=dartcounter] [data-why]')) && await p.getAttribute('[data-target=dartcounter] [data-why] a', 'href') === 'https://dartcounter.net/terms-of-service');
  await p.click('[data-a=test]');
  ok('„Verbindung testen“ behauptet keine Verbindung', /Eine Verbindung gibt es hier nicht/.test(await p.textContent('[data-test]')));
  await p.click('#btn-new-game');
  await p.waitForSelector('#dlg-newgame[open]');
  const parts = () => p.$$eval('#ng-participants li:has(button)', (l) => l.map((x) => x.innerText.replace(/\s+/g, ' ')));
  while ((await parts()).length) await p.click('#ng-participants [data-ng=del]');
  await p.click('#ng-add-external');
  ok('Nur Gegner in der anderen App: Start gesperrt mit Hinweis', await p.isDisabled('#ng-start') && /Mindestens ein Spieler/.test(await p.textContent('#ng-error')), await p.textContent('#ng-error'));
  await p.fill('#ng-guest', 'Anna'); await p.press('#ng-guest', 'Enter');
  ok('Teilnehmer mit Kennzeichen „andere App“', /andere App/.test((await parts()).join()) && !(await p.isDisabled('#ng-start')), (await parts()).join(' / '));
  await p.selectOption('#form-newgame [name=mode]', 'cricket');
  ok('Cricket mit Gegner dort: nicht möglich, wird gesagt', await p.isDisabled('#ng-start') && /nur bei X01/.test(await p.textContent('#ng-error')));
  await p.selectOption('#form-newgame [name=mode]', 'x01');
  await p.evaluate(() => { const f = document.querySelector('#form-newgame'); f.startScore.value = '101'; if (f.legsToWin) f.legsToWin.value = '2'; });
  await p.click('#ng-start');
  await p.waitForFunction(() => window.dartcam.master.game.config.external?.length === 1, null, { timeout: 5000 }).catch(() => {});
  let s = await st(p);
  const anna = await p.evaluate(() => window.dartcam.master.game.config.players.indexOf('Anna'));
  ok('Spiel läuft, Anna ist am Wurf, der Gegner hat hier keinen Rest', s.cur === anna && await p.evaluate(() => /spielt in der anderen App/.test(document.querySelector('#players').innerText)), JSON.stringify(s));

  // ---- 2) Aufnahmen eintragen, Abweichung, Übernahme
  await darts(p, ['S20', 'S20', 'S1']); await p.waitForTimeout(150);
  ok('Karte: große Zahl, für wen, Rest danach', /41 \| Anna – eintragen \| S20 · S20 · S1 \| danach zeigt DartCounter 60/.test(await card(p)), await card(p));
  await tap(p, 'confirm');
  ok('Ein Tipp bestätigt', /✓ Anna: 41 – Stand 60 bestätigt/.test(await card(p)), await card(p));
  s = await st(p);
  ok('Danach wieder Anna (der Gegner wirft hier nie)', s.cur === anna);
  await darts(p, ['S5', 'S5', 'S5']); await p.waitForTimeout(150);
  await tap(p, 'other');
  await p.fill('#transfer-cards [data-shown]', 'abc'); await tap(p, 'check');
  ok('Unsinnige Eingabe: abgelehnt, Feld bleibt', await p.isVisible('#transfer-cards [data-shown]'));
  await p.fill('#transfer-cards [data-shown]', '55'); await p.press('#transfer-cards [data-shown]', 'Enter'); await p.waitForTimeout(100);
  ok('Abweichung mit Ursache', /hier 45, dort 55.*Dort wurden 5 statt 15 Punkte eingetragen/.test(await card(p)), await card(p));
  await tap(p, 'adopt');
  s = await st(p);
  ok('„DartCounter stimmt“: Rest 55 übernommen, weiter mit Anna', s.score[anna] === 55 && s.cur === anna && !/weicht ab/.test(await card(p)), JSON.stringify(s));
  await p.reload(); await p.waitForFunction(() => window.dartcam?.master?.game, null, { timeout: 10000 }); await p.waitForTimeout(300);
  ok('Nach dem Neuladen derselbe Stand', (await st(p)).score[anna] === 55 && /✓/.test(await card(p)), await card(p));

  // ---- 3) Leg des Gegners
  await darts(p, ['S5']);
  await p.click('#transfer-cards [data-ext]'); await p.waitForTimeout(150);
  s = await st(p);
  ok('Leg des Gegners mitten in der Aufnahme: abgelehnt mit Hinweis', s.legs.join() === '0,0' && /angefangene Aufnahme/.test(await p.textContent('#toast').catch(() => '') || await p.evaluate(() => document.body.innerText)), JSON.stringify(s));
  await p.evaluate(() => window.dartcam.master.undoLast());
  await p.click('#transfer-cards [data-ext]'); await p.waitForTimeout(150);
  s = await st(p);
  ok('Leg des Gegners: zählt, neues Leg mit 101, keine 0-Aufnahme gemeldet', s.legs[1 - anna] === 1 && s.leg === 2 && s.score[anna] === 101 && await p.evaluate(() => window.dartcam.master.transfer.get('dartcounter').queue.length) === 0, JSON.stringify(s));
  await p.evaluate(() => window.dartcam.master.undoLast());
  s = await st(p);
  ok('„Rückgängig“ nimmt das Leg zurück', s.legs.join() === '0,0' && s.score[anna] === 55, JSON.stringify(s));
  await darts(p, ['S15', 'D20']); await p.waitForTimeout(200);
  ok('Checkout: Hinweise für die Nachfragen der App', /55 \| Anna – Checkout eintragen.*mit 2 Darts, 1 davon auf ein mögliches Finish/.test(await card(p)), await card(p));
  await tap(p, 'confirm');
  await p.evaluate(() => { window.dartcam.master.nextGuard = null; window.dartcam.master.action({ kind: 'next' }); });
  await p.click('#transfer-cards [data-ext]'); await p.waitForTimeout(150);
  await p.click('#transfer-cards [data-ext]'); await p.waitForTimeout(300);
  s = await st(p);
  ok('Zweites Leg des Gegners: Spiel beendet, Knopf weg', s.fin && s.win === 1 - anna && !(await p.isVisible('#transfer-cards [data-ext]')), JSON.stringify(s));
  const hist = await p.evaluate(() => JSON.parse(localStorage.getItem('dartcam.players') || '{}').history?.[0]);
  ok('Verlauf: Gegner ohne erfundene Statistik', !!hist && hist.players.some((x) => x.external), JSON.stringify(hist?.players?.map((x) => [x.name, x.external, x.legs])));
  await p.click('#btn-players').catch(() => {}); await p.waitForTimeout(200);
  ok('Anzeige im Verlauf: „andere App“', await p.evaluate(() => /andere App/.test(document.body.innerText)));
  ok('Keine Skriptfehler (Kameramodus)', !p.errs.length, p.errs.join(' | '));

  // ---- 4) Manueller Modus, zwei Apps gleichzeitig, Korrektur und Rücknahme, Ausschalten auf der Karte
  const q = await open({ integration: { dartcounter: { on: true }, dartsscorer180: { on: true } }, game: { participants: [{ name: 'Anna' }, { name: 'Ben' }], starter: 'order' } });
  await darts(q, ['T20', 'T20', 'T20']); await q.waitForTimeout(150);
  ok('Zwei Ziele: zwei Karten, unabhängig', await q.$$eval('#transfer-cards .tcard', (l) => l.length) === 2);
  await q.click('#transfer-cards [data-id=dartcounter] [data-t=confirm]'); await q.waitForTimeout(80);
  ok('DartCounter bestätigt, Darts Scorer noch offen', await q.evaluate(() => { const t = window.dartcam.master.transfer; return t.get('dartcounter').queue.length === 0 && t.get('dartsscorer180').queue.length === 1; }));
  await q.waitForFunction(() => !window.dartcam.master.turnChange.active);
  await q.evaluate(() => { const m = window.dartcam.master; m.undoLast(); m.undoLast(); }); // „Weiter“ und dritter Dart
  await darts(q, ['S20']); await q.waitForTimeout(150);
  ok('Rückgängig und neu: DartCounter „statt 180“, Darts Scorer einfach 140', /DartCounter.*140 \| Anna – statt 180 eintragen.*Darts Scorer 180.*140 \| Anna – eintragen/.test(await card(q)), await card(q));
  await q.click('#transfer-cards [data-id=dartsscorer180] [data-t=off]'); await q.waitForTimeout(150);
  ok('Ausschalten direkt auf der Karte (Manueller Modus)', await q.$$eval('#transfer-cards .tcard', (l) => l.length) === 1 && await q.evaluate(() => JSON.parse(localStorage.getItem('dartcam.settings')).integration.dartsscorer180.on === false));
  await q.click('#btn-settings');
  ok('Einstellungen zeigen, was eingeschaltet ist', await q.isChecked('[name=appDartcounter]') && !(await q.isChecked('[name=appDartsscorer]')));
  await q.check('[name=appDartsscorer]'); await q.uncheck('[name=appDartcounter]');
  await q.click('#form-settings button[value=ok]'); await q.waitForTimeout(200);
  ok('Ein- und Ausschalten über ⚙ Einstellungen', /^Darts Scorer 180/.test(await card(q)) && !/DartCounter/.test(await card(q)), await card(q));
  await q.reload(); await q.waitForFunction(() => window.dartcam?.master?.game, null, { timeout: 10000 }); await q.waitForTimeout(300);
  ok('… bleibt nach dem Neuladen', /^Darts Scorer 180/.test(await card(q)) && !/DartCounter/.test(await card(q)));
  ok('Keine Skriptfehler (Manueller Modus)', !q.errs.length, q.errs.join(' | '));

  // ---- 5) Ohne Ziel: nichts zu sehen, nichts gespeichert, Spiel unverändert
  const r = await open({ game: { participants: [{ name: 'Anna' }], starter: 'order' } });
  await darts(r, ['T20', 'T20', 'T20']); await r.waitForTimeout(150);
  ok('Ohne Ziel keine Karte', (await card(r)) === '' && (await st(r)).score[0] === 321);
  ok('Keine Skriptfehler (ohne Ziel)', !r.errs.length, r.errs.join(' | '));
  await b.close();
  const bad = results.filter((x) => !x).length;
  console.log(`\n${results.length - bad} von ${results.length} bestanden`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error('FEHLER Ablauf:', e.message.split('\n').slice(0, 3).join(' ')); process.exit(1); });
