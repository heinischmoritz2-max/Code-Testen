// Aufruf: BASE=http://localhost:8080 node test/e2e/speicher.cjs      (npm run test:alles startet ihn mit)
//
// Voller Speicher: Spiel läuft weiter, die Meldung kommt. Zwei Fenster derselben App: keins überschreibt still die Daten des anderen.
const { chromium } = require('playwright');
const { ok, ende, fehlerVon } = require('./pruefer.cjs')();
const BASE = process.env.BASE || 'http://localhost:8080'; const errs = [];

(async () => {
  const b = await chromium.launch(); const neu = () => b.newContext({ viewport: { width: 1180, height: 820 } });
  const vorbereiten = (p) => p.evaluate(() => { localStorage.setItem('dartcam.playMode', '"manual"'); localStorage.setItem('dartcam.settings', '{"speech":false,"commitDelay":false}'); });
  const auf = async (p, x) => { await p.goto(`${BASE}/?${x}#master`); await p.waitForFunction(() => window.dartcam?.master?.inited); };
  const spiel = (p) => p.evaluate(() => { const m = window.dartcam.master; const a = m.playerStore.list().find((x) => x.name === 'Anna') || m.playerStore.create('Anna'); m.startMatch({ mode: 'x01', startScore: 101, legsToWin: 1 }, [{ name: 'Anna', profileId: a.id }], 'order'); for (const [n, k] of [[20, 3], [1, 1], [20, 2]]) m.addDart({ number: n, multiplier: k, score: n * k, name: `${'SDT'[k - 1]}${n}` }, { source: 'manual' }); return m.game.state.finished; });
  const daten = (p) => p.evaluate(() => { const s = window.dartcam.master.playerStore; return { namen: s.list().map((x) => x.name).join(), spiele: s.history.length, anna: s.list().find((x) => x.name === 'Anna')?.stats.matches ?? 0 }; });

  { // ---- Speicher voll
    const c = await neu(); const p = await c.newPage(); fehlerVon(p, errs); await p.goto(BASE); await vorbereiten(p);
    await p.evaluate(() => { let n = 200000, i = 0; while (n > 1) { try { localStorage.setItem(`fremd${i++}`, 'x'.repeat(n)); } catch { n = Math.floor(n / 2); } } });
    await auf(p, 'voll'); const fertig = await spiel(p); await p.waitForTimeout(200); const d = await daten(p);
    ok('Speicher voll: Spiel läuft bis zum Ende, Statistik in diesem Fenster stimmt', fertig && d.anna === 1 && d.spiele === 1, JSON.stringify(d));
    ok('Speicher voll: deutliche Meldung', /nicht möglich.*Speicher voll/.test(await p.textContent('#toast')));
    await c.close();
  }
  { // ---- Bitte an den Browser, die Daten bei Platzmangel zu behalten: einmal je Start; fehlt oder scheitert es, startet die App trotzdem
    for (const [name, art] of [['vorhanden', 'ja'], ['abgelehnt', 'nein'], ['fehlt', 'ohne']]) {
      const c = await neu(); const p = await c.newPage(); fehlerVon(p, errs);
      await p.addInitScript((x) => { window.__bitten = 0; Object.defineProperty(navigator, 'storage', { value: x === 'ohne' ? undefined : { persist: () => { window.__bitten++; return x === 'ja' ? Promise.resolve(true) : Promise.reject(new Error('nein')); } }, configurable: true }); }, art);
      await auf(p, art); const n = await p.evaluate(() => window.__bitten);
      ok(`Daten behalten (${name}): App startet`, n === (art === 'ohne' ? 0 : 1), String(n));
      await c.close();
    }
  }
  { // ---- zwei Fenster
    const c = await neu(); const a = await c.newPage(); fehlerVon(a, errs); await a.goto(BASE); await vorbereiten(a); await auf(a, 'a'); const z = await c.newPage(); fehlerVon(z, errs); await auf(z, 'b');
    await spiel(a); await z.waitForTimeout(200); await z.evaluate(() => window.dartcam.master.playerStore.create('Ben')); await a.waitForTimeout(200);
    ok('Zwei Fenster: Spieler und Spiel aus beiden vorhanden', JSON.stringify(await daten(a)) === JSON.stringify(await daten(z)) && (await daten(a)).namen === 'Anna,Ben' && (await daten(a)).spiele === 1, JSON.stringify(await daten(a)));
    await a.click('#btn-players'); await z.evaluate(() => window.dartcam.master.playerStore.create('Cora'));
    ok('Offene Spielerliste zeigt den neuen Spieler sofort', await a.waitForFunction(() => /Cora/.test(document.querySelector('#pl-table').textContent), null, { timeout: 3000 }).then(() => true, () => false)); await a.keyboard.press('Escape');
    await spiel(z); await spiel(a); await auf(z, 'c'); const d = await daten(z);
    ok('Abwechselnd gespielt und neu geladen: jedes Spiel zählt genau einmal', d.spiele === 3 && d.anna === 3 && d.namen === 'Anna,Ben,Cora', JSON.stringify(d));
    // iPadOS hält Fenster im Hintergrund an: Meldung verpasst → beim Zurückkommen nachholen
    await a.evaluate(() => { const s = JSON.parse(localStorage.getItem('dartcam.players')); s.players.push({ id: 'x1', name: 'Dirk', stats: {} }); localStorage.setItem('dartcam.players', JSON.stringify(s)); document.dispatchEvent(new Event('visibilitychange')); });
    ok('Verpasste Meldung wird beim Zurückkommen nachgeholt', (await daten(a)).namen === 'Anna,Ben,Cora,Dirk', (await daten(a)).namen);
    await c.close();
  }
  await b.close(); ende(errs);
})().catch((e) => { console.error('FEHLER Abbruch:', e.message.split('\n').slice(0, 3).join(' ')); process.exit(1); });
