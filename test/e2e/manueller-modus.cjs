// Aufruf: node test/e2e/manueller-modus.cjs [Ordner für Bildschirmfotos]
// Braucht: App unter http://localhost:8080 (npm start).
//
// Abnahme „Manueller Dartmodus“:
//  A) iPhone hoch, frischer Speicher: Startbildschirm → „Manueller Dartmodus“ → „Spiel auswählen“ → 501, zwei Spieler.
//     Bekannte Folge mit Single/Double/Triple/Bull/Miss, Rückgängig, Korrigieren, Bust und Checkout. Zwischendurch
//     Startbildschirm → „Spiel fortsetzen“ und Neuladen. Dabei darf die App KEINE Kamera anfragen (getUserMedia,
//     enumerateDevices) und keine Verbindung nach außen öffnen (Kopplung/PeerJS).
//  B) Moduswechsel mitten im Spiel: Rückfrage, Spiel bleibt erhalten; Kamera-Treffer zählen im manuellen Modus nicht.
//  C) Sechs Bildschirmgrößen (iPhone SE/15/Pro Max hoch, iPhone quer, iPad hoch/quer): kein seitliches Scrollen,
//     alle Tasten ≥ 44 × 44 px, „Weiter“ ohne Scrollen sichtbar, Bildschirmfotos.
const { chromium } = require('playwright');
const path = require('path');

const BASE = 'http://localhost:8080';
const OUT = process.argv[2] || require('os').tmpdir();
const results = [];
const ok = (n, c, i = '') => { results.push(`${c ? 'OK    ' : 'FEHLER'} ${n}${i ? ' – ' + i : ''}`); };

// Standard-Einstellung „Korrekturfenster“: nach dem 3. Dart wartet die App (hier 30 s), „Weiter“ bestätigt den Besuch.
// Kamera-Zugriffe zählen (vor dem Laden der App)
const SPY = () => {
  window.__cam = { gum: 0, enumerate: 0 };
  const md = navigator.mediaDevices;
  if (md) {
    md.getUserMedia = () => { window.__cam.gum++; return Promise.reject(new DOMException('Test', 'NotAllowedError')); };
    md.enumerateDevices = () => { window.__cam.enumerate++; return Promise.resolve([]); };
  }
};

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const external = [];
  const newPage = async (viewport, { fresh = false, init = null } = {}) => {
    const ctx = await browser.newContext({ viewport, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('request', (r) => { if (!r.url().startsWith(BASE) && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) external.push(r.url()); });
    p.on('websocket', (w) => external.push('ws ' + w.url()));
    await p.addInitScript(SPY);
    if (fresh) await p.addInitScript(() => { if (!sessionStorage.getItem('t')) { sessionStorage.setItem('t', '1'); localStorage.clear(); localStorage.setItem('dartcam.settings', JSON.stringify({ speech: false, commitDelay: true, commitSeconds: 30 })); } });
    if (init) await p.addInitScript(init);
    return p;
  };
  const st = (p) => p.evaluate(() => {
    const m = window.dartcam.master; const s = m.summary();
    return { scores: s.players.map((x) => x.score), cur: s.current, darts: s.turn.darts.map((d) => d.name), bust: s.turn.bust, finished: s.finished, winner: s.winner, legs: s.players.map((x) => x.legs), mode: m.playMode };
  });

  // ------------------------------------------------------------------ A
  const p = await newPage({ width: 390, height: 844 }, { fresh: true });
  await p.goto(BASE + '/');
  ok('Startbildschirm: beide Modi zur Wahl', await p.isVisible('[data-play="manual"]') && await p.isVisible('[data-play="camera"]'));
  ok('ohne laufendes Spiel kein „Spiel fortsetzen“', !(await p.isVisible('#btn-home-resume')));
  await p.screenshot({ path: path.join(OUT, 'mm-start.png') });
  await p.click('[data-play="manual"]');
  await p.waitForSelector('#dlg-newgame[open]');
  ok('„Spiel auswählen“ öffnet sich', (await p.textContent('#dlg-newgame h3')) === 'Spiel auswählen');
  ok('Knopf heißt „Spiel starten“', (await p.textContent('#ng-start')) === 'Spiel starten');
  await p.selectOption('#form-newgame select[name="setsToWin"]', '2');
  ok('mit Sätzen heißt das Feld „Legs je Satz“', (await p.textContent('#ng-legs-label')) === 'Legs je Satz');
  await p.selectOption('#form-newgame select[name="setsToWin"]', '1');
  await p.selectOption('#form-newgame select[name="starter"]', 'order');
  await p.selectOption('#form-newgame select[name="startScore"]', '501');
  await p.click('#ng-start');
  await p.waitForTimeout(300);
  const ui = await p.evaluate(() => ({
    manual: document.querySelector('#view-master').classList.contains('manual-mode'),
    side: getComputedStyle(document.querySelector('.side-panel')).display,
    status: getComputedStyle(document.querySelector('#status-panel')).display,
    pad: !!document.querySelector('#pad-panel #dart-pad-wrap'),
    modeBtn: document.querySelector('#btn-play-mode').textContent,
  }));
  ok('Spielbildschirm im manuellen Modus: Tastenfeld da, keine Kamera-Bedienung', ui.manual && ui.side === 'none' && ui.status === 'none' && ui.pad, JSON.stringify(ui));
  const key = (k) => p.click(`#dart-pad [data-key="${k}"]`);
  const seq = async (...ks) => { for (const k of ks) await key(k); };
  const next = () => p.click('#btn-next');

  await seq('T', '20', 'T', '20', 'T', '20'); // 180
  let s = await st(p);
  ok('Besuch 1: T20 T20 T20 = 180 → 321', s.scores[0] === 321 && s.darts.join(' ') === 'T20 T20 T20', JSON.stringify(s));
  await next();
  await seq('S', '20', 'D', '20', '25'); // 85
  s = await st(p);
  ok('Besuch 2: Single/Double/25 = 85 → 416', s.scores[1] === 416 && s.darts.join(' ') === 'S20 D20 25', JSON.stringify(s));
  await next();
  await seq('T', '20', 'T', '20', 'T', '20');
  await next();
  const last = () => p.evaluate(() => [...document.querySelectorAll('#players .player')].map((el) => [...el.querySelectorAll('.p-last span')].map((x) => x.textContent)));
  let lr = await last();
  ok('letzte Runden neben dem Rest: A 180 · 180, B 85', JSON.stringify(lr) === '[["180","180"],["85"]]', JSON.stringify(lr));
  ok('letzte Runden blass (nicht so stark wie der Rest)', await p.evaluate(() => {
    const el = document.querySelector('#players .p-last'); const sc = document.querySelector('#players .p-score');
    const r1 = el.getBoundingClientRect(), r2 = sc.getBoundingClientRect();
    return Number(getComputedStyle(el).opacity) < 0.8 && parseFloat(getComputedStyle(el).fontSize) < parseFloat(getComputedStyle(sc).fontSize) && r1.left >= r2.right && r1.top < r2.bottom && r1.bottom > r2.top;
  }));
  // Rückgängig und Korrigieren
  await seq('T', '20');
  await p.click('#btn-undo');
  s = await st(p);
  ok('Rückgängig nimmt genau einen Dart zurück', s.scores[1] === 416 && s.darts.length === 0, JSON.stringify(s));
  await seq('T', '19');
  await p.click('#turn-darts .dart-box[data-i="0"]');
  ok('Dart antippen = Korrigieren (Hinweis im Besuch)', /korrigieren/i.test(await p.evaluate(() => document.querySelector('#visit-sum').textContent + document.querySelector('.toast')?.textContent)));
  await seq('T', '20');
  s = await st(p);
  ok('Korrigiert: T19 → T20', s.darts.join(' ') === 'T20' && s.scores[1] === 356, JSON.stringify(s));
  await seq('0', '0');
  s = await st(p);
  ok('Miss zählt 0', s.darts.join(' ') === 'T20 Miss Miss' && s.scores[1] === 356, JSON.stringify(s));
  await next();
  // Bust: 141 - 120 = 21, dann S20 → Rest 1 bei Double Out
  await seq('T', '20', 'T', '20', '20');
  s = await st(p);
  ok('Überworfen (Bust): Stand bleibt 141', s.bust && s.scores[0] === 141, JSON.stringify(s));
  ok('Bust-Meldung sichtbar', /Bust/.test(await p.textContent('#message')));
  await next();
  await seq('B', 'B', '0');
  s = await st(p);
  ok('Bull 50 zweimal = 100 → 256', s.scores[1] === 256 && s.darts.join(' ') === 'Bull Bull Miss', JSON.stringify(s));
  await next();
  // Wegnavigieren und zurück, Neuladen
  await p.click('#view-master [data-go="home"]');
  await p.waitForTimeout(150);
  const resume = await p.textContent('#btn-home-resume');
  ok('Startbildschirm: „Spiel fortsetzen“ mit Modus', await p.isVisible('#btn-home-resume') && /Manueller Dartmodus/.test(resume), resume);
  await p.click('#btn-home-resume');
  await p.waitForTimeout(150);
  s = await st(p);
  ok('fortgesetzt: Stand unverändert', s.scores.join('/') === '141/256' && s.cur === 0, JSON.stringify(s));
  await p.reload();
  await p.waitForFunction(() => window.dartcam?.master?.inited);
  s = await st(p);
  ok('nach Neuladen: manueller Modus, Stand unverändert', s.mode === 'manual' && s.scores.join('/') === '141/256' && s.cur === 0, JSON.stringify(s));
  lr = await last();
  ok('nach Neuladen: nur die letzten zwei Runden, neueste zuerst (A Bust · 180, B 100 · 60)', JSON.stringify(lr) === '[["Bust","180"],["100","60"]]', JSON.stringify(lr));
  // Checkout 141: T20 T19 D12
  await seq('T', '20', 'T', '19', 'D', '12');
  s = await st(p);
  ok('Checkout 141 (T20 T19 D12): Spiel gewonnen', s.finished && s.winner === 0 && s.legs[0] === 1 && s.scores[0] === 0, JSON.stringify(s));
  ok('Sieg-Meldung', /gewinnt/.test(await p.textContent('#message')));
  await p.screenshot({ path: path.join(OUT, 'mm-sieg.png') });
  const cam = await p.evaluate(() => window.__cam);
  ok('keine Kamera angefragt (getUserMedia/enumerateDevices)', cam.gum === 0 && cam.enumerate === 0, JSON.stringify(cam));
  ok('keine Verbindung nach außen (keine Kopplung/PeerJS)', external.length === 0, external.slice(0, 3).join(' '));
  ok('Kameradienste nicht gestartet', await p.evaluate(() => !window.dartcam.master.camServicesOn && !window.dartcam.master.usbCams && !window.dartcam.master.hub));

  // ------------------------------------------------------------------ B
  // nur beim ersten Laden setzen (Neuladen soll gespeicherte Änderungen zeigen)
  const MANUAL = () => { if (sessionStorage.getItem('m')) return; sessionStorage.setItem('m', '1'); localStorage.setItem('dartcam.playMode', JSON.stringify('manual')); localStorage.setItem('dartcam.settings', JSON.stringify({ speech: true, commitDelay: false, game: { mode: 'x01', startScore: 501, outMode: 'double', inMode: 'single', legsToWin: 1, starter: 'order', participants: [{ name: 'Anna' }, { name: 'Ben' }] } })); };
  const b = await newPage({ width: 1180, height: 820 }, { fresh: true, init: MANUAL });
  await b.goto(BASE + '/#master');
  await b.waitForFunction(() => window.dartcam?.master?.inited);
  ok('Gerät mit gespeichertem Modus startet im manuellen Modus', await b.evaluate(() => window.dartcam.master.playMode === 'manual'));
  for (const k of ['20', '5']) await b.click(`#dart-pad [data-key="${k}"]`);
  // Kamera-Treffer im manuellen Modus: nichts zählt
  const before = await st(b);
  await b.evaluate(() => {
    const m = window.dartcam.master;
    m.onCameraEvent({ type: 'dart', camId: 'test-cam', p: { x: 0, y: -103 }, t: Date.now() });
    m.onFusedDart({ point: { x: 0, y: -103 }, detectedAt: Date.now(), cams: ['test-cam'] }, []);
  });
  const after = await st(b);
  ok('Kamera-Treffer im manuellen Modus werden nicht gewertet', after.darts.join(' ') === before.darts.join(' ') && after.scores.join() === before.scores.join(), JSON.stringify(after));
  ok('iPad quer: Besuch über dem Tastenfeld', /Besuch/.test(await b.textContent('#visit-sum')) && await b.isVisible('#visit-sum'));
  // Wechsel abbrechen → bleibt manuell
  let dlgText = '';
  b.once('dialog', (d) => { dlgText = d.message(); d.dismiss(); });
  await b.click('#btn-play-mode');
  await b.waitForTimeout(150);
  ok('Moduswechsel mitten im Spiel fragt nach', /Spiel läuft/.test(dlgText) && /bleibt erhalten/.test(dlgText), dlgText);
  ok('abgebrochen: bleibt manuell', await b.evaluate(() => window.dartcam.master.playMode === 'manual'));
  b.once('dialog', (d) => d.accept());
  await b.click('#btn-play-mode');
  await b.waitForTimeout(300);
  const cm = await st(b);
  ok('Kameramodus: Spiel bleibt erhalten', cm.mode === 'camera' && cm.darts.join(' ') === 'S20 S5' && cm.scores.join() === before.scores.join(), JSON.stringify(cm));
  ok('Kameramodus: Kamera-Bedienung sichtbar, Tastenfeld wieder im Spielstand', await b.evaluate(() => getComputedStyle(document.querySelector('.side-panel')).display !== 'none' && !!document.querySelector('.score-panel #dart-pad-wrap') && window.dartcam.master.camServicesOn));
  b.once('dialog', (d) => d.accept());
  await b.click('#btn-play-mode');
  await b.waitForTimeout(200);
  ok('zurück in den manuellen Modus, Spiel unverändert', (await st(b)).mode === 'manual' && (await st(b)).darts.join(' ') === 'S20 S5');

  // Caller mit einem Tipp aus und wieder an (gemerkt, auch nach Neuladen); aus = keine Ansage
  await b.evaluate(() => { window.__said = []; window.speechSynthesis.speak = (u) => window.__said.push(u.text); });
  ok('Caller-Knopf zeigt „an“', (await b.textContent('#btn-caller')) === '🔊' && (await b.getAttribute('#btn-caller', 'aria-pressed')) === 'true');
  await b.click('#btn-caller');
  ok('ein Tipp: Caller aus', (await b.textContent('#btn-caller')) === '🔇' && await b.evaluate(() => JSON.parse(localStorage.getItem('dartcam.settings')).speech === false));
  await b.evaluate(() => window.dartcam.master.speaker.say('Test'));
  ok('Caller aus: keine Ansage', !(await b.evaluate(() => window.__said.includes('Test'))));
  await b.reload();
  await b.waitForFunction(() => window.dartcam?.master?.inited);
  ok('nach Neuladen weiter aus', (await b.textContent('#btn-caller')) === '🔇');
  await b.evaluate(() => { window.__said = []; window.speechSynthesis.speak = (u) => window.__said.push(u.text); });
  await b.click('#btn-caller');
  await b.evaluate(() => window.dartcam.master.speaker.say('Test'));
  ok('noch ein Tipp: Caller an, Ansage kommt', (await b.textContent('#btn-caller')) === '🔊' && await b.evaluate(() => window.__said.includes('Test')));

  // ------------------------------------------------------------------ C
  const sizes = [['iphone-se-hoch', 375, 667], ['iphone-hoch', 390, 844], ['iphone-max-hoch', 430, 932], ['iphone-quer', 844, 390], ['ipad-hoch', 820, 1180], ['ipad-quer', 1180, 820]];
  for (const [name, w, h] of sizes) {
    const q = await newPage({ width: w, height: h }, { fresh: true, init: MANUAL });
    await q.goto(BASE + '/#master');
    await q.waitForFunction(() => window.dartcam?.master?.inited);
    for (const k of ['T', '20', '20']) await q.click(`#dart-pad [data-key="${k}"]`);
    await q.evaluate(() => window.scrollTo(0, 0));
    await q.waitForTimeout(150);
    const m = await q.evaluate(() => {
      const els = [...document.querySelectorAll('#dart-pad button, #actions .btn, #btn-play-mode, #btn-caller, .vs-dart')].filter((e) => e.offsetParent);
      const small = els.map((e) => [e.dataset.key || e.id || e.className, e.getBoundingClientRect()]).filter(([, r]) => r.width < 44 || r.height < 44).map(([k, r]) => `${k} ${r.width | 0}×${r.height | 0}`);
      return { hScroll: document.documentElement.scrollWidth > innerWidth, small, nextBottom: Math.round(document.querySelector('#btn-next').getBoundingClientRect().bottom), ih: innerHeight, keys: els.length };
    });
    ok(`${name}: kein seitliches Scrollen`, !m.hScroll);
    ok(`${name}: alle Tasten ≥ 44 × 44 px (${m.keys} geprüft)`, m.small.length === 0, m.small.slice(0, 4).join(', '));
    ok(`${name}: „Weiter“ ohne Scrollen sichtbar`, m.nextBottom <= m.ih, `${m.nextBottom} ≤ ${m.ih}`);
    await q.screenshot({ path: path.join(OUT, `mm-${name}.png`) });
    // Spiel ohne Summen-Eingabe: „Σ Summe“ fehlt, „Weiter“ reicht trotzdem bis zum rechten Rand
    const gap = await q.evaluate(() => {
      window.dartcam.master.startMatch({ mode: 'atc' }, [{ name: 'Anna' }], 'order');
      const right = (s) => document.querySelector(s).getBoundingClientRect().right;
      return { sum: !document.querySelector('#btn-keypad').hidden, px: Math.round(right('#actions') - right('#btn-next')), wide: document.documentElement.scrollWidth > innerWidth };
    });
    ok(`${name}: ohne Summen-Eingabe keine Lücke neben „Weiter“`, !gap.sum && Math.abs(gap.px) <= 1 && !gap.wide, JSON.stringify(gap));
    await q.context().close();
  }

  ok('keine Seitenfehler', errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
  console.log(results.join('\n'));
  const bad = results.filter((r) => r.startsWith('FEHLER')).length;
  console.log(`\n${results.length - bad}/${results.length} Prüfungen bestanden`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
