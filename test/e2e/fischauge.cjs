// Aufruf: node test/e2e/fischauge.cjs /tmp/dartcam-e2e
//   (braucht board-fisch.y4m: node test/e2e/gen-video-normal.cjs /tmp/dartcam-e2e/board-fisch.y4m fisch; kein Server nötig)
// Günstige Actioncam mit 150°-Fischauge als Kamera: Kalibrieren mit Feinabgleich (misst die Verzeichnung selbst),
// dann Darts T20, D12, 25 erkennen. Zum Vergleich derselbe Ablauf ohne Korrektur (exakte 4 Punkte, gerade gerechnet).
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const ROOT = path.resolve(__dirname, '../..');
const results = []; const ok = (n, c, i = '') => results.push(`${c ? 'OK    ' : 'FEHLER'} ${n}${i ? ' – ' + i : ''}`);
const TYPES = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const serve = (ctx) => ctx.route('http://localhost:8080/**', (r) => { let u = new URL(r.request().url()).pathname; if (u === '/') u = '/index.html'; const f = path.join(ROOT, u); if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: '' }); r.fulfill({ body: fs.readFileSync(f), contentType: TYPES[path.extname(f)] || 'application/octet-stream' }); });

// Lage der Doppelfelder im Fischauge-Bild (wie gen-video-normal.cjs „fisch“: 640×480, 150° diagonal)
const W = 640, H = 480, A = W / H, S = 0.5 * Math.hypot(A, 1), TM = (75 * Math.PI) / 180;
const pinToFish = (px, py) => {
  const X = (px / W - 0.5) * A, Y = py / H - 0.5, ru = Math.hypot(X, Y) / S;
  const k = ru < 1e-9 ? 1 : Math.atan(ru * TM) / TM / ru;
  return { x: (X * k) / A + 0.5, y: Y * k + 0.5 };
};
const pin = (x, y) => [320 + x * 1.2, 240 + y * 1.2 * 0.8];
const TRUE_PTS = [[0, -166], [166, 0], [0, 166], [-166, 0]].map(([x, y]) => pinToFish(...pin(x, y)));

async function run(dir, withRefine) {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${dir}/board-fisch.y4m`] });
  const ctx = await b.newContext({ viewport: { width: 1180, height: 900 } }); await serve(ctx);
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('dialog', (d) => d.accept());
  // von Hand gesetzt: mit Feinabgleich 2 px daneben, ohne Korrektur exakt (bester Fall ohne Korrektur)
  const start = withRefine ? TRUE_PTS.map((q, i) => ({ x: q.x + [2, -2, 2, -2][i] / W, y: q.y + [-2, 2, 1, -1][i] / H })) : TRUE_PTS;
  await p.addInitScript((pts) => {
    localStorage.setItem('dartcam.calib.local', JSON.stringify({ points: pts }));
    localStorage.setItem('dartcam.settings', JSON.stringify({ speech: false, commitDelay: false }));
  }, start);
  await p.goto('http://localhost:8080/#master'); await p.waitForTimeout(600);
  await p.click('#btn-local-cam'); await p.waitForTimeout(700);
  let refineText = '', stored = null;
  if (withRefine) {
    await p.click('.tab[data-tab="cams"]').catch(() => {});
    await p.click('#btn-local-calib');
    await p.waitForSelector('.calib-overlay');
    await p.click('.calib-overlay [data-act="refine"]');
    refineText = await p.textContent('.calib-refine');
    await p.screenshot({ path: path.join(dir, 'fisch-kalibrierung.png') });
    await p.click('.calib-overlay [data-act="save"]');
    stored = await p.evaluate(() => JSON.parse(localStorage.getItem('dartcam.calib.local')));
  }
  // zwei Durchläufe des Videos; gewertet wird der zweite (der erste kann von der Kalibrierung gestört sein)
  const seen = []; let last = '';
  const t0 = Date.now();
  while (Date.now() - t0 < 14000) {
    const s = await p.evaluate(() => { const g = window.dartcam.master.game; return JSON.stringify({ cur: g.state.turn.darts.map((d) => (d.unknown ? '?' + (d.guesses || []).join('/') : d.name)), pts: g.state.turn.darts.map((d) => d.point && [+d.point.x.toFixed(1), +d.point.y.toFixed(1)]), turns: g.state.turns.map((t) => t.darts.join(',')) }); });
    if (s !== last) { seen.push(`${((Date.now() - t0) / 1000).toFixed(1)}s ${s}`); last = s; }
    await p.waitForTimeout(250);
  }
  const final = JSON.parse(last);
  const view = await p.evaluate(() => document.querySelector('#cam-list')?.textContent.replace(/\s+/g, ' ').trim());
  await b.close();
  return { refineText, stored, seen, final, errs, view };
}

(async () => {
  const dir = process.argv[2];
  const A1 = await run(dir, true);
  console.log('Mit Feinabgleich:', A1.refineText, '\n ' + A1.seen.join('\n '));
  ok('Feinabgleich erkennt das Fischauge', /Fischauge-Korrektur/.test(A1.refineText), A1.refineText);
  ok('Verzeichnung wird mit der Kalibrierung gespeichert', !!A1.stored?.lens && A1.stored.lens.k1 < -0.2, JSON.stringify(A1.stored?.lens));
  ok('Kameraliste zeigt die Korrektur', /Fischauge-Korrektur/.test(A1.view || ''), A1.view);
  // wahrscheinlichste Wertung je Dart (bei „unsicher“ die erste Vermutung) und Lagefehler in mm
  const TRUTH = [['T20', 0, -103], ['D12', -87, -140], ['25', 3, 9]];
  const top = (r) => r.final.cur.map((d) => (d.startsWith('?') ? d.slice(1).split('/')[0] : d));
  const errs = (r) => r.final.pts.map((q, i) => (q ? Math.hypot(q[0] - TRUTH[i][1], q[1] - TRUTH[i][2]) : NaN));
  const eA = errs(A1);
  ok('Mit Korrektur: wahrscheinlichste Wertung T20, D12, 25', top(A1).join(' ') === 'T20 D12 25', `${A1.final.cur.join(' ')}`);
  ok('Mit Korrektur: jeder Dart auf ≤ 2,5 mm genau', eA.length === 3 && eA.every((e) => e <= 2.5), eA.map((e) => e.toFixed(1) + ' mm').join(', '));
  ok('Keine Seitenfehler (mit Korrektur)', A1.errs.length === 0, A1.errs.join(' | '));
  const B1 = await run(dir, false);
  console.log('Ohne Korrektur:\n ' + B1.seen.join('\n '));
  const eB = errs(B1);
  results.push(`INFO   Ohne Korrektur (gleiches Video, exakte Punkte): ${B1.final.cur.join(' ') || '–'} · Lagefehler ${eB.map((e) => e.toFixed(1) + ' mm').join(', ')}`);
  console.log(results.join('\n'));
  console.log(`${results.filter((r) => r.startsWith('OK')).length} / ${results.filter((r) => !r.startsWith('INFO')).length} bestanden`);
  process.exit(results.some((r) => r.startsWith('FEHLER')) ? 1 : 0);
})();
