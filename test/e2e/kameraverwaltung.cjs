// Aufruf: node test/e2e/kameraverwaltung.cjs /tmp/dartcam-e2e
// Braucht: App unter http://localhost:8080, PeerJS-Server unter 127.0.0.1:9000 (siehe test/e2e/README.md),
// board.y4m und boardB.y4m aus gen-video-normal.cjs.
//
// Zentrale Kameraverwaltung am Hauptgerät („Alle Kameras“) mit vier Kameras gleichzeitig:
//   Kamera dieses Geräts (Chromium-Testkamera) · zwei USB-Kameras am nachgebauten Hub · ein Zusatzgerät (zweiter Browser, PeerJS)
// Geprüft wird das echte Verhalten (Spuren beendet, Zusatzgerät hält wirklich an und bestätigt, Treffer werden
// verworfen, Live-Bilder fallen weg) – nicht nur die Anzeige.
// Alles Nachbildungen in Chromium: Das beweist NICHT, dass bestimmte Kameras oder Safari auf dem iPad so funktionieren.
const { chromium } = require('playwright');

const results = [];
const ok = (n, c, i = '') => { results.push(`${c ? 'OK    ' : 'FEHLER'} ${n}${i ? ' – ' + i : ''}`); };
const PTS = [{ x: 0.5, y: 0.168 }, { x: 0.81125, y: 0.5 }, { x: 0.5, y: 0.832 }, { x: 0.18875, y: 0.5 }];
const PTS_B = [{ x: 0.42737, y: 0.21642 }, { x: 0.77234, y: 0.5415 }, { x: 0.57263, y: 0.78358 }, { x: 0.22766, y: 0.4585 }];
const SETTINGS = { speech: false, commitDelay: false, peerHost: '127.0.0.1', peerPort: '9000', peerPath: '/' };

function hubShim() {
  const md = navigator.mediaDevices; const gum = md.getUserMedia.bind(md); const en = md.enumerateDevices.bind(md);
  const mk = (deviceId, label) => ({ deviceId, label, kind: 'videoinput', groupId: 'hub' });
  window.__hub = { devs: [mk('usb-a', 'Logitech C920'), mk('usb-b', 'USB Capture HDMI')], tracks: [] };
  md.enumerateDevices = async () => [...(await en()).filter((d) => d.kind !== 'videoinput'), ...window.__hub.devs];
  md.getUserMedia = async (c) => {
    const id = c?.video?.deviceId?.exact;
    if (!id) return gum(c);
    const d = window.__hub.devs.find((x) => x.deviceId === id);
    if (!d) throw new DOMException('nicht angeschlossen', 'NotFoundError');
    const s = await gum({ video: { width: c.video.width, height: c.video.height }, audio: false });
    const t = s.getVideoTracks()[0]; const gs = t.getSettings.bind(t);
    Object.defineProperty(t, 'label', { value: d.label });
    t.getSettings = () => ({ ...gs(), deviceId: id });
    window.__hub.tracks.push({ id, t });
    return s;
  };
  window.__hub.live = (id) => window.__hub.tracks.filter((x) => x.id === id && x.t.readyState === 'live').length;
  window.__hub.unplug = (ids) => {
    window.__hub.devs = window.__hub.devs.filter((d) => !ids.includes(d.deviceId));
    for (const x of window.__hub.tracks) if (ids.includes(x.id) && x.t.readyState === 'live') { x.t.stop(); x.t.dispatchEvent(new Event('ended')); }
    md.dispatchEvent(new Event('devicechange'));
  };
  window.__hub.plug = (devs) => { window.__hub.devs.push(...devs.map((d) => mk(d[0], d[1]))); md.dispatchEvent(new Event('devicechange')); };
}

function preset({ pts, s }) {
  if (localStorage.getItem('dartcam.usbCams')) return; // nur beim ersten Laden
  for (const id of ['a', 'b']) localStorage.setItem(`dartcam.calib.usb.${id}`, JSON.stringify({ points: pts, at: Date.now(), size: { w: 640, h: 480 } }));
  localStorage.setItem('dartcam.calib.local', JSON.stringify({ points: pts }));
  localStorage.setItem('dartcam.usbCams', JSON.stringify({ slots: [
    { id: 'a', name: 'Webcam links', deviceId: '', label: '', labelIdx: 0, want: true },
    { id: 'b', name: 'Capture rechts', deviceId: '', label: '', labelIdx: 0, want: true },
  ] }));
  localStorage.setItem('dartcam.settings', JSON.stringify(s));
}

const wait = (p, fn, arg, ms = 10000) => p.waitForFunction(fn, arg, { timeout: ms }).then(() => true).catch(() => false);
const card = (p, id) => p.locator(`.cc-card[data-id="${id}"]`);
const status = (p, id) => card(p, id).locator('.cc-status').textContent();

(async () => {
  const dir = process.argv[2];
  const args = (v) => ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${dir}/${v}`];
  const bA = await chromium.launch({ args: args('board.y4m') });
  const ctx = await bA.newContext({ viewport: { width: 1180, height: 1400 } });
  await ctx.grantPermissions(['camera'], { origin: 'http://localhost:8080' });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  p.on('dialog', (d) => d.accept());
  await p.addInitScript(hubShim); await p.addInitScript(preset, { pts: PTS, s: SETTINGS });
  await p.goto('http://localhost:8080/#master');
  await p.click('.tab[data-tab="cams"]').catch(() => {});
  await wait(p, () => /^[A-Z0-9]{6}$/.test(document.querySelector('#pair-code').textContent), null, 15000);
  const code = await p.textContent('#pair-code');
  const ids = await p.evaluate(() => {
    const m = window.dartcam.master;
    return { main: m.mainCamId(), a: m.usbCamId(m.usbCams.slots[0]), b: m.usbCamId(m.usbCams.slots[1]) };
  });

  // ---- Zusatzgerät (iPhone) koppeln
  const bB = await chromium.launch({ args: args('boardB.y4m') });
  const ph = await (await bB.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const phErrs = []; ph.on('pageerror', (e) => phErrs.push(e.message));
  await ph.addInitScript(({ s, c }) => { localStorage.setItem('dartcam.settings', JSON.stringify(s)); localStorage.setItem('dartcam.calib.cam-default', JSON.stringify({ points: c, at: Date.now(), size: { w: 640, h: 480 } })); }, { s: SETTINGS, c: PTS_B });
  await ph.goto(`http://localhost:8080/?join=${code}#camera`);
  await wait(ph, () => window.dartcam.camView.cam?.running, null, 20000);
  await wait(p, () => [...window.dartcam.master.cams.values()].some((c) => !c.local && c.stream), null, 20000);
  ids.comp = await p.evaluate(() => [...window.dartcam.master.cams.entries()].find(([, c]) => !c.local)[0]);

  // ---- 1. Liste: alle Kameras gleichzeitig
  await wait(p, (n) => document.querySelectorAll('.cc-card').length >= n, 4, 8000);
  ok('Hauptkamera ist vor dem Start „aus“ (nicht deaktiviert)', /Kamera ist aus/.test(await status(p, ids.main)), await status(p, ids.main));
  await card(p, ids.main).locator('[data-act="conn"]').click();
  await wait(p, () => window.dartcam.master.localCam?.running, null, 8000);
  await p.waitForTimeout(2500);
  const list = await p.evaluate(() => [...document.querySelectorAll('.cc-card')].map((c) => ({ id: c.dataset.id, kind: c.querySelector('.cc-kind').textContent, st: c.querySelector('.cc-status').textContent, video: c.querySelector('video').videoWidth })));
  ok('Vier Kameras gleichzeitig in der Liste (dieses Gerät, 2× USB, Zusatzgerät)', list.length === 4, list.map((x) => x.kind).join(' | '));
  ok('Kamera dieses Geräts ist als Hauptkamera gekennzeichnet', /Hauptkamera/.test(list.find((x) => x.id === ids.main)?.kind || ''));
  ok('Alle vier verbunden mit Livebild in der Karte', list.every((x) => x.st === 'Kamera ist verbunden' && x.video > 0), JSON.stringify(list.map((x) => [x.st, x.video])));
  const facts = await card(p, ids.comp).locator('.cc-facts').textContent();
  ok('Zusatzgerät: Steuerverbindung und gemessene Antwortzeit werden angezeigt', /Steuerverbindungverbunden/.test(facts.replace(/\s+/g, '')) && /Antwortzeit\d+ ms/.test(facts.replace(/\s+(?=ms)/g, ' ').replace(/\s+/g, '').replace('ms', ' ms')), facts.replace(/\s+/g, ' '));
  ok('Kein erfundener Akku- oder Signalwert', !/Akku|Signal/.test(await p.locator('.cc-grid').textContent()));
  ok('Kalibrierung mit Datum und Bildgröße je Kamera', /kalibriert am .* bei 640×480/.test(await card(p, ids.a).locator('.cc-facts').textContent()));

  // ---- 2. USB-Kamera deaktivieren: Aufnahme endet wirklich
  await card(p, ids.a).locator('[data-act="enabled"]').uncheck();
  await p.waitForTimeout(800);
  let s = await p.evaluate((i) => { const m = window.dartcam.master; return { state: m.usbCams.run(m.usbCams.slots[0].id).state, live: window.__hub.live('usb-a'), inCams: m.cams.has(i.a), streams: m.streamList().map((x) => x.id), scoring: m.scoringCamIds() }; }, ids);
  ok('USB-Kamera deaktiviert: Aufnahme gestoppt, Videospur beendet', s.state === 'off' && s.live === 0, JSON.stringify(s));
  ok('… nicht mehr in Auswertung und Live-Bildern', !s.inCams && !s.streams.includes(ids.a) && !s.scoring.includes(ids.a));
  ok('… Karte zeigt „Kamera ist in der App deaktiviert“', (await status(p, ids.a)) === 'Kamera ist in der App deaktiviert');
  ok('… andere Kameras laufen weiter', await p.evaluate((i) => window.dartcam.master.localCam.running && window.__hub.live('usb-b') === 1 && window.dartcam.master.cams.has(i.comp), ids));
  await card(p, ids.a).locator('[data-act="enabled"]').check();
  ok('USB-Kamera wieder aktiviert: läuft mit neuer Spur', await wait(p, () => window.__hub.live('usb-a') === 1 && window.dartcam.master.usbCams.anyRunning(), null, 6000));

  // ---- 3. Zusatzgerät deaktivieren: hält wirklich an und bestätigt
  await card(p, ids.comp).locator('[data-act="enabled"]').uncheck();
  const phStopped = await wait(ph, () => !window.dartcam.camView.cam.running && !document.querySelector('#cam-paused').hidden, null, 6000);
  ok('Zusatzgerät deaktiviert: Kamera am iPhone angehalten, Hinweis dort sichtbar', phStopped);
  await wait(p, (i) => /angehalten/.test(document.querySelector(`.cc-card[data-id="${i}"] .cc-status`).textContent), ids.comp, 6000);
  ok('… iPad zeigt bestätigten Zustand', /in der App deaktiviert – Aufnahme am Zusatzgerät angehalten/.test(await status(p, ids.comp)), await status(p, ids.comp));
  // (Die anderen Kameras sehen im Testvideo echte Darts – deshalb wird die Auswertung selbst beobachtet.)
  s = await p.evaluate((i) => {
    const m = window.dartcam.master; const f = m.fusion; const seen = [];
    const add = f.add.bind(f); f.add = (ev) => { seen.push(ev.camId); return add(ev); };
    m.onCameraEvent({ type: 'dart', camId: i.comp, tip: { x: 0, y: -103 }, confidence: 0.9, errMm: 1 });
    f.add = add;
    return { seen, log: m.apiLog.slice(0, 5).join(' | ') };
  }, ids);
  ok('… Treffer eines deaktivierten Geräts werden verworfen', !s.seen.includes(ids.comp) && /Treffer nicht verwendet \(in der App deaktiviert\)/.test(s.log), JSON.stringify(s));
  await card(p, ids.comp).locator('[data-act="enabled"]').check();
  ok('Zusatzgerät aktiviert: Kamera am iPhone läuft wieder', await wait(ph, () => window.dartcam.camView.cam.running && document.querySelector('#cam-paused').hidden, null, 8000));
  ok('… iPad bekommt die Bestätigung', await wait(p, (i) => window.dartcam.master.cams.get(i.comp)?.active === true, ids, 6000));

  // ---- 4. Gesamt-Aktionen mit Ausnahme
  await card(p, ids.b).locator('[data-act="settings"]').click();
  await p.check('#cc-exclude');
  await p.click('#cc-dialog button[value="close"]');
  await p.click('[data-global="disableExtras"]');
  await p.waitForTimeout(1500);
  s = await p.evaluate((i) => { const m = window.dartcam.master; const r = m.registry; return { main: r.prefs(i.main).enabled && m.localCam.running, a: r.prefs(i.a).enabled, b: r.prefs(i.b).enabled && window.__hub.live('usb-b') === 1, comp: r.prefs(i.comp).enabled }; }, ids);
  ok('„Alle Zusatzkameras deaktivieren“: Hauptkamera bleibt an, ausgenommene Kamera bleibt an', s.main && s.b && !s.a && !s.comp, JSON.stringify(s));
  await p.click('[data-global="enableAll"]');
  await wait(p, () => window.__hub.live('usb-a') === 1, null, 6000);
  await wait(ph, () => window.dartcam.camView.cam.running, null, 8000);
  s = await p.evaluate((i) => { const r = window.dartcam.master.registry; return [i.main, i.a, i.b, i.comp].every((x) => r.prefs(x).enabled); }, ids);
  ok('„Alle Kameras aktivieren“: alle aktiviert und laufen', s && await ph.evaluate(() => window.dartcam.camView.cam.running));
  await p.click('[data-global="disconnectAll"]');
  await p.waitForTimeout(1500);
  await wait(ph, () => !window.dartcam.camView.cam.running, null, 6000);
  s = await p.evaluate((i) => { const m = window.dartcam.master; const r = m.registry; return { main: m.localCam.running, mainEnabled: r.prefs(i.main).enabled, a: window.__hub.live('usb-a'), b: window.__hub.live('usb-b'), compEnabled: r.prefs(i.comp).enabled }; }, ids);
  ok('„Alle Verbindungen trennen“ (mit Rückfrage): gestoppt, bleiben aber aktiviert; ausgenommene läuft weiter', !s.main && s.mainEnabled && s.a === 0 && s.b === 1 && s.compEnabled && !(await ph.evaluate(() => window.dartcam.camView.cam.running)), JSON.stringify(s));
  ok('… Hauptkamera-Karte: „Kamera ist aus“ (nicht „deaktiviert“)', (await status(p, ids.main)) === 'Kamera ist aus');
  await p.click('[data-global="connectAll"]');
  const back = await wait(p, () => window.dartcam.master.localCam.running && window.__hub.live('usb-a') === 1, null, 8000) && await wait(ph, () => window.dartcam.camView.cam.running, null, 8000);
  ok('„Alle Kameras verbinden“: alle laufen wieder', back);
  await p.waitForTimeout(2500);

  // ---- 5. Rollen
  await card(p, ids.a).locator('[data-act="settings"]').click();
  await p.check('#cc-dialog input[name="cc-role"][value="view"]');
  await p.uncheck('#cc-live');
  await p.click('#cc-dialog button[value="close"]');
  s = await p.evaluate((i) => { const m = window.dartcam.master; return { scoring: m.scoringCamIds(), streams: m.streamList().map((x) => x.id) }; }, ids);
  ok('Übersichtskamera zählt nicht in der Auswertung', !s.scoring.includes(ids.a) && s.scoring.includes(ids.b));
  ok('„Als Live-Kamera verwenden“ aus: kein Live-Bild für Zuschauer', !s.streams.includes(ids.a) && s.streams.includes(ids.b), s.streams.join(','));
  ok('Karte zeigt „Wertung: nein – Übersichtskamera“', /nein – Übersichtskamera/.test(await card(p, ids.a).locator('.cc-facts').textContent()));
  await p.evaluate((i) => window.dartcam.master.registry.set(i.main, { role: 'check' }), ids);
  // Ergebnis der Auswertung direkt abgreifen (das Testvideo liefert parallel echte Darts)
  const dart = (camId) => p.evaluate((id) => {
    const m = window.dartcam.master; const orig = m.addDart; let got = null;
    m.pullUntil = 0;
    m.addDart = (segm, meta) => { got = { segm, meta }; };
    try { m.onFusedDart({ point: { x: 0, y: -103 }, uncertain: false, reasons: [], confidence: 0.95, errMm: 1, margin: 5, method: 'single', cams: 1, candidates: ['T20'] }, [{ camId: id, tip: { x: 0, y: -103 } }]); } finally { m.addDart = orig; }
    return { unknown: !!got?.meta?.unknown, name: got?.segm?.name || null, reasons: got?.meta?.reasons || [] };
  }, camId);
  let d = await dart(ids.main);
  ok('Nur von der Kontrollkamera gesehen → nicht automatisch gewertet, zur Auswahl', d.unknown && d.reasons.includes('nur Kontrollkamera'), JSON.stringify(d));
  await p.evaluate((i) => window.dartcam.master.registry.set(i.main, { role: 'score' }), ids);
  d = await dart(ids.main);
  ok('Als Wertungskamera → normal gewertet (T20)', !d.unknown && d.name === 'T20', JSON.stringify(d));
  await p.evaluate((i) => window.dartcam.master.registry.set(i.a, { role: 'score', live: true }), ids);

  // ---- 6. Vorschau pausieren, große Ansicht
  await card(p, ids.main).locator('[data-act="preview"]').click();
  s = await p.evaluate((i) => { const c = document.querySelector(`.cc-card[data-id="${i.main}"]`); return { src: !!c.querySelector('video').srcObject, label: c.querySelector('.cc-thumb-label').textContent, running: window.dartcam.master.localCam.running }; }, ids);
  ok('Vorschau pausiert: Bild aus, klar beschriftet, Kamera läuft weiter', !s.src && s.label === 'Vorschau pausiert – Kamera läuft weiter' && s.running, JSON.stringify(s));
  await card(p, ids.main).locator('[data-act="preview"]').click();
  ok('Vorschau fortgesetzt', await p.evaluate((i) => !!document.querySelector(`.cc-card[data-id="${i.main}"] video`).srcObject, ids));
  await card(p, ids.comp).locator('[data-act="big"]').click();
  ok('Große Ansicht des Zusatzgeräts zeigt das Livebild', await wait(p, () => document.querySelector('#cc-big').open && document.querySelector('#cc-big video').videoWidth > 0, null, 5000));
  await p.screenshot({ path: `${dir}/kameraverwaltung-gross.png` });
  await p.click('#cc-big button[value="close"]');

  // ---- 7. Einstellungen: Name, Auflösung
  await card(p, ids.a).locator('[data-act="settings"]').click();
  await p.fill('#cc-name', 'Webcam Decke');
  await p.click('#cc-dialog [data-dlg="name"]');
  await p.selectOption('#cc-res', 'hd');
  await p.waitForTimeout(1500);
  await p.click('#cc-dialog button[value="close"]');
  s = await p.evaluate(() => { const m = window.dartcam.master; const sl = m.usbCams.slots[0]; return { slot: sl.name, card: document.querySelector(`.cc-card[data-id="${m.usbCamId(sl)}"] .cc-name`).textContent, res: m.registry.prefs(m.usbCamId(sl)).res, node: m.usbCams.run(sl.id).node.resolution, state: m.usbCams.run(sl.id).state }; });
  ok('Umbenennen wirkt in der Karte und in der USB-Verwaltung', s.slot === 'Webcam Decke' && s.card === 'Webcam Decke', JSON.stringify(s));
  ok('Auflösung je Kamera gespeichert, Kamera neu gestartet', s.res === 'hd' && s.node === 'hd' && s.state === 'running', JSON.stringify(s));

  // ---- 8. Stehendes Bild, Ausfall einer Wertungskamera
  await p.evaluate(() => { const m = window.dartcam.master; m.usbCams.run(m.usbCams.slots[1].id).node.video.pause(); });
  ok('Bild bleibt stehen → „Videoverbindung unterbrochen“', await wait(p, (i) => document.querySelector(`.cc-card[data-id="${i.b}"] .cc-status`).textContent === 'Videoverbindung unterbrochen', ids, 12000));
  ok('… Warnung: Wertungskamera ohne Bild', await wait(p, () => /Wertungskamera ohne Bild: Capture rechts/.test(document.querySelector('#message').textContent), null, 5000));
  await p.evaluate(() => { const m = window.dartcam.master; m.usbCams.run(m.usbCams.slots[1].id).node.video.play(); });
  ok('Bild kommt wieder → Warnung verschwindet', await wait(p, () => !/Wertungskamera ohne Bild/.test(document.querySelector('#message').textContent), null, 8000));
  await p.evaluate(() => window.__hub.unplug(['usb-b']));
  ok('Kabel gezogen → Warnung, kein stilles Umschalten', await wait(p, () => /Wertungskamera ohne Bild: Capture rechts/.test(document.querySelector('#message').textContent), null, 6000));
  ok('… Karte nennt den Grund', /Kamera getrennt|Keine freie Kamera|nicht angeschlossen/.test(await status(p, ids.b)), await status(p, ids.b));
  await p.evaluate(() => window.__hub.plug([['usb-b', 'USB Capture HDMI']]));
  ok('Wieder eingesteckt → läuft von selbst wieder, Warnung weg', await wait(p, () => window.__hub.live('usb-b') === 1 && !/Wertungskamera ohne Bild/.test(document.querySelector('#message').textContent), null, 10000));

  // ---- 9. Schnelles Mehrfachtippen
  const sw = card(p, ids.a).locator('[data-act="enabled"]');
  for (let k = 0; k < 6; k++) await sw.click({ force: true }).catch(() => {});
  await p.waitForTimeout(3000);
  s = await p.evaluate((i) => { const m = window.dartcam.master; return { en: m.registry.prefs(i.a).enabled, box: document.querySelector(`.cc-card[data-id="${i.a}"] [data-act="enabled"]`).checked, live: window.__hub.live('usb-a'), state: m.usbCams.run(m.usbCams.slots[0].id).state }; }, ids);
  ok('Schnelles Mehrfachtippen: Zustand stimmt überein, höchstens eine Spur', s.en === s.box && s.live === (s.en ? 1 : 0) && (s.en ? s.state === 'running' : s.state === 'off'), JSON.stringify(s));
  if (!s.en) { await sw.check(); await wait(p, () => window.__hub.live('usb-a') === 1, null, 6000); }

  // ---- 10. Kamera hinzufügen
  await p.click('#cc-add summary');
  await p.fill('#cc-addr', 'rtsp://192.168.1.20/live');
  await p.click('[data-add="addr"]');
  ok('Netzwerkadresse: ehrlich abgelehnt, nichts hinzugefügt', /Nicht hinzugefügt: RTSP/.test(await p.textContent('#cc-addr-result')) && (await p.locator('.cc-card').count()) === 4);
  await p.evaluate(() => window.__hub.plug([['usb-c', 'Elgato Cam Link']]));
  await p.click('[data-add="usb"]');
  ok('„USB-Kamera hinzufügen“: neue Karte, Kamera läuft', await wait(p, () => document.querySelectorAll('.cc-card').length === 5 && window.__hub.live('usb-c') === 1, null, 8000));
  await p.screenshot({ path: `${dir}/kameraverwaltung.png`, fullPage: true });

  // ---- 11. Neu laden: Einstellungen bleiben, Zusatzgerät bekannt
  await p.reload();
  await p.click('.tab[data-tab="cams"]').catch(() => {});
  await wait(p, () => document.querySelectorAll('.cc-card').length >= 5, null, 10000);
  s = await p.evaluate((i) => { const r = window.dartcam.master.registry; return { exclude: r.prefs(i.b).exclude, res: r.prefs(i.a).res, known: r.known().map((k) => k.id), cards: [...document.querySelectorAll('.cc-card')].map((c) => c.dataset.id) }; }, ids);
  ok('Nach Neuladen: Einstellungen gespeichert, Zusatzgerät steht in der Liste', s.exclude && s.res === 'hd' && s.known.includes(ids.comp) && s.cards.includes(ids.comp), JSON.stringify(s));
  ok('Hauptkamera startet nach Neuladen wieder (Erlaubnis erteilt)', await wait(p, () => window.dartcam.master.localCam?.running, null, 8000));

  // ---- 12. Zusatzgerät beendet: nicht erreichbar, dann vergessen
  await bB.close();
  ok('Zusatzgerät weg → „Kamera nicht erreichbar“ mit Hinweis', await wait(p, (i) => /nicht erreichbar/.test(document.querySelector(`.cc-card[data-id="${i.comp}"] .cc-status`)?.textContent || ''), ids, 20000));
  await card(p, ids.comp).locator('[data-act="settings"]').click();
  await p.click('#cc-dialog [data-dlg="forget"]');
  ok('„Aus der Liste entfernen“', await wait(p, (i) => !document.querySelector(`.cc-card[data-id="${i.comp}"]`), ids, 4000));

  // ---- 13. Befehle nur an die gemeinte Kamera (feste Kennung), ungültige/entfernte Kennungen, schnelles A/B
  const camState = (i) => p.evaluate((id) => {
    const m = window.dartcam.master; const sl = m.usbSlotOf(id);
    return { en: m.registry.prefs(id).enabled, run: sl ? m.usbCams.run(sl.id).state : null, box: document.querySelector(`.cc-card[data-id="${id}"] [data-act="enabled"]`)?.checked };
  }, i);
  const idle = () => wait(p, () => !window.dartcam.master.camCenter.busy.size, null, 20000);
  let rej = await p.evaluate(async (i) => { try { await window.dartcam.master.camAct(i, 'enable'); return 'angenommen'; } catch (e) { return e.message; } }, ids.comp);
  ok('Befehl an entfernte Kamera wird abgewiesen (nicht an eine andere geleitet)', /gibt es nicht mehr/.test(rej) && !(await p.evaluate((i) => window.dartcam.master.registry.known().some((k) => k.id === i), ids.comp)), rej);
  rej = await p.evaluate(async () => { try { await window.dartcam.master.camAct('gibt-es-nicht', 'disable'); return 'angenommen'; } catch (e) { return e.message; } });
  ok('Befehl an unbekannte Kennung wird abgewiesen, legt keinen Eintrag an', /gibt es nicht mehr/.test(rej) && !(await p.evaluate(() => 'gibt-es-nicht' in window.dartcam.master.registry.data.prefs)), rej);
  // A aus, B bleibt an – dann umgekehrt
  await idle();
  // Lage der Bedienelemente in der Karte (Finger am iPad: ein zweiter Tipp muss denselben Knopf treffen)
  const spots = (i) => p.evaluate((id) => {
    const c = document.querySelector(`.cc-card[data-id="${id}"]`); const top = c.getBoundingClientRect().top;
    return ['.cc-switch', '[data-act="conn"]', '[data-act="settings"]', '[data-act="big"]', '[data-act="preview"]']
      .map((q) => { const r = c.querySelector(q).getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top - top), Math.round(r.width)]; });
  }, i);
  const spotsOn = await spots(ids.a);
  await card(p, ids.a).locator('[data-act="enabled"]').uncheck(); await idle();
  let A = await camState(ids.a), Bs = await camState(ids.b);
  ok('Kamera A aus → B läuft weiter', !A.en && A.run !== 'running' && Bs.en && Bs.run === 'running', JSON.stringify({ A, B: Bs }));
  const spotsOff = await spots(ids.a);
  ok('Schalter und Knöpfe bleiben beim Umschalten an ihrem Platz in der Karte', JSON.stringify(spotsOn) === JSON.stringify(spotsOff), `${JSON.stringify(spotsOn)} → ${JSON.stringify(spotsOff)}`);
  await card(p, ids.a).locator('[data-act="enabled"]').check(); await idle();
  await card(p, ids.b).locator('[data-act="enabled"]').uncheck(); await idle();
  A = await camState(ids.a); Bs = await camState(ids.b);
  ok('Kamera A an, B aus → nur B gestoppt', A.en && A.run === 'running' && !Bs.en && Bs.run !== 'running', JSON.stringify({ A, B: Bs }));
  // schnelles abwechselndes Tippen A/B/A/B … (ohne zu warten)
  for (let k = 0; k < 8; k++) await card(p, k % 2 ? ids.b : ids.a).locator('[data-act="enabled"]').click({ force: true, delay: 0 }).catch(() => {});
  await idle(); await p.waitForTimeout(500);
  A = await camState(ids.a); Bs = await camState(ids.b);
  const consistent = (x) => x.en === x.box && (x.en ? x.run === 'running' : x.run !== 'running');
  ok('Schnelles A/B-Tippen: jede Kamera in sich stimmig (Schalter = Einstellung = Kamera)', consistent(A) && consistent(Bs), JSON.stringify({ A, B: Bs }));
  const dlgOpen = await p.evaluate(() => [...document.querySelectorAll('dialog')].filter((d) => d.open).map((d) => d.id));
  ok('Schnelles Tippen öffnet keinen anderen Dialog (Tipp trifft nur den Schalter)', !dlgOpen.length, dlgOpen.join(', '));
  if (dlgOpen.length) await p.keyboard.press('Escape');
  // Reihenfolge der Karten ändern → Befehle treffen trotzdem die richtige Kamera
  await p.evaluate(() => { const g = document.querySelector('.cc-grid'); [...g.children].reverse().forEach((c) => g.appendChild(c)); });
  const wantA = !(await camState(ids.a)).en;
  await card(p, ids.a).locator('[data-act="enabled"]').click({ timeout: 5000 }).catch((e) => errs.push(`Schalter A nicht antippbar: ${e.message.split('\n')[0]}`)); await idle();
  const A2 = await camState(ids.a), B2 = await camState(ids.b);
  ok('Nach Umsortieren trifft der Schalter von A nur A', A2.en === wantA && B2.en === Bs.en, JSON.stringify({ A2, B2 }));

  ok('Keine Seitenfehler (iPad)', errs.length === 0, errs.join(' | '));
  ok('Keine Seitenfehler (Zusatzgerät)', phErrs.length === 0, phErrs.join(' | '));
  await bA.close();
  console.log(results.join('\n'));
  const bad = results.filter((r) => r.startsWith('FEHLER')).length;
  console.log(`${results.length - bad} / ${results.length} bestanden`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.log(results.join('\n')); console.error(e); process.exit(1); });
