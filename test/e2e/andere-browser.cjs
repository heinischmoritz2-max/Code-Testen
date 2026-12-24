// Aufruf: node test/e2e/andere-browser.cjs --art firefox --treiber /pfad/geckodriver --browser /pfad/firefox
//         xvfb-run -a node test/e2e/andere-browser.cjs --art webkit --treiber /usr/bin/WebKitWebDriver --browser …/webkit2gtk-4.1/MiniBrowser
//         node test/e2e/andere-browser.cjs --art safari|ipad|iphone --treiber /usr/bin/safaridriver      (nur auf dem Mac)
//
// Prüft die App in Firefox, in WebKit unter Linux und auf dem Mac im echten Safari sowie im iPad- und iPhone-Simulator.
// Ein Simulator ist kein echtes Gerät: Kamera, Tempo, Berührung und Home-Bildschirm-App bleiben Handtests.
// Startet einen eigenen Server mit den Kopfzeilen von Netlify, schaltet ihn am Ende ab und prüft so auch „offline“.
const { starten } = require('./webdriver.cjs');
const ansichten = require('./ansichten.cjs');
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const art = arg('art', 'firefox');
const { ok, ende } = require('./pruefer.cjs')(`andere-browser (${art})`);

(async () => {
  const { appServer } = await import('../../scripts/server.mjs');
  const server = appServer(); const port = Number(arg('port', 8095)); await new Promise((r) => { server.listen(port, r); });
  const BASE = `http://localhost:${port}`;
  const p = await starten({ treiber: arg('treiber'), art, browser: arg('browser'), port: port + 100 });
  try {
    const mobil = art === 'ipad' || art === 'iphone';
    console.log(`${p.info.browserName} ${p.info.browserVersion}${p.info['safari:deviceName'] ? ` · ${p.info['safari:deviceName']}, iOS ${p.info['safari:platformVersion'] || ''}` : ''} · ${await p.evaluate(() => navigator.userAgent)}`);
    // Fehler der Seite mitschreiben: übersteht das Neuladen, weil es im Speicher der Seite liegt
    const horchen = () => p.evaluate(() => {
      if (window.__horcht) return; window.__horcht = true;
      const merke = (t) => { const l = JSON.parse(sessionStorage.getItem('fehler') || '[]'); l.push(t); sessionStorage.setItem('fehler', JSON.stringify(l)); };
      window.addEventListener('error', (e) => merke(e.message)); window.addEventListener('unhandledrejection', (e) => merke(`Promise: ${e.reason?.message || e.reason}`));
      document.addEventListener('securitypolicyviolation', (e) => merke(`Sicherheitsregel: ${e.violatedDirective} ${e.blockedURI}`));
    });
    const auf = async (modus) => { await p.goto(`${BASE}/`); await p.evaluate((m) => { localStorage.clear(); localStorage.setItem('dartcam.settings', JSON.stringify({ speech: false, commitDelay: false })); localStorage.setItem('dartcam.playMode', JSON.stringify(m)); }, modus); await p.goto(`${BASE}/?n=1#master`); await p.waitForFunction(() => window.dartcam?.master?.inited); await horchen(); };
    const stand = () => p.evaluate(() => { const s = window.dartcam.master.game.state; return { cur: s.current, scores: s.players.map((x) => x.score), fin: s.finished, darts: s.turn.darts.map((d) => d.name) }; });
    const frei = () => p.waitForFunction(() => !window.dartcam.master.inputLocked()); // der Name des nächsten Spielers ist wieder weg
    const taste = async (...k) => { await frei(); for (const x of k) await p.click(`#dart-pad [data-key="${x}"]`); };

    await p.goto(`${BASE}/`); await p.waitForFunction(() => window.dartcam?.master);
    ok('Startbildschirm erscheint', (await p.evaluate(() => document.querySelector('#view-home').classList.contains('active') && document.title)).startsWith('DartKamm'));

    // Ganzes Spiel über die Tasten
    await auf('manual');
    await p.evaluate(() => window.dartcam.master.startMatch({ mode: 'x01', startScore: 301, legsToWin: 1 }, [{ name: 'Anna' }, { name: 'Ben' }], 'order'));
    await p.evaluate(() => { const box = document.querySelector('#turn-change'); window.__z = []; new MutationObserver(() => window.__z.push(performance.now())).observe(box, { attributes: true, attributeFilter: ['hidden'] }); });
    await taste('T', '20', 'T', '20', 'T'); // dritter Dart und sofort ein vierter Tipp, in einem Zug in der Seite
    const w = await p.evaluate(() => {
      const t = document.querySelector('#dart-pad [data-key="20"]'); t.click(); t.click(); document.querySelector('#btn-next').click();
      const box = document.querySelector('#turn-change'), name = document.querySelector('#turn-change-name'); const an = name.getAnimations(); [...an, ...box.getAnimations()].forEach((a) => { a.pause(); a.currentTime = 700; }); const c = getComputedStyle(name);
      return { offen: !box.hidden, name: name.textContent, darts: window.dartcam.master.game.state.turn.darts.length, cur: window.dartcam.master.game.state.current, deckkraft: +Number(getComputedStyle(box).opacity).toFixed(2), filter: c.filter, n: an.length, ruhig: matchMedia('(prefers-reduced-motion: reduce)').matches };
    });
    ok('Nach dem dritten Dart: Name des nächsten Spielers, vierter Tipp und „Weiter“ gesperrt', w.offen && w.name === 'Ben' && w.darts === 3 && w.cur === 0, JSON.stringify(w));
    ok('… verschwimmt, während er noch voll da ist', w.ruhig ? !w.n : w.n === 1 && w.deckkraft > 0.9 && /blur\((?!0)/.test(w.filter), JSON.stringify(w));
    await frei(); const z = await p.evaluate(() => window.__z); const ms = Math.round(z[1] - z[0]); ok('… etwa eine Sekunde', w.ruhig ? ms < 750 : ms >= 800 && ms < 1150, `${ms} ms`);
    let s = await stand(); ok('T20 T20 T20 → 121, Ben ist dran', s.scores[0] === 121 && s.cur === 1, JSON.stringify(s));
    await taste('20'); await p.click('#btn-undo'); s = await stand(); ok('Rückgängig nimmt genau einen Dart zurück', s.scores[1] === 301 && !s.darts.length);
    await taste('0', '0', '0'); await p.waitForTimeout(1200); await p.click('#btn-next');
    await taste('T', '20', 'T', '20'); s = await stand(); ok('121 − 120 = 1 → überworfen, Stand bleibt 121', s.scores[0] === 121 || /berworfen|Bust/i.test(await p.textContent('#message')), await p.textContent('#message'));
    await p.click('#btn-next'); await p.waitForTimeout(1200); await taste('0', '0', '0'); await frei();
    await p.reload(); await p.waitForFunction(() => window.dartcam?.master?.inited); await horchen();
    s = await stand(); ok('Neuladen mitten im Spiel: Stand bleibt', s.scores.join() === '121,301' && s.cur === 0, JSON.stringify(s));
    await taste('T', '20', 'T', '7', 'D', '20'); s = await stand(); ok('Checkout 121 (T20 T7 D20) gewinnt', s.fin && /Anna/.test(await p.textContent('#message')), await p.textContent('#message'));

    // Schnittstelle
    await p.evaluate(() => window.dartcam.master.startMatch({ mode: 'x01', startScore: 501 }, [{ name: 'Anna' }], 'order'));
    await p.evaluate(() => new BroadcastChannel('dartcam').postMessage({ dartcam: true, cmd: 'dart', segment: 'T20' })); await p.waitForTimeout(300);
    ok('Schnittstelle im selben Browser zählt einen Dart', (await stand()).scores[0] === 441);

    // Alle Ansichten in zwei Größen: kein Fehler, nichts ragt seitlich heraus
    const breit = []; let n = 0;
    for (const [w, h, modus] of [[1180, 820, 'camera'], [500, 844, 'manual']]) {
      await auf(modus); const echt = mobil ? await p.evaluate(() => [innerWidth, innerHeight]) : await p.setViewportSize({ width: w, height: h });
      if (arg('bilder')) await p.screenshot({ path: `${arg('bilder')}/${art}-${modus}.png` });
      await ansichten(p, BASE, async (name) => { await horchen(); n++; const z = await p.evaluate(() => { const d = [...document.querySelectorAll('dialog[open]')].pop(); const e = document.documentElement; return e.scrollWidth > innerWidth + 1 || (d && d.scrollWidth > d.clientWidth + 1); }); if (z) breit.push(`${echt[0]}: ${name}`); }, { start: false, kamera: modus === 'camera' });
    }
    ok(`${n} Ansichten und Dialoge: nichts ragt seitlich heraus`, !breit.length, breit.join(', '));

    // Kamera (Testbild des Browsers), wenn er eine nachbilden kann
    await auf('camera');
    const kamera = await p.evaluate(async () => { try { const st = await navigator.mediaDevices.getUserMedia({ video: true }); st.getTracks().forEach((t) => t.stop()); return true; } catch (e) { return `${e.name || e}: ${e.message || ''}`; } });
    if (kamera === true) {
      await p.click('#btn-local-cam'); const läuft = await p.waitForFunction(() => window.dartcam.master.localCam?.running && window.dartcam.master.localCam.vw > 0 && window.dartcam.master.localCam.fps > 0, null, { timeout: 15000 }).then(() => true, () => false);
      ok('Kamera startet und liefert Bilder an die Erkennung', läuft, await p.evaluate(() => `${window.dartcam.master.localCam?.resolutionText}, ${window.dartcam.master.localCam?.fps} Bilder/s`));
    } else console.log(`–      Kamera nicht prüfbar: ${kamera}`);

    // Offline: Server weg, Seite neu laden
    // Die App meldet ihn nur unter https an – hier von Hand, sonst gleich
    const sw = await p.evaluate(async () => { if (!navigator.serviceWorker) return 'fehlt'; await navigator.serviceWorker.register('sw.js'); const r = await Promise.race([navigator.serviceWorker.ready, new Promise((x) => { setTimeout(() => x(null), 10000); })]); return r ? 'bereit' : 'nicht bereit'; });
    ok('Offline-Speicher (Service Worker) ist bereit', sw === 'bereit', sw);
    await p.goto(`${BASE}/`); await p.waitForTimeout(1500);
    server.closeAllConnections(); await new Promise((r) => { server.close(r); });
    const offline = await p.goto(`${BASE}/`).then(() => p.waitForFunction(() => window.dartcam?.master && document.title.startsWith('DartKamm'), null, { timeout: 8000 })).then(() => true, (e) => e.message.slice(0, 100));
    ok('Ohne Server: App startet aus dem Offline-Speicher', offline === true, offline === true ? '' : offline);
    if (offline === true) { const f = JSON.parse(await p.evaluate(() => sessionStorage.getItem('fehler') || '[]')); ok('Keine Skriptfehler, keine Verstöße gegen die Sicherheitsregel', !f.length, [...new Set(f)].join(' | ')); }
  } finally {
    if (p.ersatzklicks.length) console.log(`–      ${p.ersatzklicks.length} Klicks kamen über die Fernsteuerung nicht an und liefen per Skript: ${p.ersatzklicks.join(', ')}`);
    await p.close(); server.close(); }
  ende();
})().catch((e) => { console.error('FEHLER Abbruch:', e.message.split('\n').slice(0, 3).join(' '), process.env.ALLES || process.env.GITHUB_ACTIONS ? e.stack : ''); process.exit(1); });
