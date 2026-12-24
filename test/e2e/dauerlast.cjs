// Aufruf: BASE=http://localhost:8080 node test/e2e/dauerlast.cjs   (npm run test:alles startet ihn mit)
//
// Ein sehr langer Spielabend im Zeitraffer: 40 Spiele 501 über das Tastenfeld, dazu Dialoge und Kamera immer wieder auf und zu.
// Prüft, dass Speicher, Seitenteile und Horcher nicht immer weiter wachsen und ein Tastendruck am Ende so schnell ist wie am Anfang.
const { chromium } = require('playwright');
const { ok, ende, fehlerVon } = require('./pruefer.cjs')();
const BASE = process.env.BASE || 'http://localhost:8080';
const med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];

(async () => {
  const b = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const c = await b.newContext({ viewport: { width: 820, height: 1180 } });
  const p = await c.newPage(); const errs = fehlerVon(p); const s = await c.newCDPSession(p);
  const stand = async () => {
    await s.send('HeapProfiler.collectGarbage'); await p.waitForTimeout(150); await s.send('HeapProfiler.collectGarbage');
    const d = await s.send('Memory.getDOMCounters'); const h = await s.send('Runtime.getHeapUsage');
    return { mb: h.usedSize / 1048576, teile: d.nodes, horcher: d.jsEventListeners, seiten: d.documents };
  };
  const zeig = (x) => `${x.mb.toFixed(1)} MB, ${x.teile} Seitenteile, ${x.horcher} Horcher`;
  await p.goto(BASE); await p.evaluate(() => { localStorage.clear(); localStorage.setItem('dartcam.settings', JSON.stringify({ speech: false, commitDelay: false })); localStorage.setItem('dartcam.playMode', '"manual"'); });
  await p.goto(`${BASE}/?n=1#master`); await p.waitForFunction(() => window.dartcam?.master?.inited);

  // ---- Viele Spiele: 9 Aufnahmen je Spiel, die letzte checkt 141 (T20 T19 D12); gemessen wird jeder Tastendruck bis zum fertigen Bild
  const spiele = (n) => p.evaluate(async (anzahl) => {
    const m = window.dartcam.master; const zeiten = []; const bild = () => new Promise((r) => { requestAnimationFrame(() => setTimeout(r)); });
    const taste = async (k) => { const t = performance.now(); document.querySelector(`#dart-pad [data-key="${k}"]`).click(); document.body.getBoundingClientRect(); zeiten.push(performance.now() - t); };
    let fertig = 0; const st = m.playerStore; const wer = ['Anna', 'Ben'].map((name) => ({ name, profileId: (st.list().find((x) => x.name === name) || st.create(name)).id }));
    for (let i = 0; i < anzahl; i++) {
      m.startMatch({ mode: 'x01', startScore: 501, legsToWin: 1 }, wer, 'order');
      for (const wurf of [['T', '20', 'T', '20', 'T', '20'], ['5', '1', '20'], ['T', '20', 'T', '20', 'T', '20'], ['19', '3', '7'], ['T', '20', 'T', '19', 'D', '12']]) { for (const k of wurf) await taste(k); await bild(); m.finishTurnChange(); await bild(); } // Spielerwechsel abkürzen, sonst dauert jede Aufnahme eine Sekunde länger
      if (m.game.state.finished) fertig++;
    }
    return { zeiten, fertig };
  }, n);
  await spiele(5); const v = await stand(); // Aufwärmen: beim ersten Mal wird vieles einmalig angelegt
  const a = await spiele(10); const mitte = await spiele(20); const z = await spiele(10); const n = await stand();
  ok('40 Spiele zu Ende gespielt', a.fertig + mitte.fertig + z.fertig === 40, `${a.fertig + mitte.fertig + z.fertig}`);
  ok('Speicher wächst über 40 Spiele höchstens um 5 MB', n.mb - v.mb < 5, `${zeig(v)} → ${zeig(n)}`);
  ok('Seitenteile und Horcher bleiben gleich', n.teile < v.teile * 1.3 + 200 && n.horcher < v.horcher * 1.2 + 50, `${v.teile} → ${n.teile}, ${v.horcher} → ${n.horcher}`);
  ok('Tastendruck am Ende so schnell wie am Anfang (Median)', med(z.zeiten) < med(a.zeiten) * 1.5 + 3, `${med(a.zeiten).toFixed(1)} → ${med(z.zeiten).toFixed(1)} ms`);
  const gespeichert = await p.evaluate(() => Object.entries(localStorage).reduce((x, [k, w]) => x + k.length + w.length, 0));
  ok('Gespeicherte Daten bleiben weit unter der Grenze des Browsers (5 MB)', gespeichert < 1.5e6, `${(gespeichert / 1024).toFixed(0)} KB nach 45 Spielen`);

  // ---- Dialoge 40-mal auf und zu
  const auf = async (k) => { for (let i = 0; i < k; i++) for (const id of ['btn-settings', 'btn-players', 'btn-new-game']) { await p.evaluate((x) => document.getElementById(x)?.click(), id); await p.waitForSelector('dialog[open]'); await p.evaluate(() => document.querySelectorAll('dialog[open]').forEach((d) => d.close())); } };
  await auf(3); const d1 = await stand(); await auf(40); const d2 = await stand();
  ok('Dialoge 120-mal auf und zu: nichts bleibt liegen', d2.mb - d1.mb < 3 && d2.teile < d1.teile * 1.3 + 200 && d2.horcher < d1.horcher * 1.2 + 50, `${zeig(d1)} → ${zeig(d2)}`);

  // ---- Kamera 12-mal an und aus
  await p.evaluate(() => localStorage.setItem('dartcam.playMode', '"camera"')); await p.goto(`${BASE}/?n=2#master`); await p.waitForFunction(() => window.dartcam?.master?.inited);
  const kamera = async (k) => { for (let i = 0; i < k; i++) { await p.click('#btn-local-cam'); await p.waitForFunction(() => window.dartcam.master.localCam?.running && window.dartcam.master.localCam.vw > 0); await p.waitForTimeout(400); await p.click('#btn-local-cam'); await p.waitForFunction(() => !window.dartcam.master.localCam?.running); } };
  await kamera(3); const k1 = await stand(); await kamera(12); const k2 = await stand();
  ok('Kamera 12-mal an und aus: nichts bleibt liegen', k2.mb - k1.mb < 4 && k2.teile < k1.teile * 1.3 + 200 && k2.horcher < k1.horcher * 1.2 + 50, `${zeig(k1)} → ${zeig(k2)}`);
  await b.close(); ende(errs);
})().catch((e) => { console.error('FEHLER Abbruch:', e.message.split('\n').slice(0, 3).join(' ')); process.exit(1); });
