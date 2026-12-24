// Aufruf: node test/e2e/tipp-probe.cjs --art ipad|iphone|safari|firefox|webkit --treiber … [--browser …]
//
// Verschluckt der Browser schnelle Tipps? Tippt mit festem Tempo auf das Tastenfeld der App und zum Vergleich auf eine leere Seite mit
// gleich großen Tasten. Gezählt wird, was bei der Seite ankommt (Finger auf, Finger ab, Klick), und ob der Spielstand am Ende stimmt.
const { starten } = require('./webdriver.cjs');
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const art = arg('art', 'firefox'); const { ok, ende } = require('./pruefer.cjs')(`tipp-probe (${art})`);
// Ein Spieler allein – bei mehreren sperrt der Spielerwechsel die Tasten absichtlich für etwa eine Sekunde.
// 501 − (T20 T20 T20) − (20 20 20) − (T19 5 5) − (D16 1 0) = 161
const FOLGE = ['T', '20', 'T', '20', 'T', '20', '›', '20', '20', '20', '›', 'T', '19', '5', '5', '›', 'D', '16', '1', '0', '›'];

(async () => {
  const { appServer } = await import('../../scripts/server.mjs'); const server = appServer(); const port = Number(arg('port', 8096)); await new Promise((r) => { server.listen(port, r); });
  const p = await starten({ treiber: arg('treiber'), art, browser: arg('browser'), port: port + 100 });
  const mitzaehlen = () => p.evaluate(() => { window.__e = { auf: 0, ab: 0, klick: 0, abbruch: 0, folge: [] }; const z = (n, k) => document.addEventListener(n, (e) => { window.__e[k]++; if (k === 'klick') window.__e.folge.push(e.target.closest('[data-key]')?.dataset.key || (e.target.closest('#btn-next') ? '›' : e.target.id || e.target.tagName)); }, true); z('pointerdown', 'auf'); z('pointerup', 'ab'); z('pointercancel', 'abbruch'); z('click', 'klick'); });
  const mitten = () => p.evaluate((folge) => folge.map((k) => { const r = (k === '›' ? document.querySelector('#btn-next') : document.querySelector(`#dart-pad [data-key="${k}"]`)).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }), FOLGE);
  try {
    for (const abstand of [500, 250, 150, 100]) for (const wo of ['app', 'leer']) {
      await p.goto(`http://localhost:${port}/?t=${abstand}${wo}`); await p.waitForFunction(() => window.dartcam?.master);
      await p.evaluate(() => { localStorage.setItem('dartcam.settings', JSON.stringify({ speech: false, commitDelay: false })); localStorage.setItem('dartcam.playMode', '"manual"'); });
      await p.goto(`http://localhost:${port}/?u=${abstand}${wo}#master`); await p.waitForFunction(() => window.dartcam?.master?.inited);
      await p.evaluate(() => window.dartcam.master.startMatch({ mode: 'x01', startScore: 501, legsToWin: 1 }, [{ name: 'Anna' }], 'order')); await p.waitForTimeout(800);
      if (wo === 'leer') await p.evaluate(() => { const alt = [...document.querySelectorAll('#dart-pad [data-key], #btn-next')].map((x) => ({ r: x.getBoundingClientRect(), k: x.dataset.key, id: x.id })); document.body.innerHTML = `<div id="dart-pad"></div>`; for (const { r, k, id } of alt) { const t = document.createElement('button'); if (k) t.dataset.key = k; if (id) t.id = id; t.textContent = k || '›'; t.style.cssText = `position:fixed;left:${r.x}px;top:${r.y}px;width:${r.width}px;height:${r.height}px;touch-action:manipulation`; document.querySelector('#dart-pad').append(t); } });
      await mitzaehlen(); const punkte = await mitten(); await p.tippen(punkte, abstand); await p.waitForTimeout(1500);
      const e = await p.evaluate(() => window.__e); const text = `Finger ${e.auf}/${e.ab}${e.abbruch ? `, ${e.abbruch} abgebrochen` : ''}, Klicks ${e.klick} von ${FOLGE.length}${e.folge.join() === FOLGE.join() ? '' : ` · angekommen: ${e.folge.join(' ')}`}`;
      if (wo === 'leer') console.log(`–      leere Seite, ein Tipp alle ${abstand} ms: ${text}`);
      else { const s = await p.evaluate(() => window.dartcam.master.game.state.players.map((x) => x.score)); ok(`App, ein Tipp alle ${abstand} ms: kein Tipp geht verloren, Stand 161`, s.join() === '161', `${s.join(' : ')} · ${text}`); }
    }
  } finally { await p.close(); server.close(); }
  ende();
})().catch((e) => { console.error('FEHLER Abbruch:', e.message.split('\n').slice(0, 3).join(' '), e.stack); process.exit(1); });
