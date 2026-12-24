// Aufruf: node test/e2e/sicherheit.cjs        (App auf :8080, Verbindungsserver auf 127.0.0.1:9000)
//
// Versucht, über alle Wege fremden Code einzuschleusen oder die App mit kaputten Nachrichten zu stören:
//  A) präparierte Sicherungsdatei (jeder Text darin ist ein Angriff, Zahlen sind durch Text ersetzt)
//  B) Schnittstelle (BroadcastChannel) mit Angriffs-Namen und unsinnigen Befehlen
//  C) Online-Gegner, Chat, Zusatzkamera und Zuschauer mit Angriffs-Namen und wirren Nachrichten
//  D) Adresszeile (?join=, ?watch=, #…)
// Danach werden alle Ansichten und Dialoge geöffnet. Bestanden heißt: Nichts davon wurde ausgeführt oder als HTML eingebaut,
// und die App ist weiter bedienbar.
const { chromium } = require('playwright');
const ansichten = require('./ansichten.cjs');
const { ok, ende, fehlerVon } = require('./pruefer.cjs')();
const BASE = process.env.BASE || 'http://localhost:8080';
const N = `'"><svg onload=X()>`;                                                // Namen sind auf 20 Zeichen begrenzt
const L = `'"></td><img src=x onerror=X()><svg onload=X()><b onmouseover=X() `; // längere Texte

(async () => {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const errs = [];
  const seite = async (init = {}) => {
    const c = await b.newContext({ viewport: { width: 1180, height: 1000 }, permissions: ['camera'] });
    const p = await c.newPage(); fehlerVon(p, errs); p.on('dialog', (d) => d.accept());
    await p.addInitScript((data) => {
      window.__xss = 0; window.X = () => { window.__xss++; };
      if (sessionStorage.getItem('v')) return; sessionStorage.setItem('v', '1');
      for (const [k, v] of Object.entries(data)) localStorage.setItem(`dartcam.${k}`, JSON.stringify(v));
    }, init);
    return p;
  };
  /** Eingeschleuste Teile im ganzen Dokument (auch in geschlossenen Dialogen) */
  const spuren = (p) => p.evaluate(() => ({ x: window.__xss, el: [...document.querySelectorAll('[onload],[onerror],[onmouseover],img[src="x"]')].map((e) => `${e.tagName} in #${e.closest('[id]')?.id}`) }));
  const sauber = async (p, was) => { const s = await spuren(p); ok(`${was}: nichts ausgeführt, nichts als HTML eingebaut`, !s.x && !s.el.length, s.x || s.el.length ? JSON.stringify(s) : ''); };

  // ------------------------------------------------------------------ A) Sicherungsdatei
  {
    const peer = { peerHost: '127.0.0.1', peerPort: '9000', peerPath: '/' };
    const p = await seite({ settings: { speech: false, commitDelay: false }, playMode: 'camera' });
    await ansichten(p, BASE, async () => {}, { start: false, nurDialoge: true }); // echte Daten entstehen lassen
    await p.goto(`${BASE}/?b=1#master`); await p.waitForFunction(() => window.dartcam?.master?.inited);
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#btn-players').then(() => p.click('#dlg-players [data-backup=save]'))]);
    const echt = JSON.parse(require('fs').readFileSync(await dl.path(), 'utf8'));
    ok('Ausgangslage: echte Sicherung mit Spieler und Verlauf', echt.data.players.players.length > 0 && echt.data.players.history.length > 0);
    ok('Sicherung enthält kein Kopplungsgeheimnis und keinen Token', !('pairToken' in echt.data) && !('token' in (echt.data.settings || {})) && !('transfer' in echt.data));
    // 1. nur Texte ersetzt, 2. auch Zahlen und Ja/Nein durch Text ersetzt
    const giftig = (v, tief, zahlen) => Array.isArray(v) ? v.map((x) => giftig(x, tief + 1, zahlen))
      : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, giftig(x, tief + 1, zahlen)]))
        : typeof v === 'string' ? L : zahlen && v !== null ? L : v;
    for (const [name, zahlen] of [['Texte', false], ['Texte, Zahlen und Schalter', true]]) {
      const böse = { ...echt, createdAt: L, data: giftig(echt.data, 0, zahlen) };
      // Kennungen gültig lassen, sonst sortiert schon die Prüfung alles aus und der Angriff käme gar nicht an
      const pl = echt.data.players;
      böse.data.players.players.forEach((x, i) => { x.id = pl.players[i].id; x.name = N; });
      böse.data.players.history.forEach((x, i) => { x.id = pl.history[i].id; });
      böse.data.usbCams = [{ slot: L, name: L, deviceId: L, label: L, on: true }]; böse.data.camRegistry = { [L]: { name: L, role: L } };
      böse.data['calib.local'] = { points: [{ x: 0.2, y: 0.2 }, { x: 0.8, y: 0.2 }, { x: 0.8, y: 0.8 }, { x: 0.2, y: 0.8 }], name: L, lens: L, size: L, at: L };
      const q = await seite({ settings: { speech: false, commitDelay: false }, playMode: 'camera' });
      await q.goto(`${BASE}/#master`); await q.waitForFunction(() => window.dartcam?.master?.inited);
      await q.setInputFiles('#backup-file', { name: 'boese.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(böse)) });
      await q.waitForSelector('#dlg-restore[open]');
      await sauber(q, `Sicherung (${name}), Vorschau`);
      await Promise.all([q.waitForEvent('load'), q.click('#dlg-restore button[value=replace]')]);
      const läuft = await q.waitForFunction(() => window.dartcam?.master?.inited, null, { timeout: 8000 }).then(() => true, () => false);
      ok(`Sicherung (${name}): App startet danach normal`, läuft);
      await q.evaluate((s) => { const x = JSON.parse(localStorage.getItem('dartcam.settings')) || {}; localStorage.setItem('dartcam.settings', JSON.stringify({ ...x, ...s })); localStorage.setItem('dartcam.playMode', '"camera"'); }, { ...peer, speech: false });
      const wo = [];
      await ansichten(q, BASE, async (n) => { const s = await spuren(q); if (s.x || s.el.length) wo.push(`${n}: ${s.el.slice(0, 2).join(', ')} ${s.x}`); }, { namen: [N, N] });
      ok(`Sicherung (${name}): alle Ansichten und Dialoge sauber`, !wo.length, wo.slice(0, 4).join(' | '));
      await q.context().close();
    }
    await p.context().close();
  }

  // ------------------------------------------------------------------ B) Schnittstelle
  {
    const p = await seite({ settings: { speech: false, commitDelay: false }, playMode: 'camera' });
    await p.goto(`${BASE}/#master`); await p.waitForFunction(() => window.dartcam?.master?.inited);
    await p.evaluate(([n, l]) => {
      const c = new BroadcastChannel('dartcam'); const s = (m) => c.postMessage({ dartcam: true, ...m });
      s({ cmd: 'newGame', config: { mode: 'x01', startScore: l, players: [n, l], outMode: l, participants: [{ name: n, profileId: l, bot: l }, { name: l }] }, starter: l });
      s({ cmd: 'newGame', config: { mode: l, players: [n, n] } }); s({ cmd: 'newGame', config: [] }); s({ cmd: 'newGame', config: null });
      s({ cmd: 'dart', segment: l }); s({ cmd: 'dart', number: 1e9, multiplier: -3 }); s({ cmd: 'dart', number: '20', multiplier: '3' }); s({ cmd: 'dart', segment: { toString: 1 } });
      s({ cmd: 'correct', index: -1, segment: 'T20' }); s({ cmd: 'correct', index: 99, segment: 'T20' }); s({ cmd: 'setMode', mode: l }); s({ cmd: 'ack', eventId: l, status: l, reason: l });
      s({ cmd: 'linkMatch', matchId: l }); s({ cmd: 'state', players: [{ name: l, score: l }] }); s({ cmd: l }); s({ cmd: 'getState' }); s({ cmd: 'x'.repeat(1e5) });
      for (const m of [null, 1, 'text', [], { cmd: 5 }]) c.postMessage(m);
    }, [N, L]);
    await p.waitForTimeout(400);
    await sauber(p, 'Schnittstelle');
    const vorher = await p.evaluate(() => { const m = window.dartcam.master; m.startMatch({ mode: 'x01', startScore: 501 }, [{ name: 'A' }, { name: 'B' }], 'order'); return m.summary().players[0].score; });
    await p.evaluate(() => new BroadcastChannel('dartcam').postMessage({ dartcam: true, cmd: 'dart', segment: 'T20' })); await p.waitForTimeout(200);
    ok('Schnittstelle: danach zählt ein gültiger Befehl richtig', vorher === 501 && await p.evaluate(() => window.dartcam.master.summary().players[0].score) === 441);
    await p.context().close();
  }

  // ------------------------------------------------------------------ C) andere Geräte
  {
    const s = { speech: false, commitDelay: false, peerHost: '127.0.0.1', peerPort: '9000', peerPath: '/' };
    const host = await seite({ settings: { ...s, myName: 'Anna' }, playMode: 'camera' });
    await host.goto(`${BASE}/#master`);
    await host.waitForFunction(() => /^[A-Z0-9]{6}$/.test(document.querySelector('#pair-code').textContent), null, { timeout: 15000 });
    await host.click('.tab[data-tab=online]'); await host.click('#btn-host');
    await host.waitForSelector('#online-status b.code', { timeout: 15000 });
    const code = await host.textContent('#online-status b.code'), pair = await host.textContent('#pair-code');
    // Fremdes Programm mit PeerJS: hält sich an kein Protokoll
    const fremd = await seite();
    await fremd.goto(`${BASE}/docs/API.md`); await fremd.addScriptTag({ url: `${BASE}/vendor/peerjs.min.js` });
    const wirr = [null, 1, 'x', [], {}, { t: 5 }, { t: 'chat' }, { t: 'chat', text: L }, { t: 'chat', text: { a: 1 } }, { t: 'action' }, { t: 'action', a: null }, { t: 'action', a: { kind: 'dart', n: L, m: L } }, { t: 'action', a: { kind: 'dart', n: 99, m: 9 } }, { t: 'action', a: { kind: 'correct', index: 1e9 } }, { t: 'action', a: { kind: L } }, { t: 'game', game: { config: { players: [L] } } }, { t: 'game' }, { t: 'hello', name: L }, { t: 'hello' }, { t: 'busy' }];
    await fremd.evaluate(async ([to, name, msgs]) => {
      const peer = window.__peer = new window.Peer({ host: '127.0.0.1', port: 9000, path: '/' });
      await new Promise((r) => { peer.on('open', r); });
      const c = window.__c = peer.connect(to, { reliable: true }); await new Promise((r) => { c.on('open', r); });
      c.send({ t: 'hello', name, app: 'dartcam', v: 1 }); await new Promise((r) => { setTimeout(r, 600); });
      for (const m of msgs) c.send(m);
    }, [`dartcam-v1-match-${code}`, L, wirr]).catch((e) => ok('Fremdes Programm verbindet sich', false, e.message.split('\n')[0]));
    await host.waitForTimeout(800);
    ok('Online: Angriffs-Name steht nur als Text da', (await host.textContent('#online-status')).includes('<svg') || (await host.textContent('#online-status')).includes('<img'), await host.textContent('#online-status'));
    await sauber(host, 'Online-Gegner und Chat');
    ok('Online: Spiel läuft weiter, niemand hat unerlaubt gepunktet', await host.evaluate(() => { const g = window.dartcam.master.summary(); return g.players.length === 2 && g.players[1].score === 501; }));
    // Als Zusatzkamera ohne Geheimnis und mit Unsinn
    await fremd.evaluate(async ([to, l]) => {
      const c = window.__peer.connect(to, { reliable: true }); await new Promise((r) => { c.on('open', r); setTimeout(r, 3000); });
      for (const m of [{ t: 'hello', camId: l, name: l, calibrated: l, calib: l, lens: l, moved: l, size: l }, { t: 'status', name: l, fps: l, res: l }, { t: 'det', ev: { type: 'dart', x: l, y: l, conf: l, name: l } }, { t: 'det', ev: null }, { t: 'det' }, { t: 'note', text: l }, { t: 'pong', a: l, b: l }, { t: 'hello', camId: { a: 1 } }, { t: 'hello' }, null, 5]) c.send(m);
    }, [`dartcam-v1-dev-${pair}`, L]).catch((e) => ok('Fremde Kamera verbindet sich', false, e.message.split('\n')[0]));
    await host.waitForTimeout(800);
    await host.click('.tab[data-tab=cams]'); await host.evaluate(() => window.dartcam.master.render()); await host.waitForTimeout(300); // auch den gemeldeten Status anzeigen
    ok('Zusatzkamera: Angreifer ist wirklich angekommen (Name als Text in der Liste)', (await host.textContent('#cam-list')).includes('onerror'), (await host.textContent('#cam-list')).slice(0, 120));
    await sauber(host, 'Zusatzkamera');
    // Zuschauer eines böswilligen Gastgebers
    const zu = await seite({ settings: s });
    const ziel = await fremd.evaluate(async (l) => {
      const p = new window.Peer('dartcam-v1-watch-BOESERGAST', { host: '127.0.0.1', port: 9000, path: '/' }); await new Promise((r) => { p.on('open', r); });
      p.on('connection', (c) => { const los = () => {
        for (const m of [{ t: 'hello', app: l }, { t: 'state', state: { title: l, players: [{ name: l, score: l, legs: l }, { name: l, score: l, legs: l }], current: 0, lastThree: [l, l], checkout: [l], finished: false }, sentAt: l }, { t: 'event', ev: { player: l, score: l, bust: l } }, { t: 'state', state: { players: 5 } }, { t: 'state', state: null }, { t: 'state' }, null]) c.send(m);
      }; c.on('open', los); c.once('data', los); }); return p.id; // noch einmal, wenn der Zuschauer sich meldet: Die ersten Nachrichten gehen im Browser manchmal verloren
    }, L);
    await zu.goto(`${BASE}/?watch=BOESERGAST#watch`);
    await zu.waitForFunction(() => /onerror/.test(document.querySelector('#watch-score').textContent), null, { timeout: 20000 }).catch(() => {}); await zu.waitForTimeout(500);
    ok('Zuschauer: Angriff ist angekommen (steht als Text da)', (await zu.textContent('#watch-score')).includes('onerror'), `${ziel}: ${(await zu.textContent('#watch-score')).slice(0, 80)}`);
    await sauber(zu, 'Zuschauer');
    // Gast bei einem böswilligen Gastgeber: Spielstand, Name, Kameratitel
    const gast = await seite({ settings: { ...s, myName: 'Ben' }, playMode: 'camera' });
    await gast.goto(`${BASE}/#master`); await gast.waitForFunction(() => window.dartcam?.master?.inited);
    const spiel = await gast.evaluate(() => { const m = window.dartcam.master; m.startMatch({ mode: 'x01', startScore: 501 }, [{ name: 'A' }, { name: 'B' }], 'order'); return m.game.toJSON(); });
    await fremd.evaluate(async ([l, g]) => {
      const p = new window.Peer('dartcam-v1-match-BOESEX', { host: '127.0.0.1', port: 9000, path: '/' }); await new Promise((r) => { p.on('open', r); });
      const gift = (v) => (Array.isArray(v) ? v.map(gift) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'mode' ? x : gift(x)])) : typeof v === 'string' ? l : v);
      const canvas = document.createElement('canvas'); canvas.getContext('2d');
      p.on('connection', (c) => c.on('open', () => {
        c.send({ t: 'hello', name: l, app: 'dartcam', v: 1 }); c.once('data', () => c.send({ t: 'hello', name: l, app: 'dartcam', v: 1 })); // wie der echte Gastgeber: auf die Vorstellung des Gastes antworten
        p.call(c.peer, canvas.captureStream(5), { metadata: { camId: l, label: l, primary: l } });
        setTimeout(() => { for (const m of [{ t: 'game' }, { t: 'game', game: l }, { t: 'game', game: { ...g, config: { ...g.config, players: [l, l], id: 'x1' } } }, { t: 'game', game: gift(g) }, { t: 'game', game: { ...g, actions: [{ type: 'dart', n: l, m: l }, null, 5, { type: l }] } }, { t: 'chat', text: l }]) c.send(m); }, 300);
      }));
    }, [L, spiel]);
    await gast.click('.tab[data-tab=online]'); await gast.fill('#join-code', 'BOESEX'); await gast.click('#btn-join');
    const verbunden = await gast.waitForFunction(() => /Verbunden mit/.test(document.querySelector('#online-status').textContent), null, { timeout: 12000 }).then(() => true, () => false);
    await gast.waitForTimeout(1200);
    ok('Gast: ist mit dem böswilligen Gastgeber verbunden', verbunden, (await gast.textContent('#online-status')).slice(0, 60));
    await sauber(gast, 'Gast bei böswilligem Gastgeber');
    // Zusatzkamera an einem böswilligen Hauptgerät
    const kam = await seite({ settings: s });
    await fremd.evaluate(async ([l, st]) => {
      const p = new window.Peer('dartcam-v1-dev-BOESEH', { host: '127.0.0.1', port: 9000, path: '/' }); await new Promise((r) => { p.on('open', r); });
      p.on('connection', (c) => { const los = () => { window.__angekommen = true; for (const m of [null, 5, { t: l }, { t: 'cmd' }, { t: 'cmd', cmd: l }, { t: 'cmd', cmd: 'res', value: l }, { t: 'state' }, { t: 'state', state: { players: [{ name: l, score: l }], current: 0, turn: { darts: [{ name: l }], score: l }, checkout: [l] } }, { t: 'state', state: { ...st, players: null } }]) c.send(m); }; c.on('open', los); c.once('data', los); });
    }, [L, {}]);
    await kam.goto(`${BASE}/?join=BOESEH#camera`);
    await kam.waitForFunction(() => /onerror/.test(document.querySelector('#remote-score').textContent), null, { timeout: 20000 }).catch(() => {}); await kam.waitForTimeout(500);
    ok('Kamera: war mit dem böswilligen Hauptgerät verbunden und zeigt den Text nur als Text', (await fremd.evaluate(() => !!window.__angekommen)) && (await kam.textContent('#remote-score')).includes('onerror'), (await kam.textContent('#remote-score')).slice(0, 60));
    await sauber(kam, 'Kamera an böswilligem Hauptgerät');
    for (const x of [host, fremd, zu, gast, kam]) await x.context().close();
  }

  // ------------------------------------------------------------------ D) Adresszeile
  {
    const p = await seite({ settings: { speech: false } });
    for (const u of [`/?join=${encodeURIComponent(L)}#camera`, `/?watch=${encodeURIComponent(L)}#watch`, `/?watch=${encodeURIComponent(L)}`, `/#${encodeURIComponent(L)}`, `/?freigabe=${encodeURIComponent(L)}`]) { await p.goto(BASE + u); await p.waitForTimeout(250); await sauber(p, `Adresse ${decodeURIComponent(u).slice(0, 14)}…`); }
    await p.context().close();
  }
  // PeerJS selbst wirft bei einer leeren Nachricht (null) einen Fehler in seine eigene Verbindung – ohne Folgen für die App
  await b.close(); ende(errs.filter((e) => !/__peerData/.test(e)));
})().catch((e) => { console.error('FEHLER Abbruch:', e.message.split('\n').slice(0, 3).join(' ')); process.exit(1); });
