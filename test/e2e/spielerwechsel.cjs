// Aufruf: node test/e2e/spielerwechsel.cjs [Ordner für Bildschirmfotos]        (App unter http://localhost:8080)
//
// Spielerwechsel im manuellen Dartmodus: Nach dem letzten Dart steht kurz der Name des nächsten Spielers im Bild, solange ist
// jede Eingabe gesperrt. Geprüft wird mit echten Klicks, Fingertipps und Tasten: Dauer, Ablauf der Animation, alle Eingabewege,
// schnelles Tippen, Leg- und Spielende, Bust, Rückgängig, Korrektur, neues Spiel, Verlassen, Moduswechsel, Bot, allein,
// 4 Spieler, lange Namen auf allen Größen, „Bewegung reduzieren“, eingefrorene Seite und alle Spielarten.
const { chromium } = require('playwright');
const path = require('path');
const { ok, ende, fehlerVon } = require('./pruefer.cjs')();
const BASE = process.env.BASE || 'http://localhost:8080';
const OUT = process.argv[2] || require('os').tmpdir();
// Nicht vom Spiel: Chromium kennt „bluetooth“ in der Kopfzeile nicht, ohne Zugangsschutz gibt es hier kein /_zugang/,
// und der Kameramodus (Moduswechsel) sucht den Verbindungsserver im Internet, das die Tests sperren
const BEKANNT = /Permissions-Policy header: Unrecognized feature: 'bluetooth'|404.*\/_zugang\/|peerjs/i;

(async () => {
  const b = await chromium.launch(); const errs = []; const konsole = [];
  const open = async ({ settings = {}, ...ctx } = {}) => {
    const c = await b.newContext({ viewport: { width: 1180, height: 820 }, ...ctx }); const p = await c.newPage();
    fehlerVon(p, errs); p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !BEKANNT.test(`${m.text()} ${m.location().url}`)) konsole.push(`${m.text()} ${m.location().url}`); });
    await p.addInitScript((s) => {
      if (!localStorage.getItem('dartcam.settings')) { localStorage.setItem('dartcam.settings', JSON.stringify({ speech: false, commitDelay: true, commitSeconds: 1, ...s })); localStorage.setItem('dartcam.playMode', '"manual"'); }
    }, settings);
    await p.goto(`${BASE}/#master`); await messen(p); return p;
  };
  /** Mitschrift in der Seite: wann die Einblendung kommt und geht, welche Aufnahmen gewertet werden. */
  const messen = async (p) => {
    await p.waitForFunction(() => window.dartcam?.master?.inited);
    await p.evaluate(() => {
      const m = window.dartcam.master; const w = window.__w = { zeiten: [], gewertet: [] };
      new MutationObserver(() => { const box = document.querySelector('#turn-change'); w.zeiten.push({ t: performance.now(), an: !box.hidden, name: document.querySelector('#turn-change-name').textContent }); })
        .observe(document.querySelector('#turn-change'), { attributes: true, attributeFilter: ['hidden'] });
      const send = m.api.send.bind(m.api); m.api.send = (type, d) => { if (type === 'turn_completed') w.gewertet.push(`${d.player?.name} ${d.score}`); return send(type, d); };
    });
  };
  const spiel = (p, namen, cfg = {}) => p.evaluate(([n, c]) => { const m = window.dartcam.master; m.startMatch({ mode: 'x01', startScore: 501, legsToWin: 1, ...c }, n.map((x) => (typeof x === 'string' ? { name: x } : x)), 'order'); window.__w.zeiten.length = 0; window.__w.gewertet.length = 0; }, [namen, cfg]);
  const st = (p) => p.evaluate(() => { const m = window.dartcam.master, s = m.game.state; return { cur: s.current, darts: s.turn.darts.map((d) => d.name).join(' '), rest: s.players.map((x) => x.score).join('/'), n: s.turns.length, an: m.turnChange.active, box: !document.querySelector('#turn-change').hidden, next: m.game.actions.filter((a) => a.type === 'next').length, akt: m.game.actions.length, mult: m.dartPad.mult, leg: s.legNo, legOver: s.legOver, aus: s.finished, name: document.querySelector('#turn-change-name').textContent, label: document.querySelector('#turn-change-label').textContent }; });
  const J = (o) => JSON.stringify(o);
  const taste = (k) => `#dart-pad [data-key="${k}"]`;
  const tippe = async (p, ...ks) => { for (const k of ks) await p.click(taste(k)); };
  const fertig = (p) => p.waitForFunction(() => !window.dartcam.master.turnChange.active);
  const foto = (p, n) => p.screenshot({ path: path.join(OUT, `sw-${n}.png`) });

  // ------------------------------------------------------------------ 1 Ablauf und Dauer
  let p = await open(); await spiel(p, ['Anna', 'Ben']);
  await tippe(p, 'T', '20', '20'); let s = await st(p);
  ok('nach zwei Darts kein Übergang', !s.an && !s.box && s.darts === 'T20 S20', J(s));
  await tippe(p, '5'); s = await st(p);
  ok('dritter Dart zählt, Übergang läuft, Anna ist noch eingetragen (Ben noch nicht dran)', s.an && s.box && s.darts === 'T20 S20 S5' && s.cur === 0 && s.rest === '416/501', J(s));
  ok('Name des nächsten Spielers steht groß im Bild', s.name === 'Ben' && s.label === 'Nächster Spieler');
  ok('auch als Text für Vorleser', await p.evaluate(() => document.querySelector('#turn-change-live').textContent) === 'Nächster Spieler: Ben');
  await fertig(p); s = await st(p);
  ok('danach ist Ben dran, genau einmal weitergeschaltet, Einblendung weg', s.cur === 1 && s.next === 1 && s.n === 1 && !s.box && s.darts === '', J(s));
  let z = await p.evaluate(() => window.__w.zeiten); const dauer = z[1].t - z[0].t;
  ok('Dauer 800–1000 ms (gemessen an der Einblendung)', z.length === 2 && dauer >= 800 && dauer <= 1000, `${Math.round(dauer)} ms`);
  await tippe(p, '20'); s = await st(p);
  ok('danach zählt der nächste Tipp normal für Ben', s.cur === 1 && s.darts === 'S20' && s.rest === '416/481', J(s));
  await p.click('#btn-undo'); await p.waitForTimeout(1800); await p.click('#btn-next'); s = await st(p);
  ok('„Weiter“ aus Gewohnheit, 2 s nach dem Wechsel: Ben wird nicht mit 0 übersprungen, die App sagt warum', s.cur === 1 && s.next === 1 && /Schon weitergeschaltet/.test(await p.textContent('#toast')), J(s));
  await tippe(p, '20');
  ok('Aufnahme genau einmal gewertet', J(await p.evaluate(() => window.__w.gewertet)) === '["Anna 85"]');

  // ------------------------------------------------------------------ 2 Animation: an festen Zeitpunkten angehalten
  await tippe(p, '20', '20');
  const bild = await p.evaluate(() => {
    const el = document.querySelector('#turn-change-name'), veil = document.querySelector('#turn-change'); const an = [...el.getAnimations(), ...veil.getAnimations()]; an.forEach((a) => a.pause());
    const blur = () => Number((getComputedStyle(el).filter.match(/blur\(([\d.]+)px/) || [0, 0])[1]);
    // sichtbar ist der Name mit der Deckkraft beider Ebenen; Unschärfe im Verhältnis zur Schriftgröße
    const o = () => +(getComputedStyle(el).opacity * getComputedStyle(veil).opacity).toFixed(2), em = parseFloat(getComputedStyle(el).fontSize);
    return { n: an.length, ms: an.map((a) => a.effect.getTiming().duration), w: [0, 60, 150, 350, 650, 720, 850, 949].map((t) => { an.forEach((a) => { a.currentTime = t; }); return { t, o: o(), b: +(blur() / em).toFixed(3) }; }) };
  });
  const [w0, w60, w150, w350, w650, w720, w850, w949] = bild.w;
  ok('blendet in 150 ms weich ein', w0.o === 0 && w60.o > 0.2 && w60.o < 0.8 && w150.o > 0.95, J(bild.w.slice(0, 3)));
  ok('steht erst voll und scharf', w350.o === 1 && w350.b === 0, J(w350));
  ok('verschwimmt leicht, während er noch voll da ist', w650.o === 1 && w650.b > 0.03 && w650.b < 0.07 && w720.o > 0.98 && w720.b > w650.b, J([w650, w720]));
  ok('löst sich erst am Ende weich auf', w850.o > 0.3 && w850.o < 0.8 && w949.o < 0.03 && w949.b <= 0.1, J([w850, w949]));
  ok('Animation so lang wie die Sperre', bild.ms.every((x) => x === 950), J(bild.ms));
  await fertig(p);

  // ------------------------------------------------------------------ 3 alle Eingabewege während des Übergangs
  await spiel(p, ['Anna', 'Ben']); await tippe(p, '1', '1', '1');
  const vorher = await st(p);
  const danach = await p.evaluate(() => {
    const m = window.dartcam.master; const q = (x) => document.querySelector(x); const T20 = { number: 20, multiplier: 3, score: 60, name: 'T20' };
    for (const k of ['20', '25', 'B', '0', 'D', 'T', 'S', 'T', '19']) q(`#dart-pad [data-key="${k}"]`).click();
    q('#btn-next').click(); q('#btn-next').click(); q('#btn-keypad').click();
    for (const el of document.querySelectorAll('#turn-darts .dart-box, #visit-sum [data-vi]')) el.click();
    m.onBoardTap(T20, { x: 0, y: -103 }); m.manualDart(T20); m.addDart(T20, { source: 'manual' }); m.enterTotal(60);
    for (const cmd of [{ cmd: 'dart', segment: 'T20' }, { cmd: 'next' }, { cmd: 'commit' }, { cmd: 'commit' }, { cmd: 'correct', index: 2, segment: 'T20' }]) m.onApiCommand(cmd, 'test');
    for (const a of [{ kind: 'dart', n: 20, m: 3 }, { kind: 'total', s: 60 }, { kind: 'next' }, { kind: 'correct', index: 0, n: 20, m: 3 }, { kind: 'unknown' }, { kind: 'flag', index: 0 }]) m.action(a);
    m.externalLeg(1); m.adoptRest(1, 5); m.advanceTurn();
    return { sel: m.selected, dlg: !!q('dialog[open]') };
  });
  s = await st(p);
  ok('Tasten, Weiter, Σ, Dart-Felder, Scheibe, Summe, Schnittstelle, Buchungen: nichts ändert sich', J(s) === J(vorher) && danach.sel === -1 && !danach.dlg, `${J(s)} ${J(danach)}`);
  await p.focus(taste('20')); await p.keyboard.press('Enter'); await p.keyboard.press('Space');
  ok('Tastatur (Enter, Leertaste) zählt nicht', J(await st(p)) === J(vorher));
  ok('gesperrte Tasten sind für Vorleser als gesperrt gekennzeichnet, der Fokus bleibt', await p.evaluate(() => [...document.querySelectorAll('#dart-pad button, #btn-next, #btn-keypad')].every((x) => x.getAttribute('aria-disabled') === 'true') && document.activeElement?.dataset.key === '20'));
  await fertig(p); s = await st(p);
  ok('danach: Ben dran, leer, Single gewählt, einmal gewechselt', s.cur === 1 && s.darts === '' && s.mult === 1 && s.next === 1 && s.rest === '498/501' && J(await p.evaluate(() => window.__w.gewertet)) === '["Anna 3"]', J(s));
  ok('Kennzeichnung „gesperrt“ ist wieder weg', await p.evaluate(() => !document.querySelector('#view-master [aria-disabled]')));

  // ------------------------------------------------------------------ 4 schnelles Tippen
  await spiel(p, ['Anna', 'Ben']);
  const r = await p.locator(taste('20')).boundingBox(); const x = r.x + r.width / 2, y = r.y + r.height / 2;
  const t0 = Date.now(); let klicks = 0; while (Date.now() - t0 < 800) { await p.mouse.click(x, y); klicks++; }
  s = await st(p);
  ok(`${klicks} Klicks in 0,8 s auf die 20: genau drei Darts für Anna, keiner für Ben`, s.akt === 3 && s.rest === '441/501' && s.an, J(s));
  await fertig(p); s = await st(p); z = await p.evaluate(() => window.__w.zeiten);
  ok('nur ein Übergang, nur ein Wechsel', s.next === 1 && s.cur === 1 && z.filter((q) => q.an).length === 1, J(z.map((q) => [q.an, q.name])));
  await tippe(p, '1', '1', '1'); await p.mouse.move(x, y); await p.mouse.down(); await fertig(p); await p.mouse.up(); s = await st(p);
  ok('Finger während der Sperre aufgesetzt, erst danach losgelassen: zählt nicht', s.cur === 0 && s.darts === '', J(s));
  await p.mouse.click(x, y); s = await st(p);
  ok('… der nächste Tipp zählt', s.darts === 'S20', J(s));
  await tippe(p, '1'); await p.focus(taste('3')); await p.keyboard.down('Enter'); for (let i = 0; i < 45; i++) { await p.keyboard.down('Enter'); await p.waitForTimeout(30); } await p.keyboard.up('Enter'); s = await st(p);
  ok('gehaltene Enter-Taste über den ganzen Übergang: ein Dart, keiner für den Nächsten', s.cur === 1 && s.darts === '' && s.n === 3, J(s));

  // ------------------------------------------------------------------ 5 Leg- und Spielende, Bust
  await spiel(p, ['Anna', 'Ben'], { startScore: 101, legsToWin: 2 }); await tippe(p, 'T', '20', '1'); await p.dblclick(taste('0')); s = await st(p);
  ok('Doppeltipp auf den dritten Dart: nur einmal gezählt', s.darts === 'T20 S1 Miss' && s.an, J(s));
  await fertig(p); await tippe(p, '1', '1', '1'); await fertig(p); await tippe(p, '20', '10', 'D'); await p.evaluate(() => { window.__w.zeiten.length = 0; }); await p.dblclick(taste('5')); await p.evaluate(() => { const m = window.dartcam.master; m.onBoardTap({ number: 20, multiplier: 1, score: 20, name: 'S20' }, { x: 0, y: -130 }); m.enterTotal(20); }); s = await st(p);
  ok('Leg mit dem dritten Dart gewonnen: kein Übergang, kein Zeitgeber', s.legOver && !s.aus && !s.an && !s.box && s.leg === 1, J(s));
  ok('… und ein versehentlicher zweiter Tipp (Taste, Scheibe, Summe) beginnt nicht das nächste Leg', s.akt === 11 && s.darts === 'S20 S10 D5' && s.leg === 1, J(s));
  await p.waitForTimeout(1100); await p.click('#btn-next'); s = await st(p);
  ok('„Weiter“ beginnt das nächste Leg wie bisher', s.leg === 2 && !s.legOver && s.rest === '101/101' && !(await p.evaluate(() => window.__w.zeiten.length)), J(s));
  await spiel(p, ['Anna', 'Ben'], { startScore: 101 }); await tippe(p, 'T', '20', '1'); await tippe(p, 'D'); await p.dblclick(taste('20')); await p.waitForTimeout(1100); s = await st(p); z = await p.evaluate(() => window.__w.zeiten);
  ok('Spiel mit dem dritten Dart gewonnen: kein Übergang, Siegmeldung wie bisher', s.aus && !s.an && !z.length && /Anna gewinnt/.test(await p.textContent('#message')) && await p.isVisible('#match-stats'), J(s));
  await spiel(p, ['Anna', 'Ben'], { startScore: 101 }); await tippe(p, 'T', '20', 'T', '20'); s = await st(p);
  ok('Überworfen mit dem zweiten Dart: Übergang nennt den Grund', s.an && s.label === 'Überworfen · Nächster Spieler' && s.name === 'Ben' && s.rest === '101/101', J(s));
  await fertig(p); ok('… danach Ben', (await st(p)).cur === 1);

  // ------------------------------------------------------------------ 6 Rückgängig und Korrektur
  await spiel(p, ['Anna', 'Ben']); await tippe(p, '20', '20', '1'); await p.click('#btn-undo'); s = await st(p);
  ok('Rückgängig während des Übergangs: bricht ab und nimmt genau den dritten Dart zurück', !s.an && !s.box && s.darts === 'S20 S20' && s.cur === 0, J(s));
  await p.waitForTimeout(1300); s = await st(p);
  ok('… kein später Wechsel', s.cur === 0 && s.darts === 'S20 S20' && s.next === 0, J(s));
  await tippe(p, '5'); s = await st(p); ok('dritter Dart neu eingetragen: neuer Übergang', s.an && s.darts === 'S20 S20 S5', J(s));
  await fertig(p); await p.click('#btn-undo'); s = await st(p);
  ok('Rückgängig nach dem Übergang: Annas volle Aufnahme ist wieder da, ohne neuen Übergang', s.cur === 0 && s.darts === 'S20 S20 S5' && !s.an && s.next === 0, J(s));
  ok('… und die Meldung sagt, wie es weitergeht', /Aufnahme vollständig – „Weiter“/.test(await p.textContent('#message')), await p.textContent('#message'));
  await p.click('#turn-darts .dart-box[data-i="2"]'); await tippe(p, 'T', '5'); await p.waitForTimeout(2200); s = await st(p);
  ok('Dart korrigiert: kein ungewollter Wechsel, auch nicht nach der Korrekturzeit', s.cur === 0 && s.darts === 'S20 S20 T5' && !s.an && s.next === 0, J(s));
  await tippe(p, '20'); s = await st(p);
  ok('Tipp bei voller Aufnahme: zählt nicht für Ben, sondern zeigt erst, wer dran ist', s.an && s.name === 'Ben' && s.rest === '446/501', J(s));
  await fertig(p); s = await st(p); ok('… danach Ben mit leerer Aufnahme', s.cur === 1 && s.darts === '' && s.next === 1, J(s));
  await p.click('#btn-undo'); await p.click('#btn-next'); s = await st(p);
  ok('„Weiter“ bei voller Aufnahme schaltet sofort und einmal weiter', s.cur === 1 && s.next === 1 && !s.an, J(s));
  await p.click('#btn-undo'); await p.click('#btn-undo'); await p.click('#btn-undo'); s = await st(p); ok('mehrmals Rückgängig bleibt Dart für Dart', s.darts === 'S20' && s.cur === 0, J(s));
  await spiel(p, ['Anna', 'Ben'], { startScore: 101 }); await tippe(p, 'T', '20', '20'); await p.click('#turn-darts .dart-box[data-i="1"]'); await tippe(p, 'T', '20'); s = await st(p);
  ok('Korrektur macht aus zwei Darts ein Überworfen: erst die Korrekturzeit, kein sofortiger Übergang', !s.an && s.darts === 'T20 T20' && s.cur === 0, J(s));
  await p.waitForFunction(() => window.dartcam.master.turnChange.active); await fertig(p); ok('… dann der Übergang wie immer', (await st(p)).cur === 1);
  await spiel(p, ['Anna', 'Ben'], { startScore: 101 }); await tippe(p, 'T', '20', '20'); await p.click('#turn-darts .dart-box[data-i="1"]'); await tippe(p, 'T', '20'); await p.click('#btn-undo'); await p.waitForTimeout(2200); s = await st(p);
  ok('… und wird vorher ein Dart zurückgenommen, bleibt die Aufnahme offen (kein Wechsel mit nur einem Dart)', s.cur === 0 && s.darts === 'T20' && s.next === 0 && !s.an, J(s));
  await spiel(p, ['Anna']); await tippe(p, '1', '1', '1'); await p.click('#btn-undo'); await p.waitForTimeout(1300); s = await st(p);
  ok('allein: dritter Dart in der Korrekturzeit zurückgenommen → nicht nach zwei Darts gewertet', s.darts === 'S1 S1' && s.n === 0 && !(await p.evaluate(() => window.__w.gewertet.length)), J(s));
  await tippe(p, '5'); await p.waitForFunction(() => window.dartcam.master.game.state.turns.length === 1); ok('… neu eingetragen geht es nach der Korrekturzeit weiter', J(await p.evaluate(() => window.__w.gewertet)) === '["Anna 7"]');

  // ------------------------------------------------------------------ 7 Neues Spiel, Verlassen, Moduswechsel
  await spiel(p, ['Anna', 'Ben']); await tippe(p, '1', '1', '1'); await p.evaluate(() => { document.querySelector('#btn-new-game').click(); document.querySelector('#form-newgame [name=starter]').value = 'order'; document.querySelector('#ng-start').click(); });
  await p.waitForFunction(() => !document.querySelector('#dlg-newgame').open && window.dartcam.master.game.actions.length === 0); s = await st(p);
  ok('„Neues Spiel“ während des Übergangs: Einblendung sofort weg, frisches Spiel', !s.an && !s.box && s.akt === 0 && s.cur === 0 && s.rest === '501/501', J(s));
  await tippe(p, '20'); await p.waitForTimeout(1200); s = await st(p); ok('… der alte Zeitgeber ändert das neue Spiel nicht, die Eingabe ist frei', s.darts === 'S20' && s.next === 0 && s.cur === 0, J(s));
  await spiel(p, ['Anna', 'Ben']); await tippe(p, '1', '1', '1'); await fertig(p); await spiel(p, ['Cleo', 'Dora']); await p.click('#btn-next'); s = await st(p);
  ok('neues Spiel kurz nach einem Wechsel: „Weiter“ gilt sofort, der Schutz stammt nicht mehr aus dem alten Spiel', s.cur === 1 && s.n === 1, J(s));
  await spiel(p, ['Anna', 'Ben']); await tippe(p, '1', '1', '1'); await p.click('#view-master [data-go="home"]'); s = await st(p);
  ok('Startbildschirm während des Übergangs: abgebrochen', !s.an && !s.box, J(s));
  await p.waitForTimeout(1300); s = await st(p); ok('… und dort schaltet nichts von selbst weiter', s.cur === 0 && s.next === 0 && s.darts === 'S1 S1 S1', J(s));
  await p.click('#btn-home-resume'); s = await st(p); ok('zurück im Spiel: Der Übergang beginnt von vorn', s.an && s.name === 'Ben', J(s));
  await fertig(p); s = await st(p); ok('… danach Ben, einmal gewechselt', s.cur === 1 && s.next === 1, J(s));
  await tippe(p, '1', '1', '1'); p.once('dialog', (d) => d.dismiss()); await p.click('#btn-play-mode'); await fertig(p); ok('Moduswechsel abgelehnt: Übergang läuft normal zu Ende', (await st(p)).cur === 0);
  await tippe(p, '1', '1', '1'); p.once('dialog', (d) => d.accept()); await p.click('#btn-play-mode'); s = await st(p);
  ok('Moduswechsel während des Übergangs: Wechsel gleich erledigt, nichts bleibt hängen', !s.an && !s.box && s.cur === 1 && s.next === 3, J(s));
  await p.evaluate(() => { const m = window.dartcam.master; for (let i = 0; i < 3; i++) document.querySelector('#dart-pad [data-key="5"]').click(); return m.playMode; }); s = await st(p);
  ok('Kameramodus unverändert: kein Übergang', !s.an && !s.box, J(s)); await p.context().close();

  // ------------------------------------------------------------------ 8 neu geladen, eingefroren
  p = await open(); await spiel(p, ['Anna', 'Ben']); await tippe(p, '1', '1', '1'); await p.reload(); await messen(p); s = await st(p);
  ok('Neu geladen während des Übergangs: Aufnahme vollständig erhalten, nichts gesperrt', s.darts === 'S1 S1 S1' && !s.an && s.cur === 0, J(s));
  await tippe(p, '20'); s = await st(p); ok('… der erste Tipp zeigt, wer dran ist', s.an && s.name === 'Ben', J(s)); await fertig(p); ok('… weiter mit Ben', (await st(p)).cur === 1);
  await tippe(p, '1', '1', '1'); const cdp = await p.context().newCDPSession(p); await cdp.send('Debugger.enable'); await cdp.send('Debugger.pause'); await new Promise((q) => { setTimeout(q, 1500); }); await cdp.send('Debugger.resume'); await cdp.send('Debugger.disable');
  await fertig(p); s = await st(p); z = (await p.evaluate(() => window.__w.zeiten)).slice(-2); const eis = z[1].t - z[0].t;
  ok('App-Wechsel mitten im Übergang (Seite 1,5 s angehalten): danach genau ein Wechsel', eis > 1400 && s.cur === 0 && s.next === 2 && !s.box, `${Math.round(eis)} ms ${J(s)}`);

  // ------------------------------------------------------------------ 9 mehrere Spieler, allein, Bot, Summe
  const namen = ['Anna', 'Ben', 'Cem', 'Dora']; await spiel(p, namen); const folge = [];
  for (let i = 0; i < 9; i++) { await tippe(p, '20', '5', '1'); folge.push((await st(p)).name); await fertig(p); }
  s = await st(p); ok('vier Spieler, neun Aufnahmen: Reihenfolge und Namen stimmen', folge.join() === Array.from({ length: 9 }, (_, i) => namen[(i + 1) % 4]).join() && s.cur === 1 && s.next === 9, folge.join(' '));
  await spiel(p, ['Anna']); await tippe(p, '20', '20', '20', '5'); s = await st(p); ok('allein: kein Übergang, der nächste Tipp zählt gleich wie bisher', !s.an && s.darts === 'S5' && s.n === 1 && !(await p.evaluate(() => window.__w.zeiten.length)), J(s));
  await spiel(p, ['Anna', { name: 'Bot Bernd', bot: '3' }]); await tippe(p, '1', '1', '1'); s = await st(p); ok('vor dem Bot steht dessen Name', s.an && s.name === 'Bot Bernd', J(s)); await fertig(p);
  await p.waitForFunction(() => window.dartcam.master.turnChange.active, null, { timeout: 15000 }); s = await st(p); await p.evaluate(() => document.querySelector('#dart-pad [data-key="20"]').click());
  ok('nach der Aufnahme des Bots steht der Name des Menschen, Eingabe gesperrt', s.name === 'Anna' && s.cur === 1 && (await st(p)).akt === s.akt, J(s)); await fertig(p); ok('… danach Anna', (await st(p)).cur === 0);
  await p.click('#btn-undo'); await p.waitForTimeout(2500); s = await st(p);
  ok('Rückgängig nach dem Zug des Bots: eigene Aufnahme ist wieder da, der Bot wirft nicht einfach los', s.cur === 0 && s.darts === 'S1 S1 S1' && !s.an && s.next === 0, J(s));
  await tippe(p, '20'); s = await st(p); ok('… erst nach Tipp und Übergang ist der Bot dran', s.an && s.name === 'Bot Bernd', J(s));
  await spiel(p, ['Anna', 'Ben']); await p.click('#btn-keypad'); for (const k of ['6', '0']) await p.click(`#numpad button[value="${k}"]`); await p.dblclick('#numpad button[value="OK"]', { force: true }); s = await st(p);
  ok('Summe eingetragen: einmal gezählt, Übergang läuft', s.rest === '441/501' && s.akt === 1 && s.an && s.name === 'Ben', J(s)); await fertig(p); ok('… danach Ben', (await st(p)).cur === 1);
  await p.context().close();

  // ------------------------------------------------------------------ 10 alle Spielarten: Vorhersage gegen das, was wirklich kommt
  p = await open({ settings: { commitDelay: false } }); const ta = Date.now();
  const alle = await p.evaluate(() => {
    const m = window.dartcam.master; const out = { n: 0, falsch: [], ohne: 0, enden: 0, arten: {} }; let seed = 7; const rnd = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
    const arten = [{ mode: 'x01', startScore: 101, legsToWin: 2 }, { mode: 'cricket' }, { mode: 'cricket', cricketVariant: 'cutthroat' }, { mode: 'atc', atcHit: 'any', atcJump: true }, { mode: 'c121', coRounds: 2 }, { mode: 'cotrain', ctRounds: 3 }, { mode: 'bobs27' }, { mode: 'shanghai', shRounds: 7 }, { mode: 'halveit' }, { mode: 'highscore', hsRounds: 2 }];
    for (const cfg of arten) for (const wer of [2, 3]) {
      m.startMatch(cfg, ['Anna', 'Ben', 'Cem'].slice(0, wer).map((name) => ({ name })), 'order'); let guard = 0; const art = out.arten[cfg.mode] ||= { wechsel: 0, ende: 0 };
      while (!m.game.state.finished && guard++ < 600) {
        const g = m.game; if (g.state.legOver) { m.nextGuard = null; m.action({ kind: 'next' }); continue; }
        const n = rnd() < 0.75 ? 1 + Math.floor(rnd() * 20) : 25; m.addDart({ number: n, multiplier: n === 25 ? 1 + Math.floor(rnd() * 2) : 1 + Math.floor(rnd() * 3), score: 0, name: '' }, { source: 'manual' });
        if (!m.turnChange.active) continue;
        const zeigt = document.querySelector('#turn-change-name').textContent; const vor = g.state.current; m.finishTurnChange(); out.n++; art.wechsel++;
        if (g.state.finished || g.state.legOver || g.state.current === vor || g.state.players[g.state.current].name !== zeigt) out.falsch.push(`${cfg.mode}: ${zeigt}`);
      }
      if (m.game.state.finished) { out.enden++; art.ende++; } if (m.turnChange.active) out.falsch.push(`${cfg.mode}: Übergang nach dem Ende`);
    }
    return out;
  });
  ok(`alle Spielarten mit 2 und 3 Spielern: ${alle.n} Übergänge, immer der richtige Name, nie am Spielende`, alle.n > 300 && !alle.falsch.length && Object.values(alle.arten).every((a) => a.wechsel && a.ende), `${alle.falsch.slice(0, 3).join(' | ')} ${J(alle.arten)} ${Date.now() - ta} ms`);
  await p.context().close();

  // ------------------------------------------------------------------ 11 Größen und lange Namen (mit Fingertipps)
  const lang = ['WWWWWWWWWWWWWWWWWWWW', 'Maximilian-Alexander', 'Ö', 'Anna Lena Müller-Lü'];
  await Promise.all([['iPhone SE', 375, 667], ['iPhone 15', 393, 852], ['iPhone 15 quer', 852, 393], ['iPad hoch', 820, 1180], ['iPad quer', 1180, 820], ['iPad Slide Over', 320, 820], ['Rechner', 1920, 1080]].map(async ([n, w, h]) => {
    const p = await open({ viewport: { width: w, height: h }, hasTouch: true, isMobile: w < 1300 }); await spiel(p, lang); const schlecht = [];
    for (let i = 0; i < 4; i++) {
      for (const k of ['1', '1', '1']) await p.tap(taste(k));
      const m = await p.evaluate(([bw, bh]) => { // gegen die echte Bildschirmgröße – innerWidth wächst mit, wenn die Seite zu breit wird
        for (const a of document.querySelector('#turn-change').getAnimations({ subtree: true })) { a.pause(); a.currentTime = 350; }
        const el = document.querySelector('#turn-change-name'), r1 = el.getBoundingClientRect(), v = document.querySelector('#turn-change').getBoundingClientRect(); const range = document.createRange(); range.selectNodeContents(el); const r2 = range.getBoundingClientRect();
        return { name: el.textContent, drin: r1.left >= 0 && r1.right <= bw && r1.top >= 0 && r1.bottom <= bh, ganz: r2.width <= r1.width + 1 && r2.height <= r1.height + 6, mitte: Math.abs((r1.left + r1.right) / 2 - bw / 2) < 3, deckt: v.width >= bw - 1 && v.height >= bh - 1, px: Math.round(parseFloat(getComputedStyle(el).fontSize)), quer: document.documentElement.scrollWidth > bw };
      }, [w, h]);
      if (!m.drin || !m.ganz || !m.mitte || !m.deckt || m.quer || m.px < 28) schlecht.push(J(m)); if (i === 0) await foto(p, `${n.replace(/ /g, '-')}-lang`); if (i === 3) await foto(p, n.replace(/ /g, '-'));
      await fertig(p);
    }
    const s = await st(p); ok(`${n} (${w}×${h}): vier lange und kurze Namen ganz im Bild, mittig, Fingertipps zählen`, !schlecht.length && s.next === 4 && s.rest === '498/498/498/498', schlecht[0] || ''); await p.context().close();
  }));

  // ------------------------------------------------------------------ 12 „Bewegung reduzieren“
  p = await open({ reducedMotion: 'reduce' }); await spiel(p, ['Anna', 'Ben']); await tippe(p, '1', '1', '1');
  const ruhig = await p.evaluate(() => { const el = document.querySelector('#turn-change-name'); document.querySelector('#dart-pad [data-key="20"]').click(); return { an: document.querySelector('#turn-change').getAnimations({ subtree: true }).length, o: getComputedStyle(el).opacity, f: getComputedStyle(el).filter, name: el.textContent }; });
  await fertig(p); s = await st(p); z = await p.evaluate(() => window.__w.zeiten); const kurz = z[1].t - z[0].t;
  ok('„Bewegung reduzieren“: Name nur weich ein- und ausgeblendet, kein Verschwimmen, deutlich kürzer', ruhig.an === 1 && ruhig.o === '1' && ruhig.f === 'none' && ruhig.name === 'Ben' && kurz >= 550 && kurz < 700, `${J(ruhig)} ${Math.round(kurz)} ms`);
  ok('… Sperre und Wechsel wie sonst', s.cur === 1 && s.darts === '' && s.next === 1 && s.rest === '498/501', J(s));
  await p.context().close();

  // ------------------------------------------------------------------ 13 Caller: Der schnelle Wechsel schneidet keine Ansage ab
  p = await open({ settings: { speech: true, speechLang: 'de', speechLangV: 2, avgSpeech: 'turn', commitDelay: true, commitSeconds: 5 } });
  await p.evaluate(() => { // nachgebaute Sprachausgabe: jede Ansage dauert 1,1 s (länger als der Übergang), „cancel“ verwirft alles
    const synth = { reihe: [], gesagt: [], timer: null, getVoices: () => [], get speaking() { return this.reihe.length > 0; }, get pending() { return this.reihe.length > 1; }, lauf() { this.timer = setTimeout(() => { this.gesagt.push(this.reihe.shift()); this.timer = null; if (this.reihe.length) this.lauf(); }, 1100); }, speak(u) { this.reihe.push(u.text); if (!this.timer) this.lauf(); }, cancel() { clearTimeout(this.timer); this.timer = null; this.reihe = []; } };
    Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true }); window.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
  });
  await spiel(p, ['Anna', 'Ben']); await tippe(p, '20', '20'); await p.waitForTimeout(2300); await tippe(p, '5'); await p.waitForTimeout(3700); const gesagt = await p.evaluate(() => window.speechSynthesis.gesagt);
  ok('Ansagen vollständig: dritter Dart, Punkte der Aufnahme, dann der Schnitt', /^5 \| 45 \| .*Anna, Schnitt 45/.test(gesagt.slice(-3).join(' | ')), gesagt.join(' | '));
  ok('Konsole ohne Fehler und Warnungen', !konsole.length, konsole.slice(0, 3).join(' | '));
  await b.close(); ende(errs);
})().catch((e) => { console.error('FEHLER Abbruch:', e.stack); process.exit(1); });
