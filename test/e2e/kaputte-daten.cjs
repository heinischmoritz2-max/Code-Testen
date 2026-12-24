// Aufruf: BASE=http://localhost:8080 node test/e2e/kaputte-daten.cjs   (npm run test:alles startet ihn mit)
//
// Beschädigte Daten auf dem Gerät dürfen die App nie lahmlegen: Jeder gespeicherte Eintrag wird nacheinander durch Unsinn ersetzt.
// Jedes Mal muss die App starten, ein Spiel annehmen, die Einstellungen und die Spielerliste öffnen – ohne Skriptfehler.
const { chromium } = require('playwright');
const ansichten = require('./ansichten.cjs');
const { ok, ende, fehlerVon } = require('./pruefer.cjs')();
const BASE = process.env.BASE || 'http://localhost:8080';
const UNSINN = ['', '{kaputt', 'null', '0', '-1', '"text"', '[]', '{}', '[null,1,"x",{}]', '{"a":null}', 'true', '[[[]]]'];

(async () => {
  const b = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const p = await (await b.newContext({ viewport: { width: 1180, height: 820 } })).newPage(); const errs = fehlerVon(p);
  p.on('dialog', (d) => d.accept());
  // Vorrat an echten Daten: einmal durch die ganze App gehen und ein Spiel offen lassen
  await p.goto(BASE); await p.evaluate(() => { localStorage.clear(); localStorage.setItem('dartcam.settings', JSON.stringify({ speech: false, commitDelay: false })); localStorage.setItem('dartcam.playMode', '"camera"'); });
  await ansichten(p, BASE, async () => {}, { start: false });
  await p.goto(`${BASE}/?n=0#master`); await p.waitForFunction(() => window.dartcam?.master?.inited);
  await p.evaluate(() => { const m = window.dartcam.master; const c = m.playerStore.list()[0]; m.startMatch({ mode: 'x01', startScore: 501 }, [{ name: c.name, profileId: c.id }, { name: 'Bot', bot: 5 }], 'order'); m.addDart({ number: 20, multiplier: 3, score: 60, name: 'T20' }, { source: 'manual' }); m.saveMatch();
    localStorage.setItem('dartcam.calib.local', JSON.stringify([{ x: 0.5, y: 0.168 }, { x: 0.81125, y: 0.5 }, { x: 0.5, y: 0.832 }, { x: 0.18875, y: 0.5 }])); });
  const echt = await p.evaluate(() => Object.fromEntries(Object.entries(localStorage)));
  const namen = Object.keys(echt); ok('Echte Daten als Ausgangslage', namen.length >= 8, namen.map((k) => k.replace('dartcam.', '')).join(', '));

  // Zusätzlich zu ganz kaputt: gleiche Form, aber jedes einzelne Feld der obersten Ebene mit falschem Inhalt
  const faelle = [];
  for (const k of namen) {
    for (const u of UNSINN) faelle.push([k, u]);
    let v; try { v = JSON.parse(echt[k]); } catch { continue; }
    if (v && typeof v === 'object') for (const f of Object.keys(v).slice(0, 60)) for (const u of [null, 'x', -5, [], {}]) { const w = Array.isArray(v) ? [...v] : { ...v }; w[f] = u; faelle.push([k, JSON.stringify(w)]); }
  }
  // Und tiefer: bei Spielern und laufendem Spiel jede Stelle bis zur fünften Ebene (von Listen je die ersten zwei Einträge)
  const stellen = (v, weg = []) => (v && typeof v === 'object' && weg.length < 5 ? Object.keys(v).slice(0, Array.isArray(v) ? 2 : 40).flatMap((k) => [[...weg, k], ...stellen(v[k], [...weg, k])]) : []);
  for (const k of ['dartcam.players', 'dartcam.match', 'dartcam.transfer']) {
    stellen(JSON.parse(echt[k])).filter((w) => w.length > 1).forEach((weg, n) => { const w = JSON.parse(echt[k]); let z = w; for (const f of weg.slice(0, -1)) z = z[f]; z[weg.at(-1)] = [null, 'x', {}, -5, []][(n + weg.length) % 5]; faelle.push([k, JSON.stringify(w), weg.join('.')]); });
  }
  const schlecht = []; const seiten = await Promise.all([0, 1, 2].map(async () => { const c = await b.newContext({ viewport: { width: 1180, height: 820 }, serviceWorkers: 'block' }); const s = await c.newPage(); const f = fehlerVon(s); s.on('dialog', (d) => d.accept()); await s.goto(`${BASE}/robots.txt`); return { s, f }; }));
  let i = 0;
  await Promise.all(seiten.map(async ({ s, f }) => {
    for (;;) {
      const fall = faelle[i++]; if (!fall) return; const [k, u, weg] = fall; f.length = 0; let was = '';
      try {
        await s.evaluate(([alle, key, wert]) => { localStorage.clear(); for (const [a, w] of Object.entries(alle)) localStorage.setItem(a, w); localStorage.setItem(key, wert); }, [echt, k, u]);
        await s.goto(`${BASE}/?n=${i}#master`, { waitUntil: 'domcontentloaded' });
        was = 'startet nicht'; await s.waitForFunction(() => window.dartcam?.master?.inited, null, { timeout: 8000 });
        was = 'nicht bedienbar'; const r = await s.evaluate(async () => {
          const m = window.dartcam.master; const bild = () => new Promise((x) => { requestAnimationFrame(() => setTimeout(x)); }); const aus = [];
          const zu = () => document.querySelectorAll('dialog[open]').forEach((d) => d.close());
          for (const id of ['btn-settings', 'btn-players', 'btn-new-game']) { document.getElementById(id).click(); await bild(); if (!document.querySelector('dialog[open]')) aus.push(`${id} öffnet nicht`); zu(); }
          m.startMatch({ mode: 'x01', startScore: 501 }, [{ name: 'Anna' }, { name: 'Ben' }], 'order'); m.addDart({ number: 20, multiplier: 3, score: 60, name: 'T20' }, { source: 'manual' }); await bild();
          if (m.game.state.players[0].score !== 441) aus.push(`Spielstand ${m.game.state.players[0].score} statt 441`);
          return aus;
        });
        was = r.join(', ');
      } catch (e) { was += ` (${e.message.split('\n')[0]})`; }
      if (f.length) was += ` Skriptfehler: ${[...new Set(f)].slice(0, 2).join(' | ')}`;
      if (was) schlecht.push([weg ? `${k}: ${weg}` : k, u, was]);
    }
  }));
  const gruppen = {}; for (const [k, u, w] of schlecht) (gruppen[`${k.replace('dartcam.', '')} → ${w}`] ??= []).push(u);
  for (const [g, us] of Object.entries(gruppen).slice(0, 40)) console.log(`       ${g}\n         ${us.length}-mal, z. B. ${us[0].slice(0, 200)}`);
  ok(`${faelle.length} Fälle beschädigter Daten: App startet und spielt jedes Mal`, !schlecht.length, schlecht.length ? `${schlecht.length} Fälle` : '');
  await b.close(); ende(errs);
})().catch((e) => { console.error('FEHLER Abbruch:', e.message.split('\n').slice(0, 3).join(' ')); process.exit(1); });
