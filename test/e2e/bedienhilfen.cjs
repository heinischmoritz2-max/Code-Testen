// Aufruf: node test/e2e/bedienhilfen.cjs        (App unter http://localhost:8080, sonst BASE=http://… setzen)
//
// Barrierefreiheit: prüft alle Ansichten, Reiter und Dialoge mit axe-core gegen WCAG 2.1 A/AA (Namen von Knöpfen und Feldern,
// Kontraste, Reihenfolge der Überschriften, Rollen …), dazu Tastaturbedienung, sichtbaren Fokus und „Bewegung reduzieren“.
// Eine automatische Prüfung findet nur einen Teil der Probleme – VoiceOver am echten iPad ersetzt sie nicht.
const { chromium } = require('playwright');
const ansichten = require('./ansichten.cjs');
const { ok, ende, fehlerVon } = require('./pruefer.cjs')();
const BASE = process.env.BASE || 'http://localhost:8080';
const AXE = require.resolve('axe-core/axe.min.js');
// Bewusste Ausnahmen beim Kontrast (qa/BEDIENHILFEN.md): die letzten zwei Runden neben dem Rest sollen auf Wunsch blass im
// Hintergrund stehen, geschlossene Cricket-Felder sind als „erledigt“ gedimmt. Beides steht auch als Text für Vorleser bereit.
// Entschieden wird am Element selbst, nicht an axes Suchtext: Der nennt je nach Inhalt mal die Klasse, mal die Beschriftung („Letzte Runden: Bust“).
const AUSNAHMEN = { 'color-contrast': '.p-last, .dead' };
const REGELN = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'];

(async () => {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const errs = []; const funde = new Map(); let geprüft = 0, regelnOk = 0;
  for (const [titel, viewport, playMode] of [['iPad quer', { width: 1180, height: 820 }, 'camera'], ['iPhone', { width: 390, height: 844 }, 'manual']]) {
    const c = await b.newContext({ viewport, permissions: ['camera'], bypassCSP: true }); // axe wird als Skript eingesetzt
    const p = await c.newPage(); fehlerVon(p, errs); p.on('dialog', (d) => d.accept());
    await p.addInitScript((pm) => {
      if (localStorage.getItem('dartcam.settings')) return;
      localStorage.setItem('dartcam.settings', JSON.stringify({ speech: false, commitDelay: false })); localStorage.setItem('dartcam.playMode', JSON.stringify(pm));
    }, playMode);
    await ansichten(p, BASE, async (name, wurzel) => {
      if (!await p.evaluate(() => !!window.axe)) await p.addScriptTag({ path: AXE });
      const r = await p.evaluate(async ([w, tags, ausnahmen]) => {
        const e = await window.axe.run(w, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] });
        for (const v of e.violations) if (ausnahmen[v.id]) v.nodes = v.nodes.filter((n) => !document.querySelector(n.target[0])?.closest(ausnahmen[v.id]));
        return e;
      }, [wurzel, REGELN, AUSNAHMEN]);
      geprüft++; regelnOk += r.passes.length;
      for (const v of r.violations) {
        if (!v.nodes.length) continue;
        const f = funde.get(v.id) || funde.set(v.id, { hilfe: v.help, stufe: v.impact, stellen: new Map(), wo: new Set() }).get(v.id);
        f.wo.add(`${titel}: ${name}`);
        for (const n of v.nodes) f.stellen.set(n.target.join(' '), (n.any[0] || n.all[0] || n.none[0])?.message || '');
      }
    }, { kamera: playMode === 'camera' });
    await c.close();
  }
  ok(`${geprüft} Ansichten ohne Verstoß gegen WCAG 2.1 A/AA (axe-core)`, !funde.size, `${regelnOk} Regelprüfungen bestanden`);
  for (const [id, f] of funde) {
    console.log(`       ${f.stufe} · ${id}: ${f.hilfe} (${f.stellen.size} Stellen; ${[...f.wo].slice(0, 3).join(', ')}${f.wo.size > 3 ? ' …' : ''})`);
    for (const [s, m] of [...f.stellen].slice(0, process.env.ALLE ? 200 : 6)) console.log(`         ${s.slice(0, 110)}${m ? ` – ${m.slice(0, 170)}` : ''}`);
  }

  // ---------------------------------------------------------------- Tastatur
  const c = await b.newContext({ viewport: { width: 1180, height: 820 }, reducedMotion: 'reduce' });
  const p = await c.newPage(); fehlerVon(p, errs);
  await p.addInitScript(() => { localStorage.setItem('dartcam.settings', JSON.stringify({ speech: false, commitDelay: false })); localStorage.setItem('dartcam.playMode', '"manual"'); });
  await p.goto(`${BASE}/#master`); await p.waitForFunction(() => window.dartcam?.master?.inited);
  const rahmen = () => p.evaluate(() => { const e = document.activeElement, s = getComputedStyle(e); return { was: e.id || e.textContent.trim().slice(0, 20) || e.tagName, sichtbar: (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 1) || s.boxShadow !== 'none', da: e !== document.body && !!e.offsetParent }; });
  const weg = []; const ohne = [];
  for (let i = 0; i < 45; i++) { await p.keyboard.press('Tab'); const r = await rahmen(); weg.push(r.was); if (r.da && !r.sichtbar) ohne.push(r.was); }
  ok('Tastatur: Tab erreicht Tastenfeld, „Rückgängig“ und „Weiter“', ['btn-undo', 'btn-next'].every((id) => weg.includes(id)) && weg.includes('20'), [...new Set(weg)].slice(0, 30).join(', '));
  ok('Tastatur: das ausgewählte Element ist immer sichtbar umrandet', !ohne.length, ohne.join(', '));
  await p.focus('#btn-settings'); await p.keyboard.press('Enter');
  ok('Tastatur: Enter öffnet die Einstellungen, der Fokus liegt im Dialog', await p.evaluate(() => document.querySelector('#dlg-settings').open && document.querySelector('#dlg-settings').contains(document.activeElement)));
  for (let i = 0; i < 60; i++) await p.keyboard.press('Tab');
  ok('Tastatur: Tab verlässt den offenen Dialog nicht in die Seite dahinter', await p.evaluate(() => document.activeElement === document.body || document.querySelector('#dlg-settings').contains(document.activeElement)));
  await p.keyboard.press('Escape');
  ok('Tastatur: Esc schließt den Dialog, der Fokus kehrt zum Knopf zurück', await p.evaluate(() => !document.querySelector('#dlg-settings').open && document.activeElement.id === 'btn-settings'));
  ok('Meldungen werden vorgelesen (Statusbereich)', await p.evaluate(() => ['status', 'alert'].includes(document.querySelector('.toast').getAttribute('role')) || !!document.querySelector('.toast').getAttribute('aria-live')));
  ok('Vergrößern mit zwei Fingern ist nicht gesperrt', await p.evaluate(() => !/user-scalable\s*=\s*no|maximum-scale\s*=\s*1(\.0)?\b/.test(document.querySelector('meta[name=viewport]').content)));
  const bewegt = await p.evaluate(() => [...document.querySelectorAll('.view.active *')].filter((e) => { const s = getComputedStyle(e); return s.animationName !== 'none' && parseFloat(s.animationDuration) > 0.01 && s.animationIterationCount === 'infinite'; }).map((e) => e.id || e.className));
  ok('„Bewegung reduzieren“: keine Dauer-Animation', !bewegt.length, bewegt.join(', '));
  await b.close(); ende(errs);
})().catch((e) => { console.error('FEHLER Abbruch:', e.message.split('\n').slice(0, 3).join(' ')); process.exit(1); });
