// Aufruf: node test/e2e/online-zufall.cjs [eingaben] [startzahl]      (PeerJS-Server auf 127.0.0.1:9000; npm run test:alles startet ihn)
//
// Zwei Geräte spielen online gegeneinander und geben beide wahllos etwas ein – auch außer der Reihe, gleichzeitig und mit
// Korrekturen. Danach müssen beide exakt denselben Stand zeigen, und niemand darf für den anderen geworfen haben.
const { chromium } = require('playwright');
const { ok, ende, fehlerVon } = require('./pruefer.cjs')();
const BASE = process.env.BASE || 'http://localhost:8080'; const N = +process.argv[2] || 150; let s = +process.argv[3] || 7;
const r = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };

(async () => {
  const b = await chromium.launch({ args: ['--no-proxy-server'] }); const errs = [];
  const gerät = async (myName) => { const p = await (await b.newContext({ viewport: { width: 1180, height: 1000 } })).newPage(); fehlerVon(p, errs); await p.addInitScript((n) => { if (localStorage.getItem('dartcam.settings')) return; localStorage.setItem('dartcam.settings', JSON.stringify({ speech: false, commitDelay: false, peerHost: '127.0.0.1', peerPort: '9000', peerPath: '/', myName: n })); }, myName); await p.goto(`${BASE}/#master`); await p.waitForFunction(() => window.dartcam?.master?.inited); await p.click('.tab[data-tab=online]'); return p; };
  const wirt = await gerät('Anna'), gast = await gerät('Ben');
  await wirt.click('#btn-host'); await wirt.waitForSelector('#online-status b.code', { timeout: 15000 }); await gast.fill('#join-code', await wirt.textContent('#online-status b.code')); await gast.click('#btn-join');
  await Promise.all([wirt, gast].map((p) => p.waitForFunction(() => window.dartcam.master.mode === 'online' && window.dartcam.master.game, null, { timeout: 20000 })));
  const stand = (p) => p.evaluate(() => { const g = window.dartcam.master.game, x = g.state; return JSON.stringify({ id: g.config.id, legs: x.players.map((q) => q.legs), rest: x.players.map((q) => q.score), dran: x.current, darts: x.turn.darts.map((d) => d.name), aufnahmen: x.turns.map((t) => `${t.player}:${t.darts.map((d) => d.name)}=${t.total ?? ''}`), fertig: x.finished, sieger: x.winner }); });
  const gleich = async () => { for (let i = 0; i < 30; i++) { if (await stand(wirt) === await stand(gast)) return true; await wirt.waitForTimeout(100); } return false; };
  ok('Beide beginnen mit demselben Stand', await gleich(), await stand(wirt));

  let fremd = 0, schief = 0, spiele = 0; const arten = {};
  for (let i = 0; i < N; i++) {
    const eins = (p, ich) => p.evaluate(([ich, w, n, k, idx]) => {
      const m = window.dartcam.master, g = m.game; m.nextGuard = null; const vorher = g.state.players[1 - ich].score, dran = g.state.current; const v = n === 0 ? { n: 0, m: 0 } : { n, m: n === 25 ? Math.min(k, 2) : k };
      const a = w < .62 ? { kind: 'dart', ...v, src: 'manual' } : w < .8 ? { kind: 'next' } : w < .9 ? { kind: 'undo' } : w < .97 ? { kind: 'correct', index: idx, ...v } : { kind: 'total', s: n * k }; m.action(a); return { a: a.kind, fremd: dran !== ich && g.state.players[1 - ich].score !== vorher && a.kind === 'dart' };
    }, [ich, r(), [20, 20, 19, 18, 5, 1, 0, 25, 16, 8][Math.floor(r() * 10)], 1 + Math.floor(r() * 3), Math.floor(r() * 3)]);
    const beide = r() < .25; const p = r() < .5; const e = await Promise.all([...(beide || p ? [eins(wirt, 0)] : []), ...(beide || !p ? [eins(gast, 1)] : [])]);
    for (const x of e) { arten[x.a] = (arten[x.a] || 0) + 1; if (x.fremd) fremd++; }
    if (i % 10 === 9 && !(await gleich())) { schief++; if (schief === 1) ok(`Gleicher Stand nach ${i + 1} Eingaben`, false, `\n         Wirt ${await stand(wirt)}\n         Gast ${await stand(gast)}`); }
    if (await wirt.evaluate(() => window.dartcam.master.game.state.finished)) { spiele++; await wirt.click('#btn-next').catch(() => {}); await wirt.waitForTimeout(400); }
  }
  ok(`${N} wahllose Eingaben, oft gleichzeitig: immer derselbe Stand auf beiden Geräten`, !schief && await gleich(), `${JSON.stringify(arten)}, beendete Spiele ${spiele}`);
  ok('Niemand hat für den anderen geworfen', !fremd, fremd ? `${fremd}-mal` : '');
  const z = JSON.parse(await stand(wirt)); ok('Stand ist möglich', z.rest.every((x) => x >= 0 && x !== 1), z.rest.join(' : '));
  await b.close(); ende(errs);
})().catch((e) => { console.error('FEHLER Abbruch:', e.message.split('\n').slice(0, 3).join(' ')); process.exit(1); });
