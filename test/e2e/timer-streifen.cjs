// Korrekturfenster als grüner Streifen am rechten Rand: jede Sekunde kürzer, danach wieder voll und ruhig.
const { chromium } = require('playwright');
(async () => {
  const dir = process.argv[2] || '.';
  const b = await chromium.launch();
  let fails = 0;
  const check = (name, ok, info = '') => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${info ? ' – ' + info : ''}`); if (!ok) fails++; };
  const ctx = await b.newContext({ viewport: { width: 820, height: 1180 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => { console.log('pageerror', e.message); fails++; });
  await p.addInitScript(() => { if (!localStorage.getItem('dartcam.settings')) localStorage.setItem('dartcam.settings', JSON.stringify({ speech: false })); });
  await p.goto('http://localhost:8080/#master'); await p.waitForTimeout(600);
  const pct = () => p.evaluate(() => {
    const s = document.querySelector('#commit-stripe'); const f = document.querySelector('#commit-fill');
    if (s.hidden || !s.getClientRects().length) return null;
    return Math.round((f.getBoundingClientRect().height / s.getBoundingClientRect().height) * 100);
  });
  const geo = await p.evaluate(() => { const r = document.querySelector('#commit-stripe').getBoundingClientRect(); return { right: Math.round(innerWidth - r.right), w: Math.round(r.width), h: Math.round(r.height), color: getComputedStyle(document.querySelector('#commit-fill')).backgroundColor }; });
  check('Streifen am rechten Rand, senkrecht', geo.right === 0 && geo.h > geo.w * 20, JSON.stringify(geo));
  check('in Ruhe voll', (await pct()) === 100);
  check('alte Leiste nicht sichtbar', !(await p.isVisible('#commit-bar')));
  const y0 = await p.evaluate(() => Math.round(document.querySelector('#dart-pad').getBoundingClientRect().top));
  for (const k of ['20', '20', '20']) await p.click(`#dart-pad [data-key="${k}"]`);
  const seen = [];
  const t0 = Date.now();
  while (Date.now() - t0 < 8000) {
    await p.waitForTimeout(200);
    const a = await pct(); await p.waitForTimeout(120); const v = await pct();
    if (a !== v) continue; // gerade im Übergang (0,25 s) – nur ruhige Werte zählen
    if (seen[seen.length - 1] !== v) seen.push(v);
    if (Date.now() - t0 > 1000 && Date.now() - t0 < 1200) await p.screenshot({ path: dir + '/timer-streifen.png' });
  }
  console.log('Verlauf (%):', seen.join(' → '));
  check('läuft in Sekundenschritten 100 → 80 → 60 → 40 → 20 → wieder 100', seen.join(',') === '100,80,60,40,20,100', seen.join(','));
  const after = []; for (let i = 0; i < 4; i++) { await p.waitForTimeout(500); after.push(await pct()); }
  check('danach voll und ruhig', after.every((v) => v === 100), after.join(','));
  check('Aufnahme gewertet', await p.evaluate(() => window.dartcam.master.game.state.players[0].score === 441));
  check('Tastenfeld hat sich nicht bewegt', (await p.evaluate(() => Math.round(document.querySelector('#dart-pad').getBoundingClientRect().top))) === y0);
  // Korrekturfenster aus → kein Streifen
  await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('dartcam.settings')); s.commitDelay = false; localStorage.setItem('dartcam.settings', JSON.stringify(s)); });
  await p.reload(); await p.waitForTimeout(600);
  check('Korrekturfenster aus → kein Streifen', (await pct()) === null);
  console.log(fails ? `${fails} Fehler` : 'alles OK');
  await b.close();
  process.exit(fails ? 1 : 0);
})();
