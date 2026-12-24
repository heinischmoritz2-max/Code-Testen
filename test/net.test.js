// Netz-Logik ohne echte Verbindung: Abmelden stummer Kameras, Verbindungsabbrüche, Wiederverbinden, Abbrechen
import test from 'node:test';
import assert from 'node:assert/strict';
import { DeviceHub, CameraLink, OnlineMatch, WatchHub, WatchClient, CAMERA_TIMEOUT_MS, MAX_VIEWERS } from '../js/net.js';
import { makeNet, pass } from './peer-fakes.js';

test('Zusatzkamera ohne Lebenszeichen wird nach dem Zeitlimit abgemeldet, aktive bleiben', () => {
  const hub = new DeviceHub({});
  const left = [];
  hub.on('cameraLeft', (id) => left.push(id));
  const mkConn = (seen) => ({ lastSeen: seen, open: true, closed: false, close() { this.closed = true; } });
  const now = 1_000_000;
  const stumm = mkConn(now - CAMERA_TIMEOUT_MS - 1);
  const aktiv = mkConn(now - 2000);
  hub.conns.set('iphone', stumm);
  hub.conns.set('ipad2', aktiv);
  hub.dropSilent(now);
  assert.deepEqual(left, ['iphone']);
  assert.ok(stumm.closed);
  assert.ok(hub.conns.has('ipad2') && !hub.conns.has('iphone'));
});

test('Eigener TURN-Server: nur gültige Angaben werden übernommen', async () => {
  const { parseIceServers, peerOptions } = await import('../js/net.js');
  const ok = '[{"urls":"turn:turn.example.com:3478","username":"u","credential":"p"},{"urls":["stun:stun.example.com"]}]';
  assert.equal(parseIceServers(ok).length, 2);
  assert.equal(parseIceServers('kein json'), null);
  assert.equal(parseIceServers('[{"urls":"http://x"}]'), null);
  assert.equal(parseIceServers('[]'), null);
  assert.deepEqual(peerOptions({ iceServers: ok }).config.iceServers[0].urls, 'turn:turn.example.com:3478');
  assert.equal(peerOptions({}).config, undefined, 'ohne Angabe: Standard von PeerJS');
});

// ------------------------------------------------ Verbindungsabläufe mit nachgebautem PeerJS (test/peer-fakes.js)
const PRE = 'dartcam-v1-';

/** Nachgestellte Zeit und nachgebautes Netz für einen Test. */
function setup(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_000_000 });
  const net = makeNet();
  globalThis.Peer = net.Peer;
  const run = (ms) => pass(t.mock.timers, ms);
  /** Versprechen abwarten, während die Zeit läuft. */
  const until = async (p, ms = 60000) => {
    let done = false, val, err;
    p.then((v) => { done = true; val = v; }, (e) => { done = true; err = e; });
    for (let i = 0; i < ms / 100 && !done; i++) await run(100);
    assert.ok(done, 'Vorgang wird nicht fertig');
    if (err) throw err;
    return val;
  };
  return { net, run, until };
}
/** Lebenszeichen der Zusatzkamera, wie die App sie alle 3 s sendet (sonst meldet das Hauptgerät sie zu Recht ab). */
const beat = (t, link) => { const id = setInterval(() => link.send({ t: 'status' }), 3000); t.after(() => clearInterval(id)); };
const log = (em, ...evs) => { const out = []; for (const e of evs) em.on(e, (...a) => out.push([e, ...a])); return out; };
const stream = (id) => ({ bild: id });

test('Kopplungscode bleibt nach Netzausfall und Neuladen gleich, obwohl der Server den alten Eintrag noch führt', async (t) => {
  const { net, until } = setup(t);
  const a = new DeviceHub({});
  await until(a.open('ABC234', 'geheim'));
  assert.equal(net.byId(`${PRE}dev-ABC234`), a.peer); // bleibt beim Server stehen (Ausfall nicht bemerkt)
  const b = new DeviceHub({});
  assert.equal(await until(b.open('ABC234', 'geheim')), 'ABC234', 'gekoppelte Kameras finden das Gerät weiter');
  const fremd = new DeviceHub({});
  assert.notEqual(await until(fremd.open('ABC234', 'anderer')), 'ABC234', 'fremdes Gerät bekommt einen eigenen Code');
  clearInterval(a.watchdog); clearInterval(b.watchdog); clearInterval(fremd.watchdog);
});

test('Zusatzkamera: Versuch ohne Ergebnis wird abgebrochen und wiederholt, bis die Verbindung steht', async (t) => {
  const { net, run, until } = setup(t);
  const hub = new DeviceHub({});
  await until(hub.open('ABC234', 'x'));
  const cams = log(hub, 'camera', 'cameraLeft');
  net.direct = false; // Geräte erreichen sich nicht: PeerJS meldet dazu gar nichts
  const link = new CameraLink({}, { camId: 'iphone', name: 'iPhone' });
  const st = log(link, 'status');
  beat(t, link);
  await until(link.connect('abc234'));
  await run(13000);
  assert.match(st.at(-1)[1], /antwortet nicht/, 'nicht für immer „Verbinde …“');
  net.direct = true;
  await run(5000);
  assert.deepEqual(st.at(-1).slice(1), ['Verbunden mit Hauptgerät', true]);
  assert.deepEqual(cams.map((c) => c.slice(0, 2)), [['camera', 'iphone']]);
  await run(30000);
  assert.equal(st.filter((s) => /Verbunden/.test(s[1])).length, 1, 'der alte Zeitgeber trennt die neue Verbindung nicht');
  // Verbindung reißt ab → von selbst neu
  link.conn.fail();
  await run(5000);
  assert.equal(link.conn?.open, true);
  link.close(); clearInterval(hub.watchdog);
});

for (const stale of [false, true]) test(`Zusatzkamera: Ausfall des Vermittlungsservers${stale ? ' (von ihm unbemerkt)' : ''} stört die bestehende Verbindung nicht, fehlende Live-Bilder kommen danach`, async (t) => {
  const { net, run, until } = setup(t);
  const hub = new DeviceHub({});
  await until(hub.open('ABC234', 'x'));
  const pics = log(hub, 'stream');
  const link = new CameraLink({}, { camId: 'iphone', name: 'iPhone' });
  const st = log(link, 'status');
  beat(t, link);
  await until(link.connect('ABC234'));
  await run(500);
  const conn = link.conn;
  net.up = false;
  link.peer.loseServer({ stale }); hub.peer.loseServer({ stale });
  link.setPreviewStream(stream('kamera')); // Kamera gestartet, während der Server weg ist
  await run(1000);
  assert.deepEqual(st.at(-1).slice(1), ['Verbunden mit Hauptgerät', true], 'Anzeige bleibt richtig');
  net.up = true;
  await run(6000);
  assert.equal(link.conn, conn, 'keine unnötige neue Verbindung');
  assert.deepEqual(pics.at(-1), ['stream', 'iphone', stream('kamera')]);
  assert.equal(net.byId(`${PRE}dev-ABC234`), hub.peer, 'Hauptgerät ist wieder auffindbar');
  link.setPreviewStream(null); // Kamera aus: kein stehendes Bild
  await run(200);
  assert.deepEqual(pics.at(-1), ['stream', 'iphone', null]);
  link.close(); clearInterval(hub.watchdog);
});

test('Spätes Ende eines alten Live-Bild-Anrufs nimmt das neue Bild nicht weg', async (t) => {
  const { net, run, until } = setup(t);
  net.lateClose = (fn) => setTimeout(fn, 4000); // alte Verbindung wird erst spät als beendet gemeldet
  const hub = new DeviceHub({});
  await until(hub.open('ABC234', 'x'));
  const pics = log(hub, 'stream');
  const link = new CameraLink({}, { camId: 'iphone', name: 'iPhone' });
  link.setPreviewStream(stream(1));
  await until(link.connect('ABC234'));
  await run(500);
  link.setPreviewStream(stream(2)); // Kamera neu gestartet
  await run(10000);
  assert.deepEqual(pics.map((p) => p[2]), [stream(1), stream(2)]);
  link.close(); clearInterval(hub.watchdog);
});

test('Live-Bild: Hauptgerät beim Anruf gerade nicht erreichbar → das Bild wird von selbst nachgeholt', async (t) => {
  const { net, run, until } = setup(t);
  const hub = new DeviceHub({});
  await until(hub.open('ABC234', 'x'));
  const pics = log(hub, 'stream');
  const link = new CameraLink({}, { camId: 'iphone', name: 'iPhone' });
  beat(t, link);
  await until(link.connect('ABC234'));
  await run(500);
  net.peers.delete(hub.peer.id); // nur das Hauptgerät ist beim Vermittlungsserver kurz unbekannt
  link.setPreviewStream(stream(1));
  await run(5000);
  assert.equal(pics.length, 0);
  net.peers.set(hub.peer.id, hub.peer);
  await run(15000);
  assert.deepEqual(pics, [['stream', 'iphone', stream(1)]]);
  // Bild reißt ab, die Datenverbindung bleibt
  link.preview.calls.get('iphone').call.close();
  await run(5000);
  assert.deepEqual(pics.slice(1).map((p) => p[2]), [null, stream(1)]);
  link.close(); clearInterval(hub.watchdog);
});

/** Hauptgerät mit gekoppelter Zusatzkamera, Kamera noch aus. */
async function paired(t) {
  const { net, run, until } = setup(t);
  const hub = new DeviceHub({});
  await until(hub.open('ABC234', 'x'));
  const pics = log(hub, 'stream');
  const link = new CameraLink({}, { camId: 'iphone', name: 'iPhone' });
  beat(t, link);
  await until(link.connect('ABC234'));
  await run(500);
  t.after(() => { link.close(); clearInterval(hub.watchdog); });
  return { net, run, hub, pics, link };
}
const openCalls = (peer) => peer.conns.filter((c) => c.stream && !c.closed);

test('Live-Bild: Anruf bleibt halb aufgebaut stecken → nach der Frist baut ihn die Kamera neu auf', async (t) => {
  const { net, run, hub, pics, link } = await paired(t);
  net.half = true; // Vermittlungsserver fällt mitten im Aufbau aus
  link.setPreviewStream(stream(1));
  await run(1000);
  assert.equal(link.preview.calls.get('iphone').call.open, true, 'PeerJS hält den Anruf für offen');
  assert.deepEqual(pics, [['stream', 'iphone', stream(1)]], '… und liefert ein Bild-Objekt, obwohl nie Bilder kommen');
  net.half = false;
  await run(16000);
  assert.equal(link.preview.calls.get('iphone').call.peerConnection.iceConnectionState, 'connected');
  assert.deepEqual(pics.at(-1), ['stream', 'iphone', stream(1)]);
  assert.equal(openCalls(hub.peer).length, 1, 'der stecken gebliebene Anruf ist abgeräumt');
  const n = pics.length;
  await run(60000);
  assert.equal(pics.length, n, 'danach ist Ruhe');
});

test('Live-Bild: Kamera aus, während der Anruf stecken geblieben ist → kein stehendes Bild am Hauptgerät', async (t) => {
  for (const meldet of [true, false]) {
    const { net, run, hub, pics, link } = await paired(t);
    net.half = true;
    link.setPreviewStream(stream(1));
    await run(1000);
    link.setPreviewStream(null);
    if (meldet) link.send({ t: 'status', active: false });
    await run(meldet ? 200 : 12000); // ohne Statusmeldung spätestens nach der Frist
    assert.deepEqual(pics.at(-1), ['stream', 'iphone', null]);
    assert.equal(openCalls(hub.peer).length, 0);
    t.mock.timers.reset();
  }
});

test('Live-Bild: verspätete Meldung „Kamera aus“ nimmt das neue Bild nur kurz weg', async (t) => {
  const { run, pics, link } = await paired(t);
  link.setPreviewStream(stream(1));
  await run(500);
  link.send({ t: 'status', active: false }); // stammt noch von vor dem Neustart der Kamera
  await run(5000);
  assert.deepEqual(pics.map((p) => p[2]), [stream(1), null, stream(1)]);
});

test('Live-Bild überholt die Vorstellung der Kamera → es wird nachgereicht', async (t) => {
  const { net, run, until } = setup(t);
  const connect = net.Peer.prototype.connect;
  net.Peer.prototype.connect = function (...a) { // erstes Paket der Datenverbindung geht verloren und kommt später noch einmal
    const c = connect.apply(this, a), send = c.send.bind(c);
    c.send = (m) => { if (m.t === 'hello') setTimeout(() => send(m), 1500); else send(m); };
    return c;
  };
  const hub = new DeviceHub({});
  await until(hub.open('ABC234', 'x'));
  // wie in der App: Bilder unbekannter Kameras lassen sich nicht zuordnen
  const known = new Map();
  hub.on('camera', (id) => known.set(id, null)).on('stream', (id, s) => { if (known.has(id)) known.set(id, s); });
  const link = new CameraLink({}, { camId: 'iphone', name: 'iPhone' });
  link.setPreviewStream(stream(1));
  await until(link.connect('ABC234'));
  await run(1000);
  assert.equal(known.size, 0);
  await run(1500);
  assert.deepEqual([...known], [['iphone', stream(1)]]);
  link.close(); clearInterval(hub.watchdog);
});

test('Stumme Zusatzkamera wird abgemeldet: ihr Live-Bild gleich mit, danach kommt ein neues', async (t) => {
  const { run, hub, pics, link } = await paired(t);
  link.setPreviewStream(stream(1));
  await run(500);
  const left = log(hub, 'cameraLeft');
  hub.dropSilent(Date.now() + 20000); // seit 20 s kein Lebenszeichen (WLAN weg, Akku leer)
  assert.equal(left.length, 1);
  assert.equal(hub.streams.size, 0, 'altes Bild darf nach dem Wiederverbinden nicht noch einmal auftauchen');
  assert.deepEqual(pics.at(-1), ['stream', 'iphone', null]);
  await run(20000);
  assert.deepEqual(pics.map((p) => p[2]), [stream(1), null, stream(1)]);
  assert.equal(openCalls(hub.peer).length, 1);
});

test('Online-Spiel: Verbindung, eigenes Beenden meldet keinen Abbruch, der Gegner erfährt es', async (t) => {
  const { run, until } = setup(t);
  const host = new OnlineMatch({}, { name: 'Anna' }), guest = new OnlineMatch({}, { name: 'Ben' });
  const h = log(host, 'connected', 'closed', 'message'), g = log(guest, 'connected', 'closed');
  const code = await until(host.host());
  assert.equal(await until(guest.join(code)), true);
  await run(500);
  assert.deepEqual(h, [['connected', { role: 'host', remoteName: 'Ben' }]]);
  assert.deepEqual(g, [['connected', { role: 'guest', remoteName: 'Anna' }]]);
  guest.conn.send({ t: 'hello', name: 'Ben' });
  await run(500);
  assert.equal(h.length, 1, 'ein zweites „hello“ startet das Spiel nicht neu');
  host.close();
  await run(500);
  assert.equal(h.filter((e) => e[0] === 'closed').length, 0);
  assert.equal(g.filter((e) => e[0] === 'closed').length, 1);
  guest.close();
});

test('Online-Spiel: Abbrechen während des Anmeldens lässt keine Anmeldung zurück', async (t) => {
  const { net, run, until } = setup(t);
  for (const start of [(o) => o.host('AAAAA'), (o) => o.join('AAAAA'), (o) => o.quickMatch('x501-sd')]) {
    net.delay = 500;
    const om = new OnlineMatch({}, { name: 'Anna' });
    const ev = log(om, 'connected', 'closed');
    const p = start(om);
    p.catch(() => {});
    await run(100);
    om.close();
    await assert.rejects(until(p, 1000), /Abgebrochen/);
    await run(3000);
    assert.equal([...net.peers.keys()].length, 0, 'niemand kann mehr beitreten');
    assert.ok(net.all.every((x) => x.destroyed));
    assert.deepEqual(ev, []);
  }
});

test('Lobby: nach dem Spiel ist der Platz frei – kein Fremder platzt später in ein lokales Spiel', async (t) => {
  const { net, run, until } = setup(t);
  const a = new OnlineMatch({}, { name: 'Anna' }), b = new OnlineMatch({}, { name: 'Ben' });
  const ev = log(a, 'connected', 'closed');
  assert.equal(await until(a.quickMatch('x501-sd')), 'waiting');
  assert.equal(await until(b.quickMatch('x501-sd')), 'joined');
  await run(500);
  b.close();
  await run(500);
  assert.deepEqual(ev.map((e) => e[0]), ['connected', 'closed']);
  const c = new OnlineMatch({}, { name: 'Cora' });
  assert.equal(await until(c.quickMatch('x501-sd')), 'waiting', 'Cora wartet selbst, statt bei Anna hineinzuplatzen');
  assert.equal(ev.length, 2);
  a.close(); c.close();
  await run(500);
  assert.equal(net.peers.size, 0);
});

test('Online-Spiel: ein gescheiterter oder stummer Versuch hält den Platz nicht besetzt', async (t) => {
  const { net, run, until } = setup(t);
  const host = new OnlineMatch({}, { name: 'Anna' });
  const ended = log(host, 'closed');
  const code = await until(host.host());
  const id = `${PRE}match-${code}`;
  net.direct = false;
  const weg = new net.Peer({}); await run(200);
  weg.connect(id); await run(500); // kommt nie zustande
  net.direct = true;
  const stumm = new net.Peer({}); await run(200);
  stumm.connect(id); await run(500); // offen, stellt sich aber nicht vor
  await run(11000);
  const guest = new OnlineMatch({}, { name: 'Ben' });
  assert.equal(await until(guest.join(code)), true, 'der echte Gegner kommt hinein');
  await run(500);
  assert.equal(host.remoteName, 'Ben');
  assert.deepEqual(ended, [], 'keine Meldung „Gegner hat die Verbindung beendet“, bevor überhaupt jemand da war');
  host.close(); guest.close();
});

for (const stale of [false, true]) test(`Online-Spiel: nach einem Ausfall des Vermittlungsservers${stale ? ' (von ihm unbemerkt)' : ''} wieder auffindbar, Live-Bilder werden nachgeholt`, async (t) => {
  const { net, run, until } = setup(t);
  const host = new OnlineMatch({}, { name: 'Anna' }), guest = new OnlineMatch({}, { name: 'Ben' });
  const code = await until(host.host());
  host.peer.loseServer({ stale });
  await run(3000);
  assert.equal(await until(guest.join(code)), true, 'Einladungscode gilt weiter');
  await run(500);
  const st = log(host, 'status');
  const pics = log(guest, 'remoteStream', 'remoteStreamEnded');
  net.up = false; host.peer.loseServer({ stale });
  host.setStreams([{ id: 'local', label: 'Hauptkamera', stream: stream(1), primary: true }]);
  await run(1000);
  assert.equal(st.length, 0, 'laufendes Spiel: keine Fehlermeldung wegen des Vermittlungsservers');
  net.up = true;
  await run(5000);
  assert.deepEqual(pics.map((p) => [p[0], p[1]]), [['remoteStream', stream(1)]]);
  // Fremde dürfen sich nicht als Kamera des Gegners einblenden
  const fremd = new net.Peer({}); await run(200);
  fremd.call(`${PRE}match-${code}`, stream('fremd'), { metadata: { camId: 'x' } });
  const hp = log(host, 'remoteStream');
  await run(500);
  assert.equal(hp.length, 0);
  host.close(); guest.close();
});

test('Zuschauer-Link: Beenden kurz nach einem Netzwackler stürzt nicht ab, höchstens drei Zuschauer', async (t) => {
  const { net, run, until } = setup(t);
  const hub = new WatchHub({});
  const code = await until(hub.open());
  const n = log(hub, 'viewers');
  const clients = [1, 2, 3, 4].map(() => new WatchClient({}));
  const st = clients.map((c) => log(c, 'status', 'stream', 'streamEnded', 'closed'));
  await until(Promise.all(clients.map((c) => c.connect(code)))); // alle gleichzeitig
  await run(1000);
  assert.equal(Math.max(...n.map((x) => x[1])), MAX_VIEWERS);
  const voll = st.filter((s) => s.some((e) => /Zu viele/.test(e[1])));
  assert.equal(voll.length, 1);
  assert.match(voll[0].at(-1)[1], /Zu viele/, 'der Grund bleibt stehen, statt „Übertragung beendet“');
  hub.setStreams([{ id: 'local', label: 'Hauptkamera', stream: stream(1), primary: true }]);
  await run(500);
  assert.equal(st.filter((s) => s.some((e) => e[0] === 'stream')).length, MAX_VIEWERS);
  hub.peer.loseServer();
  await run(500);
  hub.close(); // vorher: 2 s später Absturz im Zeitgeber
  await run(5000);
  assert.equal(net.byId(`${PRE}watch-${code}`), undefined, 'der beendete Link lebt nicht wieder auf');
  for (const c of clients) c.close();
});

test('Browser meldet die Verbindung doppelt als geöffnet: Gastgeber wirft seinen Gegner nicht als „besetzt“ hinaus', async (t) => {
  const { net, run, until } = setup(t);
  net.doubleOpen = true;
  const a = new OnlineMatch({}, { name: 'Anna' }), b = new OnlineMatch({}, { name: 'Ben' });
  const ev = log(a, 'connected', 'closed');
  const code = await until(a.host());
  assert.equal(await until(b.join(code)), true);
  await run(3000);
  assert.deepEqual([a.connected, b.connected, ev.map((e) => e[0])], [true, true, ['connected']]);
  const c = new OnlineMatch({}, { name: 'Carl' }); // ein wirklich Dritter wird weiter abgewiesen, und zwar sofort
  const vorher = Date.now(); assert.equal(await until(c.join(code)), false); assert.ok(Date.now() - vorher < 1000);
  for (const m of [a, b, c]) m.close();
});

test('Abweisung geht unterwegs verloren: Der Dritte erfährt es am Ende der Verbindung, nicht erst nach 10 s', async (t) => {
  const { net, until } = setup(t);
  const a = new OnlineMatch({}, { name: 'Anna' }), b = new OnlineMatch({}, { name: 'Ben' }), c = new OnlineMatch({}, { name: 'Carl' });
  const code = await until(a.host()); await until(b.join(code));
  net.loseEarly = true;
  const vorher = Date.now(); assert.equal(await until(c.join(code)), false); assert.ok(Date.now() - vorher < 1000, `${Date.now() - vorher} ms`);
  for (const m of [a, b, c]) m.close();
});

test('Zuschauer: doppelt gemeldete Verbindung sperrt den dritten nicht aus, verlorener erster Spielstand wird nachgereicht', async (t) => {
  const { net, run, until } = setup(t);
  net.doubleOpen = true; net.loseEarly = true;
  const hub = new WatchHub({});
  const code = await until(hub.open());
  hub.publish({ title: '501' });
  const anrufe = []; const call = hub.peer.call.bind(hub.peer); hub.peer.call = (...x) => { anrufe.push(x[0]); return call(...x); };
  hub.setStreams([{ id: 'local', label: 'Hauptkamera', stream: stream(1), primary: true }]);
  const clients = [1, 2, 3].map(() => new WatchClient({}));
  const st = clients.map((c) => log(c, 'state', 'closed'));
  for (const c of clients) { await until(c.connect(code)); await run(500); }
  assert.deepEqual(st.map((s) => s.map((e) => e[0])), [['state'], ['state'], ['state']], 'jeder sieht den Spielstand sofort, keiner fliegt hinaus');
  assert.equal(hub.viewers.size, 3);
  assert.equal(anrufe.length, 3, 'ein Bild je Zuschauer, nicht zwei');
  hub.close(); for (const c of clients) c.close();
});

test('Zuschauer: kommt keine Verbindung zustande, gibt es einen klaren Hinweis', async (t) => {
  const { net, run, until } = setup(t);
  const hub = new WatchHub({});
  const code = await until(hub.open());
  net.direct = false;
  const c = new WatchClient({});
  const st = log(c, 'status');
  await until(c.connect(code));
  await run(13000);
  assert.match(st.at(-1)[1], /neu laden/);
  c.close(); hub.close();
});

test('Zusatzkamera: nur bekannte Meldungen in der erwarteten Form kommen durch', async () => {
  const { cleanCameraHello, cleanCameraMessage } = await import('../js/net.js');
  const böse = '<img src=x onerror=alert(1)>';
  // Status: Zahlen bleiben Zahlen, die Auflösung ist nur „Breite×Höhe“
  assert.deepEqual(cleanCameraMessage({ t: 'status', fps: böse, res: böse, calibrated: böse, moved: 0, active: böse }),
    { t: 'status', fps: 0, res: '', calibrated: true, moved: false, hidden: false, paused: false });
  const status = { t: 'status', fps: 14, res: '3840×2160', calibrated: true, moved: false, hidden: false, paused: false, active: true };
  assert.deepEqual(cleanCameraMessage(status), status, 'ein echter Status bleibt unverändert');
  assert.equal(cleanCameraMessage({ t: 'status', fps: 14, res: '1920×1080' }).active, undefined, 'ältere Version ohne active bleibt „unbekannt“');
  // Erkennung: so wie js/camera.js sie meldet, unverändert
  const ev = { type: 'dart', id: 'ab-1', tip: { x: 1, y: 2 }, tail: { x: 3, y: 4 }, confidence: 0.9, elongation: 5, pixels: 80, refined: true, errMm: 1.2, mmPerPx: 0.5, cameraMoved: false, tipHidden: false, motionAt: 1, detectedAt: 2, imgTip: { x: 0.1, y: 0.2 }, imgTail: { x: 0.3, y: 0.4 } };
  assert.deepEqual(cleanCameraMessage({ t: 'det', ev }), { t: 'det', ev });
  assert.deepEqual(cleanCameraMessage({ t: 'det', ev: { type: 'removal', at: { x: 1, y: 2 } } }).ev, { type: 'removal', at: { x: 1, y: 2 } });
  assert.deepEqual(cleanCameraMessage({ t: 'det', ev: { type: 'takeout' } }).ev, { type: 'takeout' });
  assert.deepEqual(cleanCameraMessage({ t: 'det', ev: { type: 'dart', tip: { x: 1, y: 2 }, confidence: böse, extra: böse } }).ev, { type: 'dart', tip: { x: 1, y: 2 } });
  for (const m of [null, 5, 'x', [], {}, { t: böse }, { t: 'det' }, { t: 'det', ev: { type: 'dart' } }, { t: 'det', ev: { type: 'dart', tip: { x: NaN, y: 1 } } }, { t: 'det', ev: { type: 'calibRef', image: {} } }, { t: 'pong', a: böse, b: 1 }, { t: 'cmd', cmd: 'reset' }]) assert.equal(cleanCameraMessage(m), null, JSON.stringify(m));
  assert.equal(cleanCameraMessage({ t: 'note', text: 'x'.repeat(500) }).text.length, 120);
  // Vorstellung
  const calib = [{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.1 }, { x: 0.9, y: 0.9 }, { x: 0.1, y: 0.9 }];
  const hello = { name: 'iPhone', calibrated: true, moved: false, calib, lens: { k1: -0.1, k2: 0, aspect: 1.7 }, size: { w: 1920, h: 1080 }, calibAt: 5, calibSize: { w: 1920, h: 1080 } };
  assert.deepEqual(cleanCameraHello({ t: 'hello', camId: 'a', ...hello }), hello);
  assert.deepEqual(cleanCameraHello({ t: 'hello', camId: 'a', name: { a: 1 }, calib: böse, lens: böse, size: böse, calibAt: böse, calibSize: { w: böse, h: 1 } }),
    { name: '', calibrated: false, moved: false, calib: null, lens: null, size: null, calibAt: null, calibSize: null });
  for (const camId of [undefined, null, 5, {}, '', 'x'.repeat(81)]) assert.equal(cleanCameraHello({ t: 'hello', camId, name: 'x' }), null);
});
