// Punkteübertragung im Einzelnen: Einstellungen, Protokoll, Freigabe, Status, Bestätigungen, Eintrag-Hilfe, mehrere Ziele.
// TESTDOUBLES: Verbindung und Uhr (helpers/uebertragung.js) – keine echte Dart-App.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TARGETS, INTEGRATION_DEFAULTS, cleanIntegration, checkConnection, redact } from '../js/integration/config.js';
import { RetryPolicy } from '../js/integration/retry.js';
import { TransferLog } from '../js/integration/log.js';
import { diagnose } from '../js/integration/companion.js';
import { companionCard, apiCard } from '../js/integration/ui.js';
import { match, memoryStore, Link, Receiver, fakeTimers, settle } from './helpers/uebertragung.js';

const API = { dartkamm_api: { on: true } };
const DC = { dartcounter: { on: true } };
const ackHead = (m, extra = {}) => m.manager.onAck({ eventId: m.api().head.msg.eventId, status: 'accepted', ...extra });

// ------------------------------------------------------------------ Einstellungen und Protokoll

test('Einstellungen: jeder Unsinn wird gültig, das frühere Einzelziel wird einmal übernommen', () => {
  const clean = cleanIntegration(null);
  assert.deepEqual(clean, INTEGRATION_DEFAULTS);
  for (const x of [undefined, 7, 'x', [], { release: 'egal', timeoutSec: -5, retries: 'viele', minConfidence: 900, dartcounter: 'ja', dryRun: 'nein' }]) {
    const c = cleanIntegration(x);
    assert.deepEqual(Object.keys(c).sort(), Object.keys(clean).sort());
    assert.ok(c.timeoutSec >= 1 && c.timeoutSec <= 30 && c.retries >= 0 && c.retries <= 10 && c.minConfidence <= 100 && c.dryRun === false && c.dartcounter.on === false);
  }
  assert.equal(cleanIntegration({ timeoutSec: NaN }).timeoutSec, 4, 'leeres Feld: Voreinstellung');
  assert.equal(cleanIntegration({ retries: 0 }).retries, 0);
  assert.equal(cleanIntegration(null, 'dartkamm_api').dartkamm_api.on, true);
  assert.equal(cleanIntegration(undefined, 'dartcounter').dartcounter.on, true);
  assert.equal(cleanIntegration(clean, 'dartkamm_api').dartkamm_api.on, false, 'gespeicherte neue Einstellungen gehen vor');
  assert.deepEqual(cleanIntegration(JSON.parse(JSON.stringify(cleanIntegration({ dartcounter: { on: true, ask: false } })))).dartcounter, { on: true, ask: false });
});

test('Adressen werden vor dem Verbinden geprüft', () => {
  const p = (c, o) => checkConnection(c, o).problems.join('|');
  assert.equal(p({ wsUrl: 'wss://pc.local:8443/ws' }, { pageHttps: true }), '');
  assert.equal(p({ wsUrl: 'ws://localhost:8787/ws' }, { pageHttps: true }), '', 'localhost ist erlaubt');
  assert.match(p({ wsUrl: 'ws://192.168.1.5:8787/ws' }, { pageHttps: true }), /nur wss/);
  assert.match(p({ webhookUrl: 'http://192.168.1.5/x' }, { pageHttps: true }), /nur https/);
  assert.match(p({ wsUrl: 'https://pc/ws' }), /beginnen/);
  assert.match(p({ wsUrl: 'quatsch' }), /keine gültige/);
  assert.match(checkConnection({ wsUrl: 'wss://x/ws?token=geheim' }).hints.join(), /Feld „Token“/);
  assert.match(checkConnection({ webhookUrl: 'https://x/y' }).hints.join(), /nie als bestätigt/);
  assert.deepEqual(checkConnection(), { problems: [], hints: [] });
});

test('Verlauf: Geheimnisse entfernt, begrenzt, übersteht einen Neustart und beschädigte Daten', () => {
  const store = memoryStore();
  const mk = (detailed = false) => new TransferLog({ load: () => store.get('l', null), save: (e) => store.set('l', e), secrets: () => ['s3cr&t'], detailed: () => detailed });
  const l = mk();
  l.add({ kind: 'error', text: 'wss://pc/ws?token=abc123&role=x mit s3cr&t und s3cr%26t, wss://ich:pass@pc/' });
  assert.ok(!/abc123|s3cr|pass@/.test(store.data.l), store.data.l);
  l.add({ kind: 'detail', text: 'nur ausführlich' });
  assert.equal(l.entries.length, 1);
  mk(true).add({ kind: 'detail', text: 'nur ausführlich' });
  assert.equal(mk().entries.length, 2);
  for (let i = 0; i < 300; i++) l.add({ kind: 'info', text: `x${i}` });
  assert.equal(mk().entries.length, 200);
  assert.equal(mk().entries[0].text, 'x299', 'neueste zuerst');
  store.data.l = '[1,null,{"text":5},{"at":1,"kind":"weg","text":"x"},{"at":1,"kind":"info","text":"gut"}]';
  assert.deepEqual(mk().entries.map((e) => e.text), ['gut']);
  assert.match(mk().text(), /info .* gut/);
  assert.equal(redact('ok', ['ok2', '', null, 'a']), 'ok');
});

test('Wartezeiten verdoppeln sich bis zur Obergrenze', () => {
  const p = new RetryPolicy({ baseMs: 2000, maxMs: 30000 });
  assert.deepEqual([1, 2, 3, 4, 5, 9].map((n) => p.delay(n)), [2000, 4000, 8000, 16000, 30000, 30000]);
  const j = new RetryPolicy({ baseMs: 1000, jitter: 0.2, random: () => 1 });
  assert.equal(j.delay(1), 1200);
});

// ------------------------------------------------------------------ eigene Schnittstelle

test('Erfolg gibt es nur mit Bestätigung des Empfängers – vorher „Warte auf Bestätigung“', () => {
  const m = match({ integration: API });
  assert.equal(m.manager.status().text, 'Bitte Spiel verbinden');
  assert.equal(m.manager.linkMatch('FALSCH'), false);
  assert.equal(m.manager.linkMatch('M1'), true);
  assert.match(m.manager.status().text, /noch keine Aufnahme/);
  m.turn('S20 S20 S20');
  assert.match(m.manager.status().text, /Warte auf Bestätigung/);
  ackHead(m, { matchId: 'M1' });
  assert.deepEqual([m.manager.status().state, m.manager.status().text], ['ok', 'Punkteübertragung erfolgreich']);
  // „eingetragen“ ist ausdrücklich kein Erfolg
  m.turn('S1 S1 S1');
  m.manager.onAck({ eventId: m.api().head.msg.eventId, status: 'entered' });
  assert.equal(m.manager.status().state, 'warn');
  assert.match(m.manager.status().text, /bestätigt nicht/);
  assert.equal(m.manager.onAck({ eventId: 'unbekannt', status: 'accepted' }), false);
  assert.equal(m.manager.onAck(null), false);
});

test('Ohne Antwort: gleiche Kennung, wachsender Abstand, begrenzt; „Erneut senden“ und „von Hand erledigt“', () => {
  const m = match({ integration: { ...API, timeoutSec: 2, retries: 2 } });
  m.turn('T20 T20 T20'); m.turn('S1 S1 S1');
  const at = [];
  const before = m.link.carry.bind(m.link);
  m.link.carry = (x) => { at.push(m.timers.now()); before(x); };
  const t0 = m.timers.now();
  m.timers.advance(60000);
  assert.deepEqual(at.map((t) => t - t0), [2000, 6000], 'nach 2 s und nach weiteren 4 s');
  assert.equal(new Set(m.link.turns().map((x) => x.eventId)).size, 1);
  assert.deepEqual(m.link.turns().map((x) => x.attempt), [1, 2, 3]);
  assert.equal(m.api().head.state, 'failed');
  assert.match(apiCard(m.api()), /Nicht übertragen: Anna: 180/);
  assert.equal(m.api().retryHead(), true);
  assert.equal(m.link.turns().at(-1).attempt, 4);
  m.timers.advance(60000);
  assert.equal(m.api().skipHead(), true);
  assert.equal(m.link.turns().at(-1).payload.score, 3, 'die nächste geht jetzt hinaus');
  assert.match(m.manager.history.text(), /von Hand erledigt/);
  assert.ok(m.link.probes > 0, 'bei ausbleibender Antwort wird die Verbindung geprüft');
});

test('Bestätigung für ein anderes Spiel und Ablehnungen halten an, statt weiterzusenden', () => {
  const m = match({ integration: API });
  m.turn('S20 S5 S1'); m.turn('S1 S1 S1');
  ackHead(m, { matchId: 'ANDERES' });
  assert.match(m.manager.status().detail, /anderen Spiel/);
  assert.equal(m.link.turns().length, 1);
  assert.equal(m.api().release(), false);
  m.api().retryHead();
  m.manager.onAck({ eventId: m.api().head.msg.eventId, status: 'rejected', reason: 'Feld fehlt' });
  assert.match(m.manager.status().detail, /Feld fehlt.*1 weitere warten/);
  // Der Spieler korrigiert die abgelehnte Aufnahme: neue Nachricht, für den Empfänger immer noch die erste
  assert.equal(m.link.turns().at(-1).payload.corrected, false);
});

test('Freigabe: jede Aufnahme, unsichere Erkennung, Korrekturen', () => {
  const man = match({ integration: { ...API, release: 'manual' } });
  man.turn('S20 S20 S20');
  assert.equal(man.link.turns().length, 0);
  assert.equal(man.manager.status().text, 'Aufnahme wartet auf Freigabe');
  assert.match(apiCard(man.api()), /Nicht senden/);
  man.api().release();
  assert.equal(man.link.turns().length, 1);

  const conf = match({ integration: { ...API, release: 'confidence', minConfidence: 80 } });
  conf.dart('T20', { source: 'camera', confidence: 0.95 }); conf.dart('S5', { source: 'camera', confidence: 0.6 }); conf.dart('S1', { source: 'camera', confidence: 0.9 }); conf.next();
  assert.match(conf.api().head.reason, /S5 60 %/);
  conf.api().release(); ackHead(conf);
  conf.dart('T20', { source: 'camera', confidence: 0.5 }); conf.correct(0, 'T19'); conf.dart('S1'); conf.dart('S1'); conf.next();
  assert.equal(conf.api().head.state, 'sent', 'vom Spieler korrigierte Darts brauchen keine Freigabe');

  const undo = match({ integration: { ...API, undo: 'ask' } });
  undo.dart('S20'); undo.dart('S20'); undo.dart('S20'); ackHead(undo);
  undo.correct(0, 'T20');
  assert.match(undo.api().head.reason, /Korrektur wartet/);
  undo.correct(0, 'S20');
  assert.equal(undo.api().queue.length, 0, 'zurück auf den bekannten Wert: nichts zu tun');
});

test('Probelauf: alles läuft durch, aber es geht keine Aufnahme hinaus', () => {
  const m = match({ integration: { ...API, dryRun: true } });
  m.turn('T20 T20 T20'); m.turn('S1 S1 S1');
  assert.equal(m.link.sent.length, 0);
  assert.equal(m.api().queue.length, 0);
  assert.equal(m.manager.history.entries.filter((e) => e.kind === 'dry').length, 2);
  assert.match(m.manager.status().text, /Probelauf/);
});

test('Nur Webhook: „gesendet“, nie „bestätigt“; Netzfehler werden wiederholt', async () => {
  const timers = fakeTimers();
  const m = match({ timers, link: new Link(timers, { oneWay: true }), integration: { ...API, retries: 1 } });
  m.turn('S20 S20 S20'); await settle();
  assert.equal(m.manager.status().state, 'warn');
  m.link.postOk = false;
  m.turn('S1 S1 S1'); await settle();
  timers.advance(5000); await settle();
  assert.equal(m.link.turns().at(-1).attempt, 2);
  timers.advance(60000); await settle();
  assert.equal(m.api().head.state, 'failed');
});

test('Abgleich: laufende und unbestätigte Aufnahmen sind keine Abweichung; verlorene Bestätigung klärt sich am Stand', () => {
  const m = match({ integration: API });
  const ext = (a, b) => m.manager.onExternalState({ matchId: 'M1', players: [{ name: 'Ben', score: b }, { name: 'anna ', score: a }] });
  assert.equal(ext(501, 501), null);
  m.dart('T20');
  assert.equal(ext(501, 501), null, 'Empfänger kennt nur fertige Aufnahmen');
  assert.equal(ext(441, 501), null, 'Empfänger zählt Dart für Dart mit');
  m.dart('T20'); m.dart('T20'); m.next();
  assert.equal(ext(501, 501), null, 'noch unterwegs');
  assert.equal(m.api().queue.length, 1);
  assert.equal(ext(321, 501), null);
  assert.equal(m.api().queue.length, 0, 'der Stand beweist, dass sie angekommen ist');
  assert.equal(m.manager.status().state, 'ok');
  assert.match(ext(1, 501).text, /Anna: DartKamm 321, Empfänger 1/);
  assert.match(m.manager.status().text, /Abweichung/);
  m.turn('S5 S5 S5');
  const n = m.link.sent.length;
  m.api().resolve('accept');
  assert.equal(m.link.sent.length, n + 1);
  assert.equal(m.link.sent.at(-1).type, 'turn_completed');
  // unbrauchbare Meldungen stören nicht
  for (const bad of [null, {}, { players: 3 }, { players: [null, null] }]) assert.doesNotThrow(() => m.manager.onExternalState(bad));
});

test('Falscher Spieler am Wurf: nur gemeldet, wenn beide Seiten sicher zwischen zwei Aufnahmen sind', () => {
  const m = match({ integration: API });
  const ext = (current, a = 441, b = 501) => m.manager.onExternalState({ matchId: 'M1', current, players: [{ name: 'Anna', score: a }, { name: 'Ben', score: b }] });
  m.turn('S20 S20 S20');
  assert.equal(ext(0), null, 'Aufnahme noch unbestätigt');
  if (m.api().head) ackHead(m);
  assert.equal(ext(1), null);
  m.dart('S1');
  assert.equal(ext(0), null, 'mitten in der Aufnahme sagt der Platz nichts');
  m.undo();
  assert.match(ext(0).text, /Am Wurf: DartKamm Ben, Empfänger Anna/);
  assert.equal(m.api().resolve('accept'), true);
  assert.equal(ext(7), null);
});

test('Stand ohne Aufnahme geändert: ganzer Stand geht hinaus, auch erst nach dem Verbinden, wartende Aufnahmen zählen nicht doppelt', async () => {
  const m = match({ integration: { ...API, ...DC } });
  m.link.receiver = new Receiver(['Anna', 'Ben'], 501);
  m.turn('S20 S20 S20'); await settle();
  m.link.down();
  m.turn('S5 S5 S5');
  m.dc().confirm(); m.dc().report(476); // Ben: dort 25 statt 15
  assert.equal(m.dc().resolve('adopt'), true);
  assert.deepEqual(m.scores(), [441, 476]);
  assert.match(m.api().status().text, /nicht verbunden/);
  const saved = m.saved();
  const link = new Link(m.timers); link.n = 50; link.receiver = m.link.receiver; link.up = false;
  const k = match({ restore: saved, store: m.store, link, timers: m.timers, integration: { ...API, ...DC } }); // Neustart dazwischen
  link.connect(); await settle();
  assert.deepEqual(link.sent.map((x) => x.type), ['score_resync']);
  assert.deepEqual(link.receiver.scores(1), [441, 476]);
  k.turn('S1 S1 S1'); await settle();
  assert.deepEqual(link.receiver.scores(1), k.scores());
  assert.equal(k.api().status().state, 'ok');
});

test('Eintrag-Hilfe: Hat die laufende Aufnahme das Leg beendet, wird kein Stand mehr übernommen', () => {
  const m = match({ integration: DC, startScore: 101, legsToWin: 2 });
  m.turn('S20 S20 S20');
  m.dart('T20'); m.dart('S1'); m.dart('D20'); // Ben beendet das Leg
  m.dc().report(51);
  assert.equal(m.dc().conflict.code, 'value');
  assert.equal(m.dc().canAdopt(), false);
  assert.equal(m.dc().resolve('adopt'), false);
  assert.equal(m.dc().resolve('fixed'), true);
});

test('Ziel an, aber nie eingerichtet: alte Spiele sammeln sich nicht an', () => {
  const m = match({ integration: API });
  m.link.configured = () => false; m.link.up = false;
  for (let i = 0; i < 5; i++) m.turn('S1 S1 S1');
  assert.equal(m.api().queue.length, 5);
  m.manager.startMatch('M2');
  assert.equal(m.api().queue.length, 0);
  const n = match({ integration: API, startScore: 1001 });
  n.link.up = false;
  for (let i = 0; i < 640; i++) n.turn('0 0 0');
  assert.equal(n.api().queue.length, 300);
});

test('Neues Spiel: alter Erfolg, alte Abweichung und alte Aufnahmen gelten nicht mehr', () => {
  const m = match({ integration: { ...API, ...DC } });
  m.turn('S20 S20 S20'); ackHead(m);
  m.manager.onExternalState({ matchId: 'M1', players: [{ name: 'Anna', score: 1 }, { name: 'Ben', score: 501 }] });
  assert.ok(m.api().conflict);
  m.game = match({ id: 'M2', integration: {} }).game;
  m.manager.startMatch('M2');
  assert.equal(m.api().conflict, null);
  assert.equal(m.manager.status().text, 'DartCounter: Eintrag-Hilfe bereit' && m.manager.status().text);
  assert.equal(m.api().status().text, 'Bitte Spiel verbinden');
  assert.equal(m.dc().queue.length, 0, 'offene Einträge des alten Spiels erscheinen nicht im neuen');
  assert.match(m.manager.history.text(), /Neues Spiel – offen geblieben: Anna: 60/);
});

test('Aufnahme mit nicht erkanntem Dart geht nie hinaus – an kein Ziel', () => {
  const m = match({ integration: { ...API, ...DC } });
  m.dart('T20'); m.dart('?', { guesses: ['S5', 'S20'], source: 'camera' }); m.dart('S1');
  assert.equal(m.next(), false);
  assert.equal(m.link.turns().length + m.dc().queue.length, 0);
  m.correct(1, 'S5'); m.next();
  assert.deepEqual([m.link.turns()[0].payload.score, m.dc().card().head.big], [66, '66']);
  assert.equal(m.link.turns()[0].payload.throws[1].status, 'corrected');
});

test('Einheitliches Wurf-Ereignis: alle Felder, alle Arten', () => {
  const m = match({ integration: API, startScore: 101 });
  m.dart('T20', { source: 'camera', confidence: 0.91, point: { x: 1.234, y: -103.05 }, rid: 'r1' });
  m.dart('S25'); m.dart('S5', { source: 'camera', confidence: 0.7 });
  m.game.flag(2, 'abgeprallt?'); // Kamera: „Dart ist wieder verschwunden“ → Spieler bestätigt
  assert.equal(m.next(), false);
  m.correct(2, '0'); m.next();
  ackHead(m); // die erste Fassung (S5) war schon hinaus – danach kommt die Korrektur
  const p = m.link.turns().at(-1).payload;
  assert.deepEqual([p.corrected, p.previous.score], [true, 90]);
  assert.deepEqual(p.throws[0], { throwId: 'r1', turnId: p.turnId, gameId: 'M1', playerId: 0, throwNumber: 1, segment: 'T20', baseValue: 20, multiplier: 3, score: 60, boardCoordinates: { x: 1.2, y: -103 }, confidence: 0.91, source: 'camera', status: 'detected', bounceOut: false });
  assert.deepEqual([p.throws[1].baseValue, p.throws[1].multiplier, p.throws[1].status, p.throws[1].confidence], [25, 1, 'entered', null]);
  assert.deepEqual([p.throws[2].score, p.throws[2].multiplier, p.throws[2].bounceOut, p.throws[1].bounceOut], [0, 0, true, false]);
  assert.deepEqual([p.matchId, p.leg, p.set, p.mode, p.startScore, p.remaining, p.dartsUsed, p.scores.join()], ['M1', 1, 1, 'x01', 101, 16, 3, '16,101']);
  ackHead(m);
  m.turn('S20 S20 S20'); ackHead(m);
  m.dart('S8'); m.dart('D4');
  const c = m.link.turns().at(-1).payload;
  assert.deepEqual([c.checkout, c.remaining, c.dartsUsed, c.atDouble], [true, 0, 2, 2]);
});

// ------------------------------------------------------------------ Eintrag-Hilfe

test('Diagnose: jede Ursache wird richtig benannt', () => {
  const d = (o) => diagnose({ before: 301, after: 241, startScore: 501, ...o }).code;
  assert.equal(d({ shown: 241 }), 'same');
  assert.equal(d({ shown: 301 }), 'missing');
  assert.equal(d({ shown: 181 }), 'double');
  assert.equal(d({ shown: 260 }), 'value');
  assert.equal(d({ shown: 0 }), 'finished');
  assert.equal(d({ shown: 400, others: [{ name: 'Ben', score: 400 }] }), 'player');
  assert.equal(d({ shown: 441 }), 'behind');
  assert.equal(d({ shown: 501 }), 'behind');
  assert.equal(d({ shown: 100 }), 'ahead');
  assert.equal(diagnose({ before: 40, after: 0, shown: 40 }).code, 'no-checkout');
  assert.equal(diagnose({ before: 40, after: 40, shown: 12, bust: true }).code, 'bust');
});

test('Eintrag-Hilfe: Wert, Rest danach, Korrektur und Rücknahme werden der Reihe nach angesagt', () => {
  const m = match({ integration: DC, delayMs: 0 });
  m.dart('T20'); m.dart('T20'); m.dart('T20');
  let h = m.dc().card().head;
  assert.deepEqual([h.big, h.who, h.after, h.label], ['180', 'Anna', 321, 'eintragen']);
  m.correct(2, 'S20'); // noch nicht eingetragen: einfach ersetzt
  assert.deepEqual([m.dc().queue.length, m.dc().card().head.big], [1, '140']);
  m.dc().confirm();
  m.correct(2, 'T20'); // schon eingetragen: ändern
  h = m.dc().card().head;
  assert.deepEqual([h.kind, h.big, h.label, h.after], ['correct', '180', 'statt 140 eintragen', 321]);
  assert.equal(m.dc().report(361), 'conflict');
  assert.equal(m.dc().conflict.text, 'Die Änderung ist dort noch nicht gemacht.');
  m.dc().resolve('open'); m.dc().confirm();
  m.next(); m.turn('S20 S20 S20'); m.dc().confirm();
  for (let i = 0; i < 5; i++) m.undo(); // Bens Aufnahme ganz zurück, dann Annas letzter Dart
  h = m.dc().card().head;
  assert.deepEqual([h.kind, h.who, h.big, h.after], ['revoke', 'Ben', '60', 501]);
  m.dc().confirm();
  assert.equal(m.dc().queue.length, 0);
  assert.equal(m.manager.status().state, 'ok');
});

test('Eintrag-Hilfe ohne Bestätigungspflicht: „angenommen“, aber nie als bestätigt angezeigt', () => {
  const m = match({ integration: { dartcounter: { on: true, ask: false } } });
  m.turn('S20 S20 S20'); m.turn('S1 S1 S1'); m.turn('S5 S5 S5');
  assert.equal(m.dc().queue.length, 1);
  assert.equal(m.dc().last.state, 'assumed');
  assert.match(m.manager.history.text(), /ohne Bestätigung angenommen: Anna: 60/);
  assert.equal(m.dc().report(400), 'conflict');
  m.turn('S1 S1 S1');
  assert.equal(m.dc().queue.length, 2, 'bei einer Abweichung wird nichts mehr stillschweigend abgehakt');
});

test('Eintrag-Hilfe: Eingaben werden geprüft, Stand auch ohne offene Aufnahme vergleichbar', () => {
  const m = match({ integration: DC });
  for (const bad of ['', 'abc', '-5', '12.5', '99999', '502', null, undefined, NaN]) assert.equal(m.dc().report(bad), 'invalid', String(bad));
  assert.equal(m.dc().report('501', 0), 'same');
  assert.equal(m.dc().report(441, 1), 'conflict');
  assert.deepEqual([m.dc().conflict.name, m.dc().conflict.expected, m.dc().canAdopt()], ['Ben', 501, true]);
  assert.equal(m.dc().resolve('adopt'), true);
  assert.deepEqual(m.scores(), [501, 441]);
  m.turn('S20 S20 S20'); m.dc().report(451); m.dc().resolve('adopt');
  assert.deepEqual([m.scores()[0], m.dc().last.remaining], [451, 451], 'angezeigt wird der übernommene Stand');
  assert.equal(m.dc().resolve('adopt'), false, 'keine Abweichung mehr');
});

test('Eintrag-Hilfe: Eine Korrektur hier löst die Abweichung von selbst auf', () => {
  const m = match({ integration: DC });
  m.dart('T20'); m.dart('T20'); m.dart('S20'); // tatsächlich T20
  m.dc().report(321);
  assert.equal(m.dc().conflict.code, 'value');
  m.correct(2, 'T20');
  assert.equal(m.dc().conflict, null);
  assert.equal(m.dc().queue.length, 0);
});

test('Andere Spiele: Eintrag-Hilfe zeigt Felder statt Punkte und behauptet keinen Rest', () => {
  const m = match({ integration: DC, mode: 'cricket' });
  m.turn('T20 S19 0');
  const h = m.dc().card().head;
  assert.equal(h.after, null);
  assert.match(h.big, /T20/);
  assert.equal(m.dc().report(100), 'invalid');
  assert.equal(m.dc().confirm(), true);
});

test('Karten: Namen und Gründe werden nie als HTML gelesen', () => {
  const m = match({ integration: { ...API, ...DC, retries: 0 }, players: ['<img src=x onerror=1>', '"Ben"'] });
  m.turn('S20 S20 S20');
  m.manager.onAck({ eventId: m.api().head.msg.eventId, status: 'rejected', reason: '<b>böse</b>' });
  m.dc().report(400);
  const html = companionCard(m.dc().card()) + apiCard(m.api()) + companionCard(m.dc().card(), { name: '<i>' });
  assert.ok(!/<img|<b>böse|<i>/.test(html), html);
  assert.match(html, /&lt;img/);
});

// ------------------------------------------------------------------ mehrere Ziele, Fehler, Neustart

test('Mehrere Ziele sind unabhängig: Ein Fehler in einem stört weder das andere noch das Spiel', () => {
  const m = match({ integration: { ...API, ...DC, dartsscorer180: { on: true } } });
  assert.deepEqual(m.manager.active().map((a) => a.id), TARGETS.map((t) => t.id));
  const err = console.error; console.error = () => {};
  try {
    m.link.send = () => { throw new Error('Leitung kaputt'); };
    m.turn('T20 T20 T20');
    m.turn('S1 S1 S1');
  } finally { console.error = err; }
  assert.deepEqual(m.scores(), [321, 498]);
  assert.equal(m.dc().queue.length, 2);
  assert.equal(m.manager.get('dartsscorer180').queue.length, 2);
  assert.match(m.manager.history.text(), /Leitung kaputt/);
  m.dc().report(400);
  assert.ok(!m.manager.get('dartsscorer180').conflict);
  assert.match(m.manager.status().text, /DartCounter: Stand weicht ab/, 'das Dringendste steht oben');
});

test('Ziel aus- und wieder einschalten: alte Aufträge weg, laufende Uhren aus', () => {
  const m = match({ integration: API });
  m.turn('S20 S20 S20');
  const old = m.api();
  m.manager.configure({});
  m.timers.advance(60000);
  assert.equal(m.link.turns().length, 1, 'ausgeschaltet sendet nichts nach');
  assert.equal(old.disposed, true);
  assert.equal(m.manager.status().state, 'off');
  m.manager.configure(API);
  m.turn('S1 S1 S1');
  assert.equal(m.link.turns().length, 2);
});

test('Neustart: gespeicherte Aufträge nur für dasselbe Spiel, beschädigter Speicher schadet nicht', () => {
  const m = match({ integration: DC });
  m.turn('S20 S20 S20');
  const saved = m.saved();
  const same = match({ restore: saved, store: m.store, integration: DC });
  assert.equal(same.dc().queue.length, 1);
  const other = match({ id: 'M2', store: memoryStore({ ...m.store.data }), integration: DC });
  assert.equal(other.dc().queue.length, 0);
  for (const bad of ['5', '{"v":1,"matchId":"M1","adapters":{"dartcounter":{"matchId":"M1","queue":[null,1,{"kind":"turn"}],"done":7,"conflict":null}}}', '{"v":1,"adapters":[]}', '{"v":9}']) {
    const x = match({ store: memoryStore({ transfer: bad }), integration: DC });
    x.turn('S20 S20 S20');
    assert.equal(x.dc().card().head.big, '60', bad);
  }
});

test('Verbindung dauerhaft weg: DartKamm spielt ein ganzes Leg zu Ende', async () => {
  const m = match({ integration: API, startScore: 101 });
  m.link.receiver = new Receiver(['Anna', 'Ben'], 101);
  m.link.up = false;
  m.turn('T20 S1 S0'.replace('S0', '0')); m.turn('S1 S1 S1'); m.dart('D20');
  assert.equal(m.game.state.finished, true);
  assert.equal(m.link.sent.length, 0);
  m.link.connect(); await settle();
  assert.deepEqual(m.link.receiver.scores(1), [0, 98]);
});

// ------------------------------------------------------------------ Spiel mit Eintrag-Hilfe gegen eine nachgebaute Zähl-App

/** TESTDOUBLE: eine einfache Zähl-App, in die der Spieler tippt. Kennt nur, was eingegeben wurde. */
class Counter {
  constructor(n, start) { this.start = start; this.players = Array(n).fill(0).map(() => []); }
  rest(i) { return this.start - this.players[i].reduce((a, b) => a + b, 0); }
}
test('Zufallsspiele mit Eintrag-Hilfe: Wer der Karte folgt, hat dort denselben Stand – auch nach Tippfehlern', () => {
  let typos = 0, seen = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    let x = seed * 104729;
    const r = () => { x = (x * 1664525 + 1013904223) >>> 0; return x / 2 ** 32; };
    const m = match({ integration: DC, startScore: 301, id: `C${seed}` });
    const app = new Counter(2, 301);
    const follow = () => {
      for (let guard = 0; m.dc().queue.length && guard < 20; guard++) {
        const e = m.dc().head, h = m.dc().card().head, i = e.payload.player.id, list = app.players[i];
        if (h.kind === 'revoke') list.pop();
        else if (h.kind === 'correct') list[list.length - 1] = Number(h.big);
        else list.push(Number(h.big));
        if (r() < 0.12 && !e.payload.checkout) { list[list.length - 1] += 3; typos++; }
        const shown = app.rest(i);
        if (shown < 0) { list.pop(); continue; }
        if (m.dc().report(shown) === 'conflict') {
          seen.add(m.dc().conflict.code);
          if (r() < 0.4 && m.dc().canAdopt()) { m.dc().resolve('adopt'); }
          else { list[list.length - 1] = (list.length && list.at(-1)) + shown - m.dc().conflict.expected; m.dc().resolve('fixed'); }
        }
      }
    };
    for (let k = 0; k < 200 && !m.game.state.finished; k++) {
      if (m.game.state.turn.complete) { follow(); m.next(); continue; }
      if (r() < 0.02 && m.game.state.turn.darts.length) { m.undo(); continue; }
      const p = m.game.state.players[m.game.state.current].score;
      m.dart(p <= 40 && p % 2 === 0 ? `D${p / 2}` : `${'STD'[Math.floor(r() * 2)]}${1 + Math.floor(r() * 20)}`);
    }
    follow();
    m.scores().forEach((s, i) => assert.equal(app.rest(i), s, `Spiel ${seed}, Spieler ${i}`));
  }
  assert.ok(typos > 20 && seen.size >= 1, `${typos} Tippfehler, ${[...seen]}`);
});
