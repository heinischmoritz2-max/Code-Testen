// Netz-Ausfälle mit echtem PeerJS: Der Vermittlungsserver fehlt beim Start, fällt mitten im Betrieb aus und kommt wieder.
// Startet seinen eigenen Vermittlungsserver (npm-Paket „peer“, Pfad notfalls über PEER=/pfad/zu/node_modules/peer).
//   node test/e2e/netz-ausfall.cjs          BASE=http://… für einen anderen App-Server
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const BASE = process.env.BASE || 'http://localhost:8080';
const PEER = process.env.PEER || 'peer';
const PORT = Number(process.env.PORT) || 9077;
let fails = 0;
const check = (n, ok, i = '') => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${n}${i ? ' – ' + i : ''}`); if (!ok) fails++; };
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
let server = null;
const serverUp = async () => {
  server = spawn('node', ['-e', `require(${JSON.stringify(PEER)}).PeerServer({ port: ${PORT}, path: '/', host: '127.0.0.1' }, () => console.log('bereit'))`]);
  await new Promise((res, rej) => { server.stdout.once('data', res); server.once('exit', () => rej(new Error('Vermittlungsserver startet nicht – Paket „peer“ installiert? (PEER=…)'))); });
};
const serverDown = async () => { const s = server; server = null; const gone = new Promise((r) => { s.once('exit', r); }); s.removeAllListeners('exit'); s.once('exit', () => {}); s.kill('SIGKILL'); await Promise.race([gone, sleep(300)]); };

const init = `if (!sessionStorage.getItem('i')) { sessionStorage.setItem('i', '1');
  if (!localStorage.getItem('dartcam.settings')) localStorage.setItem('dartcam.settings', JSON.stringify({ speech: false, commitDelay: 0, peerHost: '127.0.0.1', peerPort: '${PORT}', peerPath: '/' })); }
  { // window.halb: Die Geräte erfahren die Adressen des anderen nicht mehr – neue Bildanrufe bleiben halb aufgebaut stecken
    const add = RTCPeerConnection.prototype.addIceCandidate;
    RTCPeerConnection.prototype.addIceCandidate = function (...a) { return window.halb ? Promise.resolve() : add.apply(this, a); };
  }`;
const wait = (p, fn, arg, ms = 15000) => p.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
const codeShown = (p, ms) => wait(p, () => /^[A-Z0-9]{6}$/.test(document.querySelector('#pair-code')?.textContent || ''), null, ms);

(async () => {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const device = async () => { const c = await b.newContext({ permissions: ['camera'] }); await c.addInitScript(init); return c; };
  const open = async (ctx, url) => { const p = await ctx.newPage(); p.on('pageerror', (e) => { check('kein Skriptfehler', false, e.message); }); await p.goto(BASE + url); return p; };
  const remoteCams = (p) => p.evaluate(() => [...window.dartcam.master.cams.values()].filter((c) => !c.local).length);
  try {
    // ---- 1. Start ohne Netz
    const ipad = await device();
    const p = await open(ipad, '/#master');
    await wait(p, () => document.querySelector('#pair-code')?.textContent === 'offline');
    check('Start ohne Netz: Anzeige „offline“', (await p.textContent('#pair-code')) === 'offline');
    await serverUp();
    const came = await codeShown(p, 14000);
    check('Netz kommt später: Kopplungscode erscheint von selbst', came);
    if (!came) { await p.reload(); await codeShown(p); }
    const code = await p.textContent('#pair-code');

    // ---- 2. Zweites Fenster auf demselben Gerät
    const p2 = await open(ipad, '/#master');
    await codeShown(p2);
    const code2 = await p2.textContent('#pair-code');
    const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('dartcam.pairCode')));
    check('Zweites Fenster bekommt einen eigenen Code, der gespeicherte bleibt', code2 !== code && saved === code, `${code} / ${code2} / gespeichert ${saved}`);
    await p2.close();
    await p.reload();
    await codeShown(p);
    check('Nach dem Neuladen derselbe Code', (await p.textContent('#pair-code')) === code);

    // ---- 3. iPhone gekoppelt, dann fällt der Vermittlungsserver aus
    const iphone = await device();
    const cam = await open(iphone, `/?join=${code}#camera`);
    check('iPhone verbindet sich', await wait(p, () => [...window.dartcam.master.cams.values()].some((c) => !c.local && c.stream)));
    await p.evaluate(() => { window.verloren = 0; window.dartcam.master.hub.on('cameraLeft', () => { window.verloren++; }); });
    const bilder = (ms) => wait(p, () => [...window.dartcam.master.cams.values()].some((c) => !c.local && c.stream?.getVideoTracks()[0]?.muted === false), null, ms);
    const keinBild = (ms) => wait(p, () => [...window.dartcam.master.cams.values()].every((c) => c.local || !c.stream), null, ms);
    const halb = async (on) => { for (const x of [p, cam]) await x.evaluate((v) => { window.halb = v; }, on); };
    check('… und schickt wirklich Bilder', await bilder(10000));
    // Bildanruf bleibt halb aufgebaut stecken (der Vermittlungsserver fällt mitten im Aufbau aus)
    await halb(true);
    await cam.click('#btn-cam-start');
    check('Kamera aus: Bild am iPad weg', await keinBild(2000));
    await cam.click('#btn-cam-start');
    await wait(p, () => [...window.dartcam.master.cams.values()].some((c) => !c.local && c.stream), null, 8000);
    check('Halber Anruf: iPad bekommt noch keine Bilder', !(await bilder(1500)));
    await cam.click('#btn-cam-start');
    check('Kamera aus bei halbem Anruf: kein schwarzes Bild bleibt stehen', await keinBild(2000));
    await cam.click('#btn-cam-start');
    await sleep(1000);
    await halb(false);
    check('Halber Anruf wird von selbst neu aufgebaut: Bilder kommen an', await bilder(25000));

    await serverDown();
    await sleep(1500);
    check('Ausfall: iPhone zeigt weiter „Verbunden“', /Verbunden/.test(await cam.textContent('#cam-conn')), await cam.textContent('#cam-conn'));
    // Kamera während des Ausfalls neu starten → das neue Live-Bild muss nach dem Ausfall kommen
    await cam.click('#btn-cam-start');
    check('Kamera aus: iPad zeigt kein stehendes Bild', await keinBild(2000));
    await cam.click('#btn-cam-start');
    await sleep(3000);
    await serverUp();
    check('Nach dem Ausfall kommt das neue Live-Bild von selbst', await bilder(25000));
    check('Die Kamera war dabei nie abgemeldet', (await p.evaluate(() => window.verloren)) === 0);
    const cam2 = await open(await device(), `/?join=${code}#camera`);
    check('Zweites iPhone findet das iPad nach dem Ausfall', await wait(p, () => [...window.dartcam.master.cams.values()].filter((c) => !c.local).length === 2, null, 20000), `${await remoteCams(p)} Zusatzkameras`);
    await cam2.close();

    // ---- 4. Zuschauer: Grund der Ablehnung bleibt stehen
    await p.evaluate(() => window.dartcam.master.startWatch());
    await wait(p, () => document.querySelector('#watch-url').value);
    const url = (await p.evaluate(() => document.querySelector('#watch-url').value)).replace(/^https?:\/\/[^/]+/, '');
    const viewers = [];
    for (let i = 0; i < 4; i++) {
      const v = await open(await device(), url);
      viewers.push(v);
      await wait(v, () => /Verbunden|Zu viele|beendet/.test(document.querySelector('#watch-conn').textContent));
    }
    await sleep(1500);
    const texts = await Promise.all(viewers.map((v) => v.textContent('#watch-conn')));
    check('Drei Zuschauer verbunden, der vierte sieht „Zu viele Zuschauer“', texts.filter((t) => t === 'Verbunden').length === 3 && /Zu viele/.test(texts[3]), texts.join(' | '));

    // ---- 5. Online-Spiel: Beenden durch den Gegner, danach kein Platz mehr in der Lobby belegt
    const other = await open(await device(), '/#master');
    for (const x of [p, other]) await x.evaluate(() => window.dartcam.master.startOnline('quick'));
    const joined = await wait(p, () => window.dartcam.master.mode === 'online', null, 20000) && await wait(other, () => window.dartcam.master.mode === 'online', null, 20000);
    check('Schnellspiel verbindet zwei Geräte', joined);
    await other.evaluate(() => window.dartcam.master.leaveOnline());
    check('Gegner geht: zurück im lokalen Spiel', await wait(p, () => window.dartcam.master.mode === 'local'), await p.textContent('#online-status'));
    await sleep(1000);
    await other.evaluate(() => window.dartcam.master.startOnline('quick'));
    await sleep(3000);
    check('Neuer Gegner platzt nicht ungefragt ins lokale Spiel', (await p.evaluate(() => window.dartcam.master.mode)) === 'local');
  } catch (e) { check('Ablauf ohne Abbruch', false, e.message.split('\n')[0]); } finally { server?.kill('SIGKILL'); await b.close(); }
  console.log(fails ? `${fails} Fehler` : 'alles OK');
  process.exit(fails ? 1 : 0);
})();
