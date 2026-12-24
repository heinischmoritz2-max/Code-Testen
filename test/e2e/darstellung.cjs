// Darstellung auf allen Bildschirmgrößen – sucht Fehler, die man sonst nur mit den Augen findet.
// Aufruf (App läuft auf Port 8080): NODE_PATH=$(npm root -g) node test/e2e/darstellung.cjs [Breite×Höhe,…]
//
// Größen: schmales Fenster neben einer anderen App (320), iPhones hoch und quer, iPad hoch und quer – jeweils im
// Kameramodus und im manuellen Modus, mit allen Spielarten, 4 Spielern, langen Namen, 1001 und allen Dialogen.
// Geprüft wird je Ansicht:
//  - nichts ragt aus dem Bild oder aus seinem Rahmen, kein Text ist breiter als sein Kasten
//  - Häkchen-Kästchen behalten ihre Größe, zu lange Auswahltexte enden mit „…“
//  - Kopfzeile: alle Knöpfe im Bild, auch mit Online- und Schnittstellen-Anzeige; der Name steht ganz da oder gar nicht
//  - die letzten zwei Runden bleiben in der Karte ihres Spielers
//  - Meldungen liegen über offenen Dialogen und bleiben nach dem Schließen stehen
//  - mit Netlifys Abzeichen (unten rechts, 201 × 64 px): „Weiter“ und Meldungen liegen frei bzw. lassen sich frei schieben
const { chromium } = require('playwright');

const BASE = process.env.BASE || 'http://localhost:8080';
const SIZES = (process.argv[2] || '320x800,375x667,390x844,402x874,430x932,440x956,507x1180,667x375,844x390,744x1133,820x1180,1180x820,1366x1024')
  .split(',').map((s) => s.split('x').map(Number));
const MODES = ['x01', 'atc', 'cricket', 'c121', 'cotrain', 'bobs27', 'shanghai', 'halveit', 'highscore'];
const NAMES = ['Moritz', 'Annabell-Charlotte', 'Maximilianalexander', 'Tim'];

/** Läuft im Browser: alle Darstellungsfehler der sichtbaren Ansicht (oder des obersten Dialogs) */
function scan() {
  const res = [];
  const dlg = [...document.querySelectorAll('dialog[open]')].pop();
  const root = dlg || document.querySelector('.view.active');
  const label = (e) => `${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ''}${typeof e.className === 'string' && e.className ? `.${e.className.trim().split(/\s+/).join('.')}` : ''} „${(e.textContent || e.value || '').trim().replace(/\s+/g, ' ').slice(0, 28)}“`;
  const scrollBox = (e) => { for (let x = e.parentElement; x && x !== dlg; x = x.parentElement) { if (/auto|scroll/.test(getComputedStyle(x).overflowX)) return x; } return null; };
  const ctx = document.createElement('canvas').getContext('2d');
  let n = 0;
  for (const e of root.querySelectorAll('*')) {
    if (!e.offsetParent || e.closest('svg, .toast') || e.matches('.title, .visually-hidden')) continue;
    n++;
    const r = e.getBoundingClientRect(), cs = getComputedStyle(e), box = scrollBox(e);
    if (!box && (r.right > innerWidth + 1 || r.left < -1)) res.push(`ragt aus dem Bild: ${label(e)}`);
    const leaf = !e.children.length || e.matches('button, .chip');
    if (leaf && cs.display !== 'inline' && e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 1 && !e.matches('select, input, textarea')) res.push(`Text breiter als sein Kasten (${e.scrollWidth} > ${e.clientWidth}): ${label(e)}`);
    if (!box && e.matches('button, .chip, .qr, .p-score, .p-last')) {
      let f = e.closest('.player') || e.parentElement;
      while (getComputedStyle(f).display === 'contents') f = f.parentElement; // hat keine eigene Fläche
      const frame = f.getBoundingClientRect();
      if (r.right > frame.right + 1) res.push(`ragt ${Math.round(r.right - frame.right)} px aus dem Rahmen: ${label(e)}`);
    }
    if (e.matches('input[type=checkbox]') && (r.width < 21 || r.height < 21)) res.push(`Häkchen nur ${Math.round(r.width)}×${Math.round(r.height)} px: ${e.id || e.name}`);
    if (e.matches('select')) {
      ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const need = ctx.measureText(e.selectedOptions[0]?.textContent || '').width;
      if (need > e.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) && cs.textOverflow !== 'ellipsis') res.push(`Auswahltext ohne „…“ abgeschnitten: ${e.id || e.name}`);
    }
  }
  // Seite oder Dialog als Ganzes seitlich verschiebbar (auch durch unsichtbare Teile)
  const ganz = dlg || document.documentElement;
  if (ganz.scrollWidth > ganz.clientWidth + 1) res.push(`${dlg ? 'Dialog' : 'Seite'} lässt sich seitlich verschieben`);
  // Kopfzeile: Name ganz oder gar nicht, Knöpfe nebeneinander und groß genug
  const title = !dlg && root.querySelector('.topbar .title');
  if (title && title.firstChild) {
    const range = document.createRange(); range.selectNodeContents(title);
    const t = range.getBoundingClientRect(), b = title.getBoundingClientRect();
    const visible = t.top < b.bottom - 2;
    if (visible && t.right > b.right + 1) res.push(`Name in der Kopfzeile abgeschnitten (${Math.round(t.width)} > ${Math.round(b.width)} px)`);
    const btns = [...root.querySelectorAll('.topbar button')].map((x) => x.getBoundingClientRect());
    for (let i = 1; i < btns.length; i++) if (btns[i].left < btns[i - 1].right - 1) res.push('Knöpfe in der Kopfzeile überlappen sich');
    if (btns.some((x) => x.width < 36 || x.height < 36)) res.push('Knopf in der Kopfzeile kleiner als 36 px');
  }
  return { res, n, root: root.id };
}

(async () => {
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const found = new Map(); // Fehler → Größen und Ansichten
  const stats = { views: 0, elements: 0 };
  const add = (what, size, where) => { const f = found.get(what) || found.set(what, { sizes: new Set(), where: new Set() }).get(what); f.sizes.add(size); f.where.add(where); };

  const run = async ([w, h], play) => {
    const size = `${w}×${h} ${play === 'manual' ? 'manuell' : 'Kamera'}`;
    const c = await browser.newContext({ viewport: { width: w, height: h } });
    await c.addInitScript((pm) => { if (!localStorage.getItem('dartcam.settings')) localStorage.setItem('dartcam.settings', JSON.stringify({ speech: false, commitDelay: false })); localStorage.setItem('dartcam.playMode', JSON.stringify(pm)); }, play);
    const p = await c.newPage();
    p.on('dialog', (d) => d.accept());
    p.on('pageerror', (e) => add(`Skriptfehler: ${e.message}`, size, 'Seite'));
    const check = async (where, root) => {
      await p.evaluate(() => new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(r)); }));
      const out = await p.evaluate(scan);
      stats.views++; stats.elements += out.n;
      if (out.root !== root) add(`falsche Ansicht geprüft (${out.root} statt ${root})`, size, where);
      for (const f of out.res) add(f, size, where);
    };
    const closeAll = () => p.evaluate(() => document.querySelectorAll('dialog[open]').forEach((d) => d.close()));

    await p.goto(`${BASE}/`); await check('Start', 'view-home');
    await p.goto(`${BASE}/?m=1#master`); await p.waitForFunction(() => window.dartcam?.master?.inited);
    if (await p.evaluate(() => window.dartcam.master.playMode) !== play) add('Modus für die Prüfung nicht aktiv', size, 'Start');
    // Zwei Spieler mit abgeschlossenen Spielen (Tabelle, Verlauf, Diagramm, Heatmap)
    await p.evaluate((names) => {
      const m = window.dartcam.master, ids = names.map((n) => m.playerStore.create(n).id);
      const T = (n, k = 1) => ({ number: n, multiplier: k, score: n * k, name: '' });
      for (let r = 0; r < 3; r++) {
        m.startMatch({ mode: 'x01', startScore: 101 }, names.map((name, i) => ({ name, profileId: ids[i] })), 'order');
        for (let guard = 0; !m.game.state.finished && guard < 40; guard++) { const s = m.game.state.players[m.game.state.current].score; m.addDart(s <= 40 && s % 2 === 0 ? T(s / 2, 2) : s > 40 ? T(20) : T(1), { source: 'manual', point: { x: r * 4, y: -135 } }); }
      }
    }, NAMES.slice(0, 2));
    await check('Spielende', 'view-master');

    for (const mode of MODES) {
      for (const [count, start] of mode === 'x01' ? [[2, 501], [3, 501], [4, 1001]] : [[4, 501]]) {
        await p.evaluate(([gameMode, names, startScore]) => {
          const m = window.dartcam.master;
          m.startMatch({ mode: gameMode, startScore, legsToWin: 3, setsToWin: gameMode === 'x01' ? 3 : undefined }, names.map((name) => ({ name })), 'order');
          for (let i = 0; i < names.length * 6 + 1; i++) { m.addDart({ number: i % 5 === 4 ? 19 : 20, multiplier: 3, score: 0, name: '' }, { source: 'manual' }); if (m.playMode === 'camera' && m.summary().turn.darts.length >= 3) m.advanceTurn(); m.lastAdvance = 0; }
        }, [mode, NAMES.slice(0, count), start]);
        await check(`Spiel ${mode} mit ${count} Spielern`, 'view-master');
      }
    }
    await p.evaluate((names) => window.dartcam.master.startMatch({ mode: 'x01', startScore: 501 }, names.map((name) => ({ name })), 'bull'), NAMES.slice(0, 2));
    await check('Ausbullen', 'view-master');
    await p.evaluate(() => window.dartcam.master.startMatch({ mode: 'x01', startScore: 501 }, [{ name: 'Moritz' }], 'order'));

    // Kopfzeile mit allen Anzeigen (Online-Spiel und Schnittstelle verbunden)
    await p.evaluate(() => { for (const id of ['chip-online', 'chip-api']) document.getElementById(id).hidden = false; document.getElementById('chip-cams').textContent = '📷 4/5'; });
    await check('Kopfzeile mit allen Anzeigen', 'view-master');
    if (play === 'camera') for (const tab of ['cams', 'online', 'api', 'measure']) {
      await p.evaluate((t) => { document.querySelector(`.tab[data-tab=${t}]`).click(); document.querySelectorAll('.side-panel details').forEach((d) => { d.open = true; }); }, tab);
      await check(`Reiter ${tab}`, 'view-master');
    }

    // Punkte an andere Apps: alle Karten in ihren längsten Zuständen, zusammen mit einem Gegner in der anderen App
    const app = (fn, arg) => p.evaluate(fn, arg);
    await app((names) => {
      const m = window.dartcam.master, c = structuredClone(m.transfer.config);
      for (const id of ['dartcounter', 'dartsscorer180', 'dartkamm_api']) c[id].on = true;
      window.__conf = structuredClone(m.transfer.config);
      m.api.pageLink = true;
      m.transfer.configure({ ...c, release: 'manual' });
      m.startMatch({ mode: 'x01', startScore: 1001, legsToWin: 3 }, [{ name: names[2] }, { name: names[1], external: true }], 'order');
    }, NAMES);
    await check('Eintrag-Hilfe bereit', 'view-master');
    const turnOf = (n) => app((x) => { const m = window.dartcam.master; for (let i = 0; i < 3; i++) m.addDart({ number: x, multiplier: 3, score: 0, name: '' }, { source: 'manual' }); m.commits.flush(); m.lastAdvance = 0; m.nextGuard = null; if (m.game.state.turn.complete) m.advanceTurn(); }, n);
    await turnOf(20); await turnOf(19);
    await check('Eintrag-Hilfe mit offenen Aufnahmen', 'view-master');
    await p.click('#transfer-cards [data-id=dartcounter] [data-t=other]');
    await check('Eintrag-Hilfe: Stand abfragen', 'view-master');
    await p.fill('#transfer-cards [data-shown]', '830'); await p.click('#transfer-cards [data-t=check]');
    await app(() => { const a = window.dartcam.master.transfer.get('dartkamm_api'); a.release(); if (a.head?.msg) a.onAck({ eventId: a.head.msg.eventId, status: 'rejected', reason: 'Empfänger ist mit einem anderen Spiel verbunden' }); window.dartcam.master.transferUi.render(); });
    if (await p.locator('#transfer-cards .tcard.bad').count() !== 2) add('Karten für Abweichung und Ablehnung fehlen', size, 'Eintrag-Hilfe');
    await check('Abweichung und Ablehnung', 'view-master');
    if (play === 'camera') {
      await app(() => { document.querySelector('.tab[data-tab=api]').click(); document.querySelectorAll('.side-panel details').forEach((d) => { d.open = true; }); document.querySelector('[data-a=test]').click(); });
      await p.waitForTimeout(100);
      await check('Reiter Dart-Apps mit allen Zielen', 'view-master');
    }
    await app(() => { const m = window.dartcam.master; m.transfer.configure(window.__conf); m.api.pageLink = false; m.startMatch({ mode: 'x01', startScore: 501 }, [{ name: 'Moritz' }], 'order'); });

    // Netlifys Abzeichen: „Weiter“ liegt auf normalen iPhones und dem iPad ohne Schieben frei, sonst nach dem Schieben; Meldung darüber
    const badge = await p.evaluate(() => {
      const f = Object.assign(document.createElement('iframe'), { id: 'nl-badge-frame', style: 'position:fixed;bottom:0;right:0;border:0;width:201px;height:64px;z-index:2147483645' });
      document.body.appendChild(f);
      const hits = (e) => { const a = f.getBoundingClientRect(), r = e.getBoundingClientRect(); return r.right > a.left && r.bottom > a.top && r.top < a.bottom; };
      const next = document.querySelector('#btn-next'), toast = document.querySelector('.toast');
      window.scrollTo(0, 0);
      const covered = hits(next);
      toast.textContent = 'Eine längere Meldung, die auf dem iPhone über mehrere Zeilen geht und lesbar bleiben muss'; toast.classList.add('show');
      toast.style.transition = 'none'; // Endlage messen, nicht die Bewegung dorthin
      const toastCovered = hits(toast);
      toast.style.transition = '';
      toast.classList.remove('show');
      window.scrollTo(0, document.documentElement.scrollHeight);
      const last = [...document.querySelectorAll('.view.active button, .view.active summary')].filter((e) => e.offsetParent).pop();
      const res = { covered, toastCovered, lastCovered: hits(last), scrollable: next.getBoundingClientRect().bottom <= innerHeight - 64 };
      window.scrollTo(0, 0); f.remove();
      return res;
    });
    if (play === 'manual' && h >= 800 && w >= 375 && badge.covered) add('„Weiter“ liegt unter Netlifys Abzeichen', size, 'Spiel');
    if (!badge.scrollable) add('„Weiter“ lässt sich nicht über Netlifys Abzeichen schieben', size, 'Spiel');
    if (badge.toastCovered) add('Meldung liegt unter Netlifys Abzeichen', size, 'Spiel');
    if (badge.lastCovered) add('Letzter Knopf der Seite liegt unter Netlifys Abzeichen', size, 'Spiel');

    // Dialoge
    await p.click('#btn-new-game');
    for (const mode of MODES) {
      await p.evaluate((v) => { const s = document.querySelector('#form-newgame [name=mode]'); s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })); }, mode);
      await check(`Neues Spiel ${mode}`, 'dlg-newgame');
    }
    await closeAll(); await p.click('#btn-players'); await p.click('#pl-table [data-pl=show]'); await check('Spieler', 'dlg-players');
    const reach = await p.evaluate(() => ['rename', 'delete'].filter((a) => { const b = document.querySelector(`#pl-detail [data-pl=${a}]`); const r = b?.getBoundingClientRect(); return !(r && r.width && r.left >= 0 && r.right <= innerWidth); }));
    if (reach.length) add(`Spieler: ${reach.join(', ')} in der Einzelansicht nicht erreichbar`, size, 'Spieler');
    await p.click('#pl-detail [data-pl=heat]'); await p.evaluate(() => document.querySelector('#dlg-players').close()); await check('Heatmap', 'dlg-heat'); await closeAll();
    await p.click('#btn-settings'); await p.evaluate(() => document.querySelectorAll('#dlg-settings details').forEach((d) => { d.open = true; })); await check('Einstellungen', 'dlg-settings'); await closeAll();

    // Meldung bei offenem Dialog: darüber sichtbar, nach dem Schließen noch da
    await p.evaluate(() => document.querySelector('#btn-keypad').click());
    await check('Eingabe', 'dlg-keypad');
    if (play === 'camera') {
      await p.click('#dlg-keypad [data-mult="3"]'); await p.click('#keys button[value="25"]');
      const seen = () => p.waitForFunction(() => {
        const t = document.querySelector('.toast'), r = t.getBoundingClientRect();
        if (getComputedStyle(t).opacity !== '1') return false;
        t.style.pointerEvents = 'auto';
        const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        t.style.pointerEvents = '';
        return top === t && /Triple-Bull/.test(t.textContent) && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
      }, null, { timeout: 1500 }).then(() => true, () => false);
      if (!await seen()) add('Meldung hinter dem offenen Dialog', size, 'Eingabe');
      await closeAll();
      if (!await seen()) add('Meldung mit dem Dialog verschwunden', size, 'Eingabe');
    }
    await p.evaluate(() => { for (const d of document.querySelectorAll('dialog[open]')) d.close(); });

    if (play === 'camera') {
      await p.goto(`${BASE}/?m=2#camera`); await p.waitForSelector('#view-camera.active'); await check('Zusatzkamera', 'view-camera');
      await p.goto(`${BASE}/?watch=ABC234#watch`); await p.waitForSelector('#view-watch.active'); await check('Zuschauer', 'view-watch');
    }
    await c.close();
  };

  const jobs = SIZES.flatMap((s) => [[s, 'camera'], [s, 'manual']]);
  await Promise.all(Array.from({ length: 4 }, async () => { while (jobs.length) { const j = jobs.shift(); await run(...j); } }));
  await browser.close();

  for (const [what, f] of found) console.log(`FEHLER ${what}\n       ${[...f.sizes].join(', ')} | ${[...f.where].slice(0, 4).join(', ')}${f.where.size > 4 ? ' …' : ''}`);
  console.log(`${found.size ? `\n${found.size} Darstellungsfehler` : 'OK     keine Darstellungsfehler'} – ${SIZES.length} Größen, 2 Modi, ${stats.views} Ansichten, ${stats.elements} Elemente geprüft`);
  process.exit(found.size ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
