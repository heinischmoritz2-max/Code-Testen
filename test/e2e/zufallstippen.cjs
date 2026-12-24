// Aufruf: node test/e2e/zufallstippen.cjs [tipps je lauf] [startzahl] [läufe]      (Standard: 400 · 1 · 6)
//
// Tippt wahllos auf alles Sichtbare: Tasten, Dialoge, Auswahllisten, Eingabefelder, zurück, neu laden, Bildschirm drehen.
// Gleiche Startzahl = gleiche Reihenfolge, ein Fund lässt sich also wiederholen.
// Gesucht werden Abstürze, sichtbarer Unsinn („undefined“, „NaN“, „[object Object]“), unmögliche Spielstände und Sackgassen.
const { chromium } = require('playwright');
const { ok, ende } = require('./pruefer.cjs')();
const BASE = process.env.BASE || 'http://localhost:8080'; const TIPPS = +process.argv[2] || 400, START = +process.argv[3] || 1, LAEUFE = +process.argv[4] || 6;
const zufall = (s) => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const TEXTE = ['Anna', 'ÄÖÜß', '', '0', '-5', '180', '999999', '<b>x</b>', '😀😀😀', '1,5', 'a'.repeat(300), '   '];

async function lauf(b, seed) {
  const r = zufall(seed); const wahl = (a) => a[Math.floor(r() * a.length)]; const spur = []; const fund = new Set();
  const c = await b.newContext({ viewport: { width: 1180, height: 820 }, locale: 'de-DE', acceptDownloads: true, permissions: ['camera'] }); const p = await c.newPage();
  p.on('pageerror', (e) => fund.add(`Absturz: ${e.message.slice(0, 160)} | ${(e.stack || '').split('\n')[1]?.trim().slice(0, 110)} | nach: ${spur.slice(-4).join(' → ')}`));
  p.on('dialog', (d) => { spur.push(`Frage „${d.message().slice(0, 40)}“`); (r() < .7 ? d.accept(d.type() === 'prompt' ? wahl(TEXTE) : undefined) : d.dismiss()).catch(() => {}); });
  p.on('popup', (x) => x.close().catch(() => {})); c.on('page', (x) => { if (x !== p) x.close().catch(() => {}); });
  await p.route((u) => !u.href.startsWith(BASE) && u.protocol.startsWith('http'), (x) => x.abort()); // nichts verlässt den Rechner
  // Jeder dritte Lauf mit den Werkseinstellungen (Korrekturfenster und Ansagen an), sonst ohne Wartezeit
  await p.addInitScript((werk) => { if (!location.protocol.startsWith('http')) return; if (!werk && !localStorage.getItem('dartcam.settings')) localStorage.setItem('dartcam.settings', JSON.stringify({ speech: false, commitDelay: false })); }, seed % 3 === 0);
  await p.goto(BASE); await p.waitForFunction(() => window.dartcam?.master);
  for (let i = 0; i < TIPPS; i++) {
    const w = r();
    if (w < .008) { spur.push('neu laden'); await p.reload().catch(() => {}); await p.waitForFunction(() => window.dartcam?.master, null, { timeout: 8000 }).catch(() => fund.add(`Startet nach dem Neuladen nicht mehr | nach: ${spur.slice(-4).join(' → ')}`)); continue; }
    if (w < .016) { const [a, h] = wahl([[1180, 820], [820, 1180], [390, 844], [844, 390]]); spur.push(`Bildschirm ${a}×${h}`); await p.setViewportSize({ width: a, height: h }); continue; }
    if (w < .024) { spur.push('zurück'); await p.goBack({ timeout: 1500 }).catch(() => {}); if (!p.url().startsWith(BASE)) await p.goto(BASE); await p.waitForFunction(() => window.dartcam?.master, null, { timeout: 8000 }).catch(() => fund.add('Startet nach „zurück“ nicht')); continue; }
    // Tippt auf ein zufälliges Element, das wirklich obenauf liegt (sonst käme auch ein Finger nicht hin)
    const was = await p.evaluate(([z, z2, t]) => {
      const dlg = [...document.querySelectorAll('dialog[open]')].pop(); const wo = dlg || document;
      const da = [...wo.querySelectorAll('button, select, input, textarea, summary, a[href], [data-key], [role=button], svg path, svg circle')].filter((e) => { if (e.disabled || e.type === 'file') return false; const k = e.getBoundingClientRect(); return k.width > 2 && k.height > 2 && getComputedStyle(e).visibility !== 'hidden' && e.checkVisibility?.() !== false; });
      if (!da.length) { if (dlg) { dlg.dispatchEvent(new Event('cancel', { cancelable: true })); if (dlg.open) dlg.close(); return 'Esc'; } return 'nichts da'; }
      const flächen = da.filter((e) => e.closest('svg')); const andere = da.filter((e) => !e.closest('svg')); const e = (flächen.length && z2 < .15) || !andere.length ? flächen[Math.floor(z * flächen.length)] : andere[Math.floor(z * andere.length)];
      const name = `${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ''}${e.dataset?.key ? `[${e.dataset.key}]` : ''}„${(e.innerText || e.getAttribute('aria-label') || e.name || '').trim().slice(0, 22)}“`;
      if (e.tagName === 'A') { if (!e.getAttribute('href').startsWith('#')) return `${name} (Verweis übersprungen)`; }
      if (e.tagName === 'SELECT') { e.selectedIndex = Math.floor(z2 * e.options.length); e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); return `${name} = ${e.value}`; }
      if ((e.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit'].includes(e.type)) || e.tagName === 'TEXTAREA') { e.focus(); try { e.value = e.type === 'range' ? String(+e.min + z2 * (e.max - e.min)) : t; } catch { return name; } e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); return `${name} = ${t.slice(0, 12)}`; }
      e.scrollIntoView({ block: 'center' }); const k = e.getBoundingClientRect(); const o = { bubbles: true, cancelable: true, clientX: k.x + k.width * z, clientY: k.y + k.height * z2, pointerId: 1, isPrimary: true };
      e.dispatchEvent(new PointerEvent('pointerdown', o)); e.dispatchEvent(new PointerEvent('pointerup', o)); if (e.click) e.click(); else e.dispatchEvent(new MouseEvent('click', o)); return name;
    }, [r(), r(), wahl(TEXTE)]).catch((e) => { if (!/navigation|destroyed|closed/i.test(e.message)) fund.add(`Prüfskript: ${e.message.slice(0, 120)}`); return 'Seitenwechsel'; });
    spur.push(was); if (i % 5 === 0) await p.waitForTimeout(12);
    if (i % 4 === 0) {
      const übel = await p.evaluate(() => {
        const l = []; const t = document.body.innerText; const m = t.match(/.{0,30}(undefined|\bNaN\b|\[object |Infinity|\bnull\b).{0,30}/); if (m) l.push(`Unsinn sichtbar: „${m[0].replace(/\s+/g, ' ')}“`);
        const s = window.dartcam?.master?.game?.state; if (s?.players) for (const x of s.players) if (typeof x.score === 'number' && (!Number.isFinite(x.score) || (window.dartcam.master.game.config.mode === 'x01' && (x.score < 0 || x.score === 1 && !s.finished && window.dartcam.master.game.config.out === 'double')))) l.push(`Unmöglicher Stand ${x.score}`);
        if (s?.turn?.darts?.length > 3) l.push(`${s.turn.darts.length} Darts in einer Aufnahme`);
        return l;
      }).catch(() => []);
      for (const x of übel) fund.add(`${x} | nach: ${spur.slice(-4).join(' → ')}`);
    }
  }
  // Keine Sackgasse: Dialoge schließen, neu laden, ein Dart muss zählen
  const lebt = await (async () => { await p.goto(BASE + '/?ende#master'); await p.waitForFunction(() => window.dartcam?.master?.inited, null, { timeout: 10000 });
    return p.evaluate(() => { for (const d of document.querySelectorAll('dialog[open]')) d.close(); const m = window.dartcam.master; m.startMatch({ mode: 'x01', startScore: 501, legsToWin: 1, out: 'double' }, [{ name: 'A' }], 'order'); m.addDart({ number: 20, multiplier: 3, score: 60, name: 'T20' }, { source: 'manual' }); return m.game.state.players[0].score === 441; }); })().catch((e) => e.message.slice(0, 120));
  if (lebt !== true) fund.add(`Sackgasse: danach kein Spiel mehr möglich (${lebt})`);
  await c.close(); return { fund: [...fund], arten: new Set(spur.map((x) => x.split(' = ')[0])).size };
}

(async () => {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'] }); const zahlen = Array.from({ length: LAEUFE }, (_, i) => START + i);
  for (let i = 0; i < zahlen.length; i += 3) for (const [n, e] of (await Promise.all(zahlen.slice(i, i + 3).map(async (n) => [n, await lauf(b, n)])))) { ok(`Lauf ${n}: ${TIPPS} wahllose Tipps ohne Absturz und Sackgasse`, !e.fund.length, e.fund.length ? `\n         ${e.fund.join('\n         ')}` : `${e.arten} verschiedene Bedienelemente getroffen`); }
  await b.close(); ende([]);
})().catch((e) => { console.error('FEHLER Abbruch:', e.message.split('\n').slice(0, 3).join(' ')); process.exit(1); });
