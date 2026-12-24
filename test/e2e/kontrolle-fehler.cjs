// Aufruf: node test/e2e/kontrolle-fehler.cjs      (App unter http://localhost:8080, sonst BASE=http://… setzen)
//
// Fehler aus der Gesamtkontrolle, die nur in der laufenden App auffallen (Zusammenspiel von Oberfläche, Wertung,
// Statistik und Schnittstelle). Jeder Teil schlägt mit dem früheren Stand fehl.
const { AsyncLocalStorage } = require('node:async_hooks');
const { chromium } = require('playwright');

const BASE = process.env.BASE || 'http://localhost:8080';
const lauf = new AsyncLocalStorage(); // je Teil: { b: Browser, results: [], seite } – die Teile laufen gleichzeitig
const ok = (n, c, i = '') => { lauf.getStore().results.push([!!c, `${c ? 'OK    ' : 'FEHLER'} ${n}${i ? ' – ' + i : ''}`]); };
const X01 = { mode: 'x01', startScore: 501, outMode: 'double', inMode: 'single', legsToWin: 1, setsToWin: 1 };
const seg = (t) => ({ n: Number(t.replace(/^[TD]/, '')), m: t === '0' ? 0 : t[0] === 'T' ? 3 : t[0] === 'D' ? 2 : 1 });

(async () => {
  const starten = () => chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream=device-count=3'] });
  /** Neue Seite mit eigenem Speicher. settings === null: Speicher über data selbst füllen. */
  const open = async (settings = {}, { data = {}, mode = 'camera', init = null } = {}) => {
    const ctx = await lauf.getStore().b.newContext({ viewport: { width: 1180, height: 900 }, permissions: ['camera'] });
    const p = lauf.getStore().seite = await ctx.newPage();
    p.errs = [];
    p.on('pageerror', (e) => p.errs.push(e.message));
    if (init) await p.addInitScript(init);
    await p.addInitScript(({ s, d }) => {
      if (sessionStorage.getItem('vorbereitet')) return; // nur beim ersten Laden, nicht nach einem Neustart
      sessionStorage.setItem('vorbereitet', '1');
      if (s) localStorage.setItem('dartcam.settings', JSON.stringify(s));
      for (const [k, v] of Object.entries(d)) localStorage.setItem(`dartcam.${k}`, JSON.stringify(v));
    }, { s: settings && { speech: false, commitDelay: false, ...settings }, d: { playMode: mode, ...data } });
    await p.goto(`${BASE}/#master`);
    await p.waitForFunction(() => window.dartcam?.master?.game, null, { timeout: 10000 });
    await p.evaluate(() => { // alle Ereignisse der Schnittstelle mitschreiben
      const m = window.dartcam.master; const send = m.api.send.bind(m.api);
      window.__ev = []; m.api.send = (t, x) => { window.__ev.push({ t, x }); return send(t, x); };
    });
    return p;
  };
  const start = (p, cfg, names, starter = 'order') => p.evaluate(([c, n, s]) => window.dartcam.master.startMatch(c, n.map((x) => (typeof x === 'string' ? { name: x } : x)), s), [cfg, names, starter]);
  const darts = (p, list) => p.evaluate((l) => { const m = window.dartcam.master; for (const a of l) { m.nextGuard = null; if (a.kind === 'next' && m.turnChange.active) m.finishTurnChange(); else m.action(a); } }, list.split(' ').map((t) => (t === '>' ? { kind: 'next' } : { kind: 'dart', ...seg(t) })));
  const frei = (p) => p.waitForFunction(() => !window.dartcam.master.inputLocked()); // manueller Modus: kurze Sperre nach Aufnahme und Leg
  const msg = (p) => p.textContent('#message');
  const toastText = (p) => p.textContent('#toast');
  const state = (p) => p.evaluate(() => { const m = window.dartcam.master, s = m.game.state; return { cur: s.current, fin: s.finished, leg: s.legNo, darts: s.turn.darts.map((d) => d.name), scores: s.players.map((x) => x.score), phase: m.phase, mode: m.mode, turns: s.turns.length }; });
  const types = (p) => p.evaluate(() => window.__ev.map((e) => e.t));

  const teile = {
    async solo() {
      const p = await open();
      await start(p, { mode: 'bobs27', bobsBull: true, bobsMinus: false }, ['Anna']);
      for (let i = 0; i < 30 && !(await state(p)).fin; i++) await darts(p, '0 0 0 >');
      const s = await state(p);
      ok('Bob’s 27 allein, ausgeschieden: kein „gewinnt“', s.fin && /raus/.test(await msg(p)) && !/gewinnt/.test(await msg(p)), await msg(p));
      ok('… Karte nicht als Sieger hervorgehoben', await p.locator('#players .player.winner').count() === 0);
      await start(p, { ...X01, startScore: 101, outMode: 'single' }, ['Anna']);
      await darts(p, 'T20 D20 1');
      ok('X01 allein beendet: „hat es geschafft“', /Anna hat es geschafft/.test(await msg(p)), await msg(p));
      await p.evaluate(() => window.dartcam.master.continueMatch());
      await darts(p, 'T20 D20 1');
      ok('… nach zwei Spielen kein „Gesamtstand“ gegen niemanden', (await state(p)).fin && !/Gesamtstand/.test(await p.textContent('#rematch')));
      await p.click('#btn-players');
      const cells = await p.$$eval('#pl-history tr:nth-child(2) td', (t) => t.map((x) => x.textContent.trim()));
      ok('… Verlauf nennt keinen Sieger', cells.at(-1) === '–', cells.join(' | '));
      return p;
    },

    async legSieger() {
      const p = await open();
      // Cut-Throat zu dritt: A hat alles zu und 34 Punkte. Mit Cs Wurf bekommt B Punkte und liegt über A → A gewinnt.
      await start(p, { mode: 'cricket', cricketVariant: 'cutthroat', legsToWin: 2 }, ['Anna', 'Ben', 'Cem']);
      await darts(p, 'T20 T19 T18 > T17 17 17 > 0 0 0 > T17 T16 T15 > 0 0 0 > 0 0 0 > 25 25 25 > 0 0 0 > 0 0 0 > 20 0 0 > 0 0 0 > T15 15');
      ok('Cut-Throat: Leg gewonnen, während ein anderer wirft → richtiger Name', /Leg an Anna/.test(await msg(p)), await msg(p));
      const ev = await p.evaluate(() => window.__ev.filter((e) => e.t === 'leg_completed').map((e) => e.x.winner?.name));
      ok('… auch im Ereignis leg_completed', ev.join() === 'Anna', JSON.stringify(ev));
      return p;
    },

    async wertungVorNeuemSpiel() {
      const p = await open({ commitDelay: true, commitSeconds: 5 }, { mode: 'manual', data: { players: null } });
      const id = await p.evaluate(() => window.dartcam.master.playerStore.create('Anna').id);
      await start(p, { ...X01, startScore: 101, outMode: 'single' }, [{ name: 'Anna', profileId: id }, 'Ben']);
      await darts(p, 'T20 D20 1');
      ok('Spiel gewonnen, Korrekturzeit läuft', (await state(p)).fin && !(await types(p)).includes('match_completed'));
      await p.click('#btn-next'); // „Weiter spielen“ innerhalb der 5 Sekunden
      const t = await types(p);
      ok('Sofort „Weiter spielen“: letzte Aufnahme und Spielende werden noch gemeldet', ['turn_completed', 'leg_completed', 'match_completed'].every((x) => t.includes(x)), t.join(' '));
      ok('… und zwar vor dem neuen Spiel', t.indexOf('match_completed') >= 0 && t.indexOf('match_completed') < t.lastIndexOf('game_started'));
      const m = await p.evaluate(() => { const ms = window.dartcam.master; return { old: window.__ev.find((e) => e.t === 'match_completed')?.x.winner?.name, wins: ms.playerStore.summary(ms.participants[0].profileId).wins }; });
      ok('… mit richtigem Sieger und Statistik', m.old === 'Anna' && m.wins === 1, JSON.stringify(m));
      // „Nur erkennen“ innerhalb der Korrekturzeit (gibt es nur im Kameramodus)
      await p.evaluate(() => window.dartcam.master.setPlayMode('camera', { ask: false }));
      await darts(p, '20 20 20');
      await p.evaluate(() => { window.__ev.length = 0; window.dartcam.master.onApiCommand({ cmd: 'setMode', mode: 'detect' }, 'test'); });
      ok('Moduswechsel in der Korrekturzeit: Aufnahme wird noch gewertet', (await types(p)).includes('turn_completed'), (await types(p)).join(' '));
      return p;
    },

    async summe() {
      const p = await open({ commitDelay: true, commitSeconds: 30 }, { mode: 'manual' });
      const total = async (v) => { await p.click('#btn-keypad'); for (const ch of String(v)) await p.click(`#numpad button[value="${ch}"]`); await p.click('#numpad button[value=OK]'); };
      await start(p, { ...X01, startScore: 101, outMode: 'single', legsToWin: 2 }, ['Anna', 'Ben']);
      // Anna 101 → 41, danach (volle Aufnahme) gilt die Summe schon für Ben mit 101 Rest
      await darts(p, '20 20 20');
      await total(41);
      ok('Summe nach voller Aufnahme gilt dem nächsten Spieler – keine Frage nach dem Checkout des vorigen', !(await p.isVisible('#checkout-darts')) && (await state(p)).scores.join() === '41,60', JSON.stringify(await state(p)));
      if (await p.isVisible('#dlg-keypad')) await p.evaluate(() => document.querySelector('#dlg-keypad').close());
      await darts(p, '> 20 20 1');
      const s1 = await state(p); await frei(p);
      await p.evaluate(() => window.dartcam.master.enterTotal(60));
      const s2 = await state(p);
      ok('Summe nach gewonnenem Leg: nächstes Leg beginnt, Summe wird eingetragen', s2.leg === 2 && s2.scores.includes(41), JSON.stringify([s1, s2]));
      await darts(p, '> T20 D20 1');
      const fin = (await state(p)).fin;
      if (!fin) await darts(p, '> 0 0 0 > 20 20 1');
      await frei(p);
      await p.click('#dart-pad [data-key="20"]');
      ok('Dart nach dem Spielende: Hinweis statt Stille', (await state(p)).fin && /beendet/.test(await toastText(p)), await toastText(p));
      await p.evaluate(() => { document.querySelector('#toast').textContent = ''; window.dartcam.master.enterTotal(60); });
      ok('Summe nach dem Spielende: Hinweis statt „nicht möglich“', /beendet/.test(await toastText(p)), await toastText(p));
      await start(p, { mode: 'cricket', cricketVariant: 'standard', legsToWin: 1 }, ['Anna', 'Ben']);
      ok('Manueller Modus, Cricket: kein Summen-Knopf (dort nicht möglich)', !(await p.isVisible('#btn-keypad')));
      await start(p, X01, ['Anna', 'Ben']);
      ok('… bei X01 ist er da', await p.isVisible('#btn-keypad'));
      return p;
    },

    async ausbullen() {
      const p = await open();
      await start(p, X01, ['Anna', 'Ben'], 'bull');
      ok('Ausbullen: Tastenfeld ausgeblendet (es gilt nur die Scheibe)', (await state(p)).phase === 'bulloff' && !(await p.isVisible('#dart-pad-wrap')));
      await p.evaluate(() => { const m = window.dartcam.master; m.bullRecord({ point: { x: 30, y: 0 }, source: 'manual' }); window.__ev.length = 0; m.nextGuard = null; m.onApiCommand({ cmd: 'next' }, 'test'); m.onApiCommand({ cmd: 'commit' }, 'test'); });
      const s = await state(p);
      ok('… „Weiter“ und „Jetzt werten“ von außen ändern das Spiel nicht', s.phase === 'bulloff' && s.cur === 0 && s.turns === 0 && !(await types(p)).includes('turn_completed'), JSON.stringify([s, await types(p)]));
      await p.evaluate(() => window.dartcam.master.onApiCommand({ cmd: 'undo' }, 'test'));
      ok('… „Rückgängig“ von außen nimmt den Bull-Wurf zurück', await p.evaluate(() => window.dartcam.master.bull.throws.size) === 0);
      return p;
    },

    async bot() {
      const p = await open();
      await start(p, X01, ['Anna', { name: 'Bot', bot: 3 }]);
      await darts(p, '20 20 20 >');
      // Bot-Aufnahme ohne Wartezeit durchspielen
      await p.evaluate(() => { const m = window.dartcam.master; clearTimeout(m.botTimer); m.botTimer = null; for (let i = 0; i < 3; i++) { m.addDart({ number: 1, multiplier: 1, score: 1, name: 'S1' }, { source: 'bot' }); clearTimeout(m.botTimer); m.botTimer = null; } m.nextGuard = null; m.action({ kind: 'next' }); });
      const s1 = await state(p);
      await p.click('#btn-undo');
      const s2 = await state(p);
      ok('Gegen den Bot: „Rückgängig“ führt zur eigenen letzten Aufnahme', s1.cur === 0 && s1.turns === 2 && s2.cur === 0 && s2.turns === 0 && s2.darts.length === 3, JSON.stringify([s1, s2]));
      await p.waitForTimeout(3500);
      const s3 = await state(p);
      ok('… und der Bot spielt nicht dazwischen', s3.cur === 0 && s3.darts.length === 3, JSON.stringify(s3));
      // „Weiter“ während der Bot wirft darf seine Aufnahme nicht abschneiden
      await darts(p, '>');
      await p.evaluate(() => { const m = window.dartcam.master; clearTimeout(m.botTimer); m.botTimer = null; m.addDart({ number: 1, multiplier: 1, score: 1, name: 'S1' }, { source: 'bot' }); m.nextGuard = null; });
      await p.click('#btn-next');
      const s4 = await state(p);
      ok('„Weiter“ während der Bot wirft: seine Aufnahme bleibt', s4.cur === 1 && s4.darts.length === 1, JSON.stringify(s4));
      return p;
    },

    async schnittstelle() {
      const p = await open();
      await start(p, X01, ['Anna', 'Ben']);
      const api = (c) => p.evaluate((x) => window.dartcam.master.onApiCommand(x, 'test'), c);
      await api({ cmd: 'dart', number: 99, multiplier: 7 }); await api({ cmd: 'dart', number: 25, multiplier: 3 });
      ok('Schnittstelle: unmögliche Darts werden verworfen', (await state(p)).darts.length === 0, JSON.stringify(await state(p)));
      await api({ cmd: 'dart', number: 0 }); await api({ cmd: 'dart', number: 20, multiplier: 3 });
      ok('… gültige zählen (auch „daneben“)', (await state(p)).darts.join() === 'Miss,T20', (await state(p)).darts.join());
      await start(p, X01, ['Anna', 'Ben']);
      await p.evaluate(() => { window.__ev.length = 0; });
      await api({ cmd: 'commit' });
      ok('„Jetzt werten“ ohne Darts meldet keine leere Aufnahme', !(await types(p)).includes('turn_completed'));
      await api({ cmd: 'setMode', mode: 'detect' });
      await api({ cmd: 'newGame', config: { startScore: 301, players: ['Cem', 'Dana'] } });
      let r = await p.evaluate(() => { const m = window.dartcam.master; return { mode: m.mode, detect: window.dartcam.settings.detectOnly, box: document.querySelector('#api-detect-only').checked, names: m.game.state.players.map((x) => x.name), score: m.game.state.players[0].score }; });
      ok('Neues Spiel im Modus „nur erkennen“ schaltet diesen richtig ab', r.mode === 'local' && !r.detect && !r.box && r.names.join() === 'Cem,Dana' && r.score === 301, JSON.stringify(r));
      await api({ cmd: 'newGame', config: { players: 'Unsinn', legsToWin: 'x', outMode: 'quer' } });
      r = await p.evaluate(() => { const m = window.dartcam.master, c = m.game.config; return { names: m.game.state.players.map((x) => x.name), legs: c.legsToWin, out: c.outMode }; });
      ok('Unsinnige Angaben: Spiel startet trotzdem mit brauchbaren Werten', r.names.length >= 1 && r.legs === 1 && r.out === 'double' && !p.errs.length, JSON.stringify([r, p.errs]));
      await start(p, X01, ['Anna', 'Ben']);
      await p.evaluate(() => { window.__ev.length = 0; });
      await darts(p, 'T20 5');
      await p.evaluate(() => { const m = window.dartcam.master; m.action({ kind: 'correct', index: 1, n: 20, m: 1 }); m.nextGuard = null; m.action({ kind: 'undo' }); });
      const ids = await p.evaluate(() => { const o = {}; for (const e of window.__ev) if (/^dart_/.test(e.t)) (o[e.t] ||= []).push(e.x.dartId ?? 'fehlt'); return o; });
      const [d1, d2] = ids.dart_detected || [];
      ok('Jeder Dart hat eine feste Kennung – auch in Korrektur und Rücknahme', !!d1 && d1 !== 'fehlt' && d1 !== d2 && ids.dart_corrected?.join() === d2 && ids.dart_removed?.join() === d2, JSON.stringify(ids));
      return p;
    },

    async kaputteEinstellungen() {
      const p = await open(null, { data: { settings: { speech: false, commitDelay: false, game: { players: 'abc', participants: 7, startScore: 'x' } } } }).catch((e) => ({ fehler: e.message }));
      ok('Beschädigte Spiel-Einstellungen im Speicher verhindern den Start nicht', !p.fehler && !p.errs.length, p.fehler || JSON.stringify(p.errs));
      return p.fehler ? null : p;
    },

    async sicherung() {
      const p = await open();
      await p.evaluate(() => window.dartcam.master.playerStore.create('Alt'));
      const text = JSON.stringify(await p.evaluate(async () => {
        const { createBackup } = await import('/js/backup.js');
        const { PlayerStore } = await import('/js/players.js');
        let d = null; const s = new PlayerStore({ load: () => null, save: (x) => { d = x; } }); s.create('Zoe');
        return createBackup({ players: d });
      }));
      await p.setInputFiles('#backup-file', { name: 'sicherung.json', mimeType: 'application/json', buffer: Buffer.from(text) });
      await p.waitForSelector('#dlg-restore[open]');
      await p.click('#dlg-restore button[value="replace"]');
      // bis zum Neustart (0,9 s) speichert die laufende App noch ihren alten Stand
      await p.evaluate(() => { try { window.dartcam.master.playerStore.create('Dazwischen'); } catch { /* egal */ } });
      await p.waitForEvent('load', { timeout: 5000 }).catch(() => {});
      await p.waitForFunction(() => window.dartcam?.master?.game);
      const names = await p.evaluate(() => window.dartcam.master.playerStore.list().map((x) => x.name));
      ok('Sicherung ersetzen: der alte Stand überschreibt sie nicht mehr', names.join() === 'Zoe', names.join());
      return p;
    },

    async kameraAus() {
      const PTS = [{ x: 0.5, y: 0.168 }, { x: 0.81125, y: 0.5 }, { x: 0.5, y: 0.832 }, { x: 0.18875, y: 0.5 }];
      const p = await open({ camRes: 'hd' }, { data: { 'calib.local': { points: PTS } } });
      await p.evaluate(() => { window.__warn = []; const t = document.querySelector('#toast'); new MutationObserver(() => { if (/kein Bild mehr/.test(t.textContent)) window.__warn.push(t.textContent); }).observe(t, { childList: true, characterData: true, subtree: true }); });
      const scoring = () => p.waitForFunction(() => window.dartcam.master.scoringCamIds().length === 1 && [...(window.dartcam.master.scorerState?.values() || [])].some((v) => v.ok), null, { timeout: 12000 }).then(() => true).catch(() => false);
      await p.evaluate(() => document.querySelector('#btn-local-cam').click());
      ok('Kamera läuft und wertet', await scoring(), await msg(p));
      await p.evaluate(() => document.querySelector('#btn-local-cam').click());
      await p.waitForTimeout(5000);
      ok('Selbst gestoppte Kamera: keine Warnung „ohne Bild“', !(await p.evaluate(() => window.__warn.length)) && !/ohne Bild/.test(await msg(p)), await msg(p));
      await p.evaluate(() => document.querySelector('#btn-local-cam').click());
      await scoring();
      await p.evaluate(() => { window.__warn.length = 0; window.dartcam.master.setPlayMode('manual', { ask: false }); });
      await p.waitForTimeout(5000);
      ok('Wechsel in den manuellen Modus: ebenfalls keine Warnung', !(await p.evaluate(() => window.__warn.length)) && !/ohne Bild/.test(await msg(p)), JSON.stringify(await p.evaluate(() => window.__warn)));
      return p;
    },

    async kameraverwaltung() {
      const p = await open({ camRes: 'hd' });
      await p.click('.tab[data-tab="cams"]');
      // Alle 2 s wird neu gezeichnet – auch zwischen Drücken und Loslassen des Fingers
      const btn = p.locator('.cc-card [data-act="settings"]').first();
      await btn.scrollIntoViewIfNeeded();
      const box = await btn.boundingBox();
      await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await p.mouse.down();
      await p.evaluate(() => window.dartcam.master.camCenter.render());
      await p.mouse.up();
      await p.waitForTimeout(200);
      ok('Tipp auf „Einstellungen“ geht beim Neuzeichnen nicht verloren', await p.evaluate(() => document.querySelector('#cc-dialog').open));
      await p.evaluate(() => document.querySelector('#cc-dialog').close());
      // Kamera lässt sich nicht starten → „Alle verbinden“ darf sie nicht als erledigt melden
      await p.evaluate(() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('belegt', 'NotReadableError'); }; });
      await p.click('[data-global="connectAll"]');
      const text = await p.waitForFunction(() => { const t = document.querySelector('#toast').textContent; return /Alle Kameras verbinden:/.test(t) && t; }, null, { timeout: 8000 }).then((h) => h.jsonValue()).catch(() => 'keine Meldung');
      ok('„Alle Kameras verbinden“ zählt eine nicht gestartete Kamera als fehlgeschlagen', /0 Kameras erledigt · fehlgeschlagen/.test(text), text);
      return p;
    },

    async eingaben() {
      const p = await open({}, { mode: 'manual' });
      p.on('dialog', (d) => d.accept());
      await p.click('#btn-avg-calc');
      await p.fill('#calc-avg', '60.25');
      await p.click('#dlg-calc button[value=cancel]');
      ok('Rechner lässt sich mit krummem Schnitt schließen', await p.isHidden('#dlg-calc'));
      // Gastname + Enter (blaue Taste der iPad-Tastatur)
      await p.click('#btn-new-game');
      const before = await p.locator('#ng-participants li').count();
      await p.fill('#ng-guest', 'Clara');
      await p.press('#ng-guest', 'Enter');
      const after = await p.$$eval('#ng-participants li', (l) => l.map((x) => x.textContent.replace(/\s+/g, ' ').trim()));
      ok('Enter beim Gastnamen fügt den Gast hinzu (früher: Dialog zu, alles weg)', await p.isVisible('#dlg-newgame') && after.length === before + 1 && /Clara/.test(after.at(-1)), after.at(-1));
      // Zahl + Enter: nur die Eingabe beenden
      await p.fill('[name=legsToWin]', '3');
      await p.press('[name=legsToWin]', 'Enter');
      ok('Enter im Zahlenfeld bricht den Dialog nicht ab', await p.isVisible('#dlg-newgame') && await p.inputValue('[name=legsToWin]') === '3');
      await p.fill('[name=legsToWin]', '99');
      await p.press('[name=legsToWin]', 'Tab');
      ok('Unmögliche Zahl springt sichtbar auf den höchsten erlaubten Wert', await p.inputValue('[name=legsToWin]') === '21', await p.inputValue('[name=legsToWin]'));
      // Ungültiger Wert in einem ausgeblendeten Feld
      await p.evaluate(() => { document.querySelector('[name=legsToWin]').value = ''; });
      await p.selectOption('[name=mode]', 'cricket');
      await p.selectOption('[name=starter]', 'order'); // ohne Ausbullen
      await p.click('#ng-start');
      await p.waitForFunction(() => window.dartcam.master.game.config.mode === 'cricket', null, { timeout: 3000 }).catch(() => {});
      const g = await p.evaluate(() => ({ mode: window.dartcam.master.game.config.mode, open: document.querySelector('#dlg-newgame').open, n: window.dartcam.master.game.config.players.length }));
      ok('„Spiel starten“ geht auch, wenn ein ausgeblendetes Feld leer ist', g.mode === 'cricket' && !g.open && g.n === before + 1, JSON.stringify(g));
      // „Abbrechen“ und „Schließen“ gehen immer
      await p.click('#btn-new-game');
      await p.evaluate(() => { document.querySelector('[name=cricketLegs]').value = '0'; });
      await p.click('#dlg-newgame button[value=cancel]');
      ok('„Abbrechen“ geht auch mit ungültigem Wert', await p.isHidden('#dlg-newgame'));
      // Einstellungen: Enter verwirft nichts
      await p.click('#btn-settings');
      await p.fill('[name=commitSeconds]', '8');
      await p.press('[name=commitSeconds]', 'Enter');
      const stays = await p.isVisible('#dlg-settings');
      if (stays) await p.click('#dlg-settings button[value=ok]');
      const stored = () => p.evaluate(() => JSON.parse(localStorage.getItem('dartcam.settings')).commitSeconds);
      for (let i = 0; i < 20 && await stored() !== 8; i++) await p.waitForTimeout(50);
      const sec = await stored();
      ok('Einstellungen: Enter verwirft die Änderung nicht, „Speichern“ übernimmt sie', stays && sec === 8, `offen ${stays}, gespeichert ${sec}`);
      return p;
    },

    async kameranamen() {
      // Drei Namensfelder mit „Speichern“ daneben: Enter tut dasselbe
      const p = await open({ camRes: 'hd' });
      await p.click('.cc-card [data-act="settings"]');
      await p.fill('#cc-name', 'Links oben');
      await p.press('#cc-name', 'Enter');
      await p.waitForTimeout(200);
      const cam = await p.evaluate(() => ({ open: document.querySelector('#cc-dialog').open, head: document.querySelector('#cc-dlg-body b').textContent, card: document.querySelector('.cc-card').textContent.includes('Links oben') }));
      ok('Kameraname + Enter: gespeichert (früher: Dialog zu, Name weg)', cam.open && cam.head === 'Einstellungen: Links oben' && cam.card, JSON.stringify(cam));
      await p.click('#cc-dialog button[value=close]');
      await p.click('#bt-add-pedal');
      await p.fill('.bt-dev input[data-field=name]', 'Pedal rechts');
      await p.press('.bt-dev input[data-field=name]', 'Enter');
      ok('Name des Fußpedals + Enter: gespeichert und gleich zu sehen', await p.textContent('.bt-dev .bt-head b') === 'Pedal rechts', await p.textContent('.bt-dev .bt-head b'));
      await p.fill('.bt-dev input[data-field=name]', 'Pedal links');
      await p.$eval('.bt-dev [data-act=rename]', (e) => e.click()); // wie auf dem iPad: der Cursor bleibt beim Antippen im Feld
      ok('… ebenso mit „Speichern“, wenn der Cursor im Feld bleibt', await p.textContent('.bt-dev .bt-head b') === 'Pedal links', await p.textContent('.bt-dev .bt-head b'));
      await p.click('#usb-cams [data-usb="add"]');
      await p.waitForSelector('.usb-cam');
      await p.click('.usb-cam summary');
      await p.fill('.usb-cam input', 'Webcam rechts');
      await p.press('.usb-cam input', 'Enter');
      ok('Name der USB-Kamera + Enter: gespeichert', await p.textContent('.usb-cam-head b') === 'Webcam rechts', await p.textContent('.usb-cam-head b'));
      return p;
    },

    async kalibrierenOhneBild() {
      const p = await open({ camRes: 'hd' });
      await p.click('#btn-local-cam');
      await p.waitForFunction(() => window.dartcam.master.localCam?.running, null, { timeout: 8000 });
      await p.evaluate(() => { const v = window.dartcam.master.localCam.video; v.srcObject = null; }); // Kamera startet gerade neu
      await p.waitForFunction(() => !window.dartcam.master.localCam.video.videoWidth, null, { timeout: 4000 });
      await p.evaluate(() => { document.querySelector('#btn-local-calib').click(); });
      await p.waitForTimeout(150);
      ok('Kalibrieren ohne Kamerabild: Hinweis statt leerer Fläche', await p.locator('.calib-overlay').count() === 0 && /noch kein Bild/.test(await toastText(p)), await toastText(p));
      return p;
    },

    async kameraauswahl() {
      // Wie Safari: Nach jedem Öffnen der Seite sind Kennung und Name der Kameras verborgen, bis eine Kamera läuft.
      // (Die Kennungen bleiben dort über das Neuladen gleich; der Testbrowser würfelt sie jedes Mal neu → feste „cam-N“.)
      const p = await open({ camRes: 'hd' }, { init: () => {
        const md = navigator.mediaDevices, list = md.enumerateDevices.bind(md), gum = md.getUserMedia.bind(md);
        const real = async () => (await list()).filter((d) => d.kind === 'videoinput');
        let shown = false;
        md.getUserMedia = async (c) => {
          const want = c.video?.deviceId?.exact, cams = await real();
          const s = await gum(want ? { ...c, video: { ...c.video, deviceId: { exact: cams[Number(want.slice(4))]?.deviceId || 'fehlt' } } } : c);
          shown = true;
          const t = s.getVideoTracks()[0], get = t.getSettings.bind(t);
          t.getSettings = () => ({ ...get(), deviceId: `cam-${cams.findIndex((d) => d.deviceId === get().deviceId)}` });
          return s;
        };
        md.enumerateDevices = async () => (await real()).map((d, i) => ({ kind: d.kind, groupId: '', deviceId: shown ? `cam-${i}` : '', label: shown ? d.label : '' })).slice(0, shown ? 9 : 1);
      } });
      const opened = (view, cam) => p.waitForFunction(([v, c]) => { const n = window.dartcam[v][c]; return n?.running && n.track.getSettings().deviceId; }, [view, cam], { timeout: 8000 }).then((h) => h.jsonValue()).catch(() => 'läuft nicht');
      const choose = async (select, view, cam) => {
        await p.waitForFunction((q) => [...document.querySelector(q).options].filter((o) => o.value).length >= 3, select, { timeout: 8000 });
        const id = await p.evaluate((q) => [...document.querySelector(q).options].filter((o) => o.value)[2].value, select);
        await p.selectOption(select, id);
        await p.waitForFunction(([v, c, want]) => window.dartcam[v][c]?.running && window.dartcam[v][c].track.getSettings().deviceId === want, [view, cam, id], { timeout: 8000 });
        return id;
      };
      await p.click('.tab[data-tab="cams"]');
      await p.click('[data-global="rescan"]');
      const names = await p.waitForFunction(() => { const n = [...document.querySelector('#local-cam-select').options].filter((o) => o.value).length; return n >= 3 && n; }, null, { timeout: 4000 }).then((h) => h.jsonValue()).catch(() => 0);
      ok('„Alle Kameras neu suchen“ findet die Kameras auch, bevor eine läuft', names === 3, `${names} gefunden`);
      await p.click('#btn-local-cam');
      const main = await choose('#local-cam-select', 'master', 'localCam');
      await p.evaluate((id) => localStorage.setItem(`dartcam.calib.${id}`, JSON.stringify({ points: [{ x: 0.5, y: 0.2 }, { x: 0.8, y: 0.5 }, { x: 0.5, y: 0.8 }, { x: 0.2, y: 0.5 }], at: Date.now(), size: { w: 1280, h: 720 } })), main);
      await p.reload();
      const again = await opened('master', 'localCam');
      const st = await p.waitForFunction(() => { const m = window.dartcam.master, c = m.cams.get(m.mainCamId()); return c && { sel: document.querySelector('#local-cam-select').value, kalibriert: !!c.calibrated }; }, null, { timeout: 8000 }).then((h) => h.jsonValue());
      ok('Nach dem Neuladen startet die gewählte Kamera, nicht die Standardkamera', again === main, `gewählt ${main}, läuft ${again}`);
      ok('… mit ihrer Kalibrierung', st.kalibriert && st.sel === main, JSON.stringify({ kalibriert: st.kalibriert }));
      await p.evaluate((id) => localStorage.setItem(`dartcam.calib.${id}`, '{"points":[{"x":0.5}]}'), main);
      await p.reload();
      const broken = await p.waitForFunction(() => { const m = window.dartcam?.master, c = m?.cams.get(m.mainCamId()); return c && { kalibriert: !!c.calibrated }; }, null, { timeout: 8000 }).then((h) => h.jsonValue()).catch(() => null);
      ok('Beschädigte Kalibrierung: Kamera läuft trotzdem, gilt als nicht kalibriert', broken?.kalibriert === false, JSON.stringify(broken));
      // Dasselbe auf dem Zusatzgerät (iPhone)
      await p.goto(`${BASE}/#camera`);
      await p.reload();
      await p.click('#btn-cam-start');
      const second = await choose('#cam-select', 'camView', 'cam');
      await p.reload();
      await p.waitForFunction(() => window.dartcam?.camView?.cam, null, { timeout: 8000 });
      await p.waitForTimeout(300);
      await p.click('#btn-cam-start');
      const again2 = await opened('camView', 'cam');
      ok('Zusatzkamera: ebenso', again2 === second, `gewählt ${second}, läuft ${again2}`);
      // Kamera wirklich weg (abgezogen, neue Kennung) → Standardkamera, aber nie stillschweigend
      await p.evaluate(() => localStorage.setItem('dartcam.camDeviceSel', JSON.stringify('cam-7')));
      await p.reload();
      await p.waitForFunction(() => window.dartcam?.camView?.cam, null, { timeout: 8000 });
      await p.click('#btn-cam-start');
      const instead = await opened('camView', 'cam');
      ok('Gespeicherte Kamera gibt es nicht mehr: Standardkamera mit Hinweis', /^cam-[0-2]$/.test(instead) && /Gespeicherte Kamera nicht gefunden/.test(await toastText(p)) && await p.inputValue('#cam-select') === '', `läuft ${instead}, „${await toastText(p)}“`);
      return p;
    },

    // Umbenennen/Löschen in der Einzelansicht (auf dem iPhone liegen die Knöpfe der Tabelle außerhalb des Bildes)
    async spieleransicht() {
      const p = await open();
      p.removeAllListeners('dialog');
      let answer = 'Moritz';
      p.on('dialog', (d) => d.accept(d.type() === 'prompt' ? answer : undefined));
      await p.evaluate(() => { for (const n of ['Morits', 'Annabell']) window.dartcam.master.playerStore.create(n); });
      await p.click('#btn-players');
      await p.click('#pl-table a:text-is("Morits")');
      await p.click('#pl-detail [data-pl=rename]');
      const names = () => p.evaluate(() => ({ title: document.querySelector('#pl-detail h4').textContent, table: [...document.querySelectorAll('#pl-table a')].map((a) => a.textContent).sort().join(), stored: window.dartcam.master.playerStore.list().map((x) => x.name).sort().join() }));
      let n = await names();
      ok('Spieler in der Einzelansicht umbenannt: Überschrift, Tabelle und Speicher', n.title === 'Moritz' && n.table === 'Annabell,Moritz' && n.stored === n.table, JSON.stringify(n));
      answer = 'Annabell';
      await p.click('#pl-detail [data-pl=rename]');
      n = await names();
      ok('Name schon vergeben: bleibt, mit sichtbarer Meldung', n.title === 'Moritz' && n.stored === 'Annabell,Moritz' && await p.evaluate(() => document.querySelector('.toast').classList.contains('show') && !!document.querySelector('#dlg-players .toast')), await toastText(p));
      await p.click('#pl-detail [data-pl=delete]');
      ok('Spieler in der Einzelansicht gelöscht', await p.isHidden('#pl-detail') && (await names()).stored === 'Annabell', (await names()).stored);
      return p;
    },

    async messmodus() { // gefunden vom Zufallstippen: nachgetragener Dart ließ sich nicht mehr korrigieren
      const p = await open(); await start(p, X01, ['Anna', 'Ben']);
      const r = await p.evaluate(() => {
        const m = window.dartcam.master; m.activeCamCount = () => 1; m.measure.setActive(true, ''); const l = []; const mess = () => m.measure.stats().gesamt.nichtErkannt; const stand = (was) => l.push(`${was}: ${m.game.state.turn.darts.map((d) => d.name).join()} / ${mess()}`);
        m.manualDart({ number: 20, multiplier: 1, score: 20, name: 'S20' }); stand('nachgetragen');
        m.action({ kind: 'correct', index: 0, n: 20, m: 3 }); stand('korrigiert');
        m.action({ kind: 'correct', index: 1, n: 5, m: 1 }); stand('zweiter Dart');
        m.undoLast(); stand('zurückgenommen'); m.undoLast(); stand('beide zurückgenommen'); return l;
      });
      ok('Messmodus: nachgetragenen Dart korrigieren und zurücknehmen, Zählung bleibt richtig', r.join(' · ') === 'nachgetragen: S20 / 1 · korrigiert: T20 / 1 · zweiter Dart: T20,S5 / 2 · zurückgenommen: T20 / 1 · beide zurückgenommen:  / 0', r.join(' · '));
      return p;
    },
    async abgleich() {
      const p = await open({ integration: { dartkamm_api: { on: true } }, commitDelay: true, commitSeconds: 5 });
      await p.evaluate(() => { window.dartcam.master.api.pageLink = true; }); // als wäre die App in eine eigene Seite eingebettet
      await start(p, X01, ['Anna', 'Ben']);
      await darts(p, 'T20 T20 >'); // „Weiter“ wertet nach dem Korrekturfenster bzw. sofort
      await p.evaluate(() => { const m = window.dartcam.master; m.commits.flush(); const a = m.transfer.get('dartkamm_api'); while (a.head) m.transfer.onAck({ eventId: a.head.msg.eventId, status: 'accepted' }); });
      const before = await state(p);
      await darts(p, 'T20'); // laufende Aufnahme, noch nicht gewertet
      const r = await p.evaluate(() => {
        const m = window.dartcam.master, id = m.game.config.id, live = m.game.state.players.map((x) => x.score), cur = m.game.state.current;
        const settled = live.map((x, i) => (i === cur ? x + 60 : x));
        const ext = (sc) => m.transfer.onExternalState({ matchId: id, players: m.game.config.players.map((name, i) => ({ name, score: sc[i] })) });
        return { settled: ext(settled)?.text ?? null, live: ext(live)?.text ?? null, wrong: ext([1, 2])?.text ?? null };
      });
      ok('Abgleich mitten in der Aufnahme: keine falsche „Abweichung“', r.settled === null && r.live === null && !!r.wrong, JSON.stringify({ ...r, before: before.scores }));
      const sent = await p.evaluate(() => { window.__ev.length = 0; window.dartcam.master.transfer.get('dartkamm_api').resolve('resend'); return window.__ev.map((e) => ({ t: e.t, s: e.x.state?.players.map((x) => x.score) })); });
      ok('„DartKamm-Stand erneut senden“: Stand ohne die laufende Aufnahme, nichts doppelt', sent.length === 1 && sent[0].t === 'score_resync' && sent[0].s.join() === '381,501', JSON.stringify(sent));
      return p;
    },
  };

  /** Bekommt eine leere Seite ohne die App im selben Browser ein Kamerabild? Bei zwei von fünf Gesamtläufen hing die künstliche Kamera. */
  const kameraHängt = async () => {
    const p = await (await lauf.getStore().b.newContext({ permissions: ['camera'] })).newPage();
    try {
      await p.goto(`${BASE}/robots.txt`);
      return await p.evaluate(() => Promise.race([
        new Promise((r) => { setTimeout(() => r(true), 6000); }),
        navigator.mediaDevices.getUserMedia({ video: true }).then((s) => {
          const v = document.createElement('video');
          v.muted = true; v.srcObject = s;
          return v.play();
        }).then(() => false),
      ]));
    } finally { await p.context().close(); }
  };

  /** Ein Teil im angegebenen Browser. Ergebnis: seine Prüfungen und ob die Kamera des Testbrowsers hing. */
  const teil = (name, fn, b) => lauf.run({ b, results: [], seite: null }, async () => {
    const { results } = lauf.getStore();
    try {
      const p = await fn();
      if (p) { ok(`${name}: keine Skriptfehler`, !p.errs.length, p.errs.join(' | ')); await p.context().close(); }
    } catch (e) { ok(`${name}: Ablauf vollständig`, false, `${String(e.message).split('\n')[0]} · Hinweis der App: ${await lauf.getStore().seite?.evaluate(() => document.querySelector('#toast')?.textContent).catch(() => '') || '–'}`); }
    return { results, hängt: /^kamera/.test(name) && results.some((r) => !r[0]) && await kameraHängt() };
  });

  const only = process.argv[2];
  const b = await starten();
  const results = (await Promise.all(Object.entries(teile).filter(([k]) => !only || k === only).map(async ([name, fn]) => {
    const r = await teil(name, fn, b);
    if (!r.hängt) return r.results;
    // Nur wenn auch die leere Seite kein Bild bekam: ein zweiter und letzter Versuch in einem neuen Browser
    console.log(`Hinweis: ${name} wiederholt – die künstliche Kamera des Testbrowsers lieferte auch ohne die App kein Bild`);
    const neu = await starten();
    try { return (await teil(name, fn, neu)).results; } finally { await neu.close(); }
  }))).flat();
  await b.close();
  console.log(results.map((r) => r[1]).join('\n'));
  const bad = results.filter((r) => !r[0]).length;
  console.log(`\n${results.length - bad} von ${results.length} bestanden`);
  process.exit(bad ? 1 : 0);
})();
