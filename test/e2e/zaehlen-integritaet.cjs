// Aufruf: node test/e2e/zaehlen-integritaet.cjs   (App unter http://localhost:8080)
//
// Zählen ohne Doppelungen im echten Browser (Chromium, Tastenfeld + eingespeiste Kamera-Meldungen):
//   - Spielansicht mehrmals verlassen und wieder öffnen → ein Tipp zählt genau einmal (keine doppelten Listener)
//   - Dritter Dart schaltet automatisch weiter, Spieler tippt aus Gewohnheit sofort „Weiter“ → Spieler 2 wird NICHT übersprungen
//   - absichtlich leere Aufnahme (später „Weiter“) bleibt möglich
//   - dieselbe Kamera-Meldung doppelt zugestellt → ein Dart
//   - zweite Kamera meldet denselben Dart verspätet → kein zweiter Dart
//   - Neuladen mitten in der Aufnahme → Stand unverändert, nichts doppelt
// Kamera-Meldungen werden hier eingespeist (keine echte Kamera) – das prüft die Verarbeitung, nicht die Bilderkennung.
const { chromium } = require('playwright');

(async () => {
  const b = await chromium.launch();
  const res = [];
  const ok = (n, c, i = '') => res.push(`${c ? 'OK    ' : 'FEHLER'} ${n}${i ? ' – ' + i : ''}`);
  const p = await (await b.newContext({ viewport: { width: 820, height: 1180 } })).newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await p.addInitScript(() => {
    if (!localStorage.getItem('dartcam.settings')) localStorage.setItem('dartcam.settings', JSON.stringify({ speech: false, commitDelay: false }));
  });
  await p.goto('http://localhost:8080/#master');
  await p.waitForFunction(() => window.dartcam?.master?.inited);
  const key = (k) => p.click(`#dart-pad [data-key="${k}"]`);
  const st = () => p.evaluate(() => { const m = window.dartcam.master; const g = m.game; return { cur: g.state.current, scores: g.state.players.map((x) => x.score), darts: m.summary().turn.darts.map((d) => d.name), actions: g.actions.length }; });
  const start = (await st()).scores[0];

  // 1) Ansicht mehrmals verlassen und wieder öffnen
  for (let i = 0; i < 3; i++) {
    await p.click('#view-master [data-go="home"]');
    await p.click('#view-home [data-play="camera"]'); // Kameramodus (ohne laufendes Spiel öffnet sich „Spiel auswählen“)
    await p.waitForTimeout(150);
    if (await p.isVisible('#dlg-newgame')) await p.click('#dlg-newgame button[value="cancel"]');
  }
  const navOk = await p.evaluate(() => document.querySelector('#view-master').classList.contains('active') && performance.getEntriesByType('navigation').length === 1);
  ok('Ansicht 3× verlassen und wieder geöffnet (ohne Neuladen)', navOk);
  let s = await st();
  const a0 = s.actions;
  await key('20');
  s = await st();
  ok('Nach mehrmaligem Wechsel der Ansicht zählt ein Tipp genau einmal', s.darts.join(' ') === 'S20' && s.actions === a0 + 1, JSON.stringify(s));

  // 2) Dritter Dart → automatisch weiter; sofortiges „Weiter“ aus Gewohnheit
  await key('20'); await key('20');
  s = await st();
  ok('Drei Darts → automatisch Spieler 2', s.cur === 1 && s.scores[0] === start - 60, JSON.stringify(s));
  await p.click('#btn-next');
  s = await st();
  ok('Sofortiges „Weiter“ danach überspringt Spieler 2 NICHT', s.cur === 1 && s.scores[1] === start, JSON.stringify(s));
  await p.click('#btn-next'); await p.click('#btn-next'); // Dreifach-Tipp
  s = await st();
  ok('… auch nicht bei mehrfachem Tippen', s.cur === 1, JSON.stringify(s));

  // 3) absichtlich leere Aufnahme: später „Weiter“
  await p.waitForTimeout(1700);
  await p.click('#btn-next');
  s = await st();
  ok('Absichtlich leere Aufnahme später möglich (0 Punkte, Spieler 1 dran)', s.cur === 0 && s.scores[1] === start, JSON.stringify(s));

  // 4) Kamera-Meldungen einspeisen: doppelt zugestellt und verspätet von zweiter Kamera
  await p.waitForTimeout(1600); // „Weiter“-Sperre abgelaufen
  const r = await p.evaluate(async () => {
    const m = window.dartcam.master;
    const now = Date.now();
    const det = (camId, id, extra = {}) => ({ type: 'dart', camId, id, tip: { x: 0.3, y: -103 }, tail: { x: 5, y: -40 }, confidence: 0.85, errMm: 0.6, detectedAt: now, ...extra });
    m.boardDirty = false;
    m.onCameraEvent(det('test-kamera-a', 'x-1'));
    m.onCameraEvent(det('test-kamera-a', 'x-1')); // doppelt zugestellt
    await new Promise((res) => setTimeout(res, 1200)); // Sammelfenster vorbei
    m.onCameraEvent(det('test-kamera-b', 'y-1', { detectedAt: now + 200 })); // zweite Kamera, verspätet
    await new Promise((res) => setTimeout(res, 1200));
    return { darts: m.summary().turn.darts.map((d) => d.name), log: [...document.querySelectorAll('#api-log li, #api-log div')].map((x) => x.textContent).slice(0, 6) };
  });
  ok('Kamera: doppelte + verspätete Meldung desselben Darts → genau ein Dart (T20)', r.darts.join(' ') === 'T20', JSON.stringify(r));

  // 5) Neuladen mitten in der Aufnahme
  const before = await st();
  await p.reload(); await p.waitForFunction(() => window.dartcam?.master?.inited);
  s = await st();
  ok('Neuladen: Stand und Aufnahme unverändert', JSON.stringify(s) === JSON.stringify(before), `${JSON.stringify(before)} → ${JSON.stringify(s)}`);
  await key('5');
  s = await st();
  ok('Nach Neuladen zählt ein Tipp einmal', s.darts.join(' ') === 'T20 S5' && s.actions === before.actions + 1, JSON.stringify(s));

  // 6) Treffer VOR „Weiter“ erkannt, aber erst danach fertig ausgewertet → gehört nicht dem nächsten Spieler
  await p.click('#btn-next'); // Spieler 1 hat T20 S5 → Spieler 2 ist dran
  const r6 = await p.evaluate(async () => {
    const m = window.dartcam.master;
    m.boardDirty = false;
    const at = m.lastNextAt;
    const det = (id, detectedAt, tip) => ({ type: 'dart', camId: 'test-kamera-a', id, tip, tail: { x: 5, y: -40 }, confidence: 0.85, errMm: 0.6, detectedAt });
    m.onCameraEvent(det('z-1', at - 800, { x: 0.3, y: -103 })); // 0,8 s vor „Weiter“ erkannt (Dart von Spieler 1)
    await new Promise((res) => setTimeout(res, 1100));
    const after1 = { cur: m.game.state.current, darts: m.summary().turn.darts.map((d) => d.name), toast: document.querySelector('#toast').textContent };
    m.onCameraEvent(det('z-2', Date.now(), { x: 0.2, y: -130 })); // echter Wurf von Spieler 2 (nach „Weiter“)
    await new Promise((res) => setTimeout(res, 1100));
    return { after1, after2: m.summary().turn.darts.map((d) => d.name) };
  });
  ok('Treffer vor „Weiter“ erkannt → NICHT dem nächsten Spieler gutgeschrieben, Hinweis erscheint',
    r6.after1.cur === 1 && r6.after1.darts.length === 0 && /nach „Weiter“/.test(r6.after1.toast), JSON.stringify(r6.after1));
  ok('… ein Wurf nach „Weiter“ zählt für Spieler 2 ganz normal', r6.after2.join(' ') === 'S20', JSON.stringify(r6.after2));

  ok('Keine Programmfehler', !errs.length, errs.join(' | '));
  await b.close();
  console.log(res.join('\n'));
  const bad = res.filter((x) => x.startsWith('FEHLER')).length;
  console.log(bad ? `\n${bad} FEHLER` : `\nalles OK (${res.length} Prüfungen)`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
