// Adapter-Schicht: Bestätigung, Wiederholung, Duplikate, falsches Spiel, Abgleich, ehrliche „nicht verfügbar“-Adapter.
// TESTDOUBLE: „fakeTransport“ und „fakeTimers“ existieren nur hier im Test – keine echte Verbindung.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DartKammApiAdapter, DartCounterAdapter, DartsScorer180Adapter, InternalScoringAdapter, adapterFor } from '../js/integrations.js';

function fakeTimers() {
  let t = 0, id = 0;
  const q = new Map();
  return {
    setTimeout(fn, ms) { q.set(++id, { at: t + ms, fn }); return id; },
    clearTimeout(i) { q.delete(i); },
    advance(ms) { t += ms; for (const [i, e] of [...q].sort((a, b) => a[1].at - b[1].at)) if (e.at <= t) { q.delete(i); e.fn(); } },
    now: () => t,
  };
}
function fakeTransport({ connected = true } = {}) {
  const sent = [];
  let n = 0;
  return {
    sent,
    connectedFlag: connected,
    configured: () => true,
    connected() { return this.connectedFlag; },
    send(type, payload) { const msg = { eventId: `e${++n}`, type, payload, matchId: 'M1', attempt: 1 }; sent.push({ ...msg }); return msg; },
    resend(msg, attempt) { sent.push({ ...msg, attempt }); },
  };
}
const state = { matchId: 'M1', players: [{ name: 'Anna', score: 441 }, { name: 'Ben', score: 501 }] };
const mk = (o = {}) => { const timers = fakeTimers(); const transport = fakeTransport(o); const a = new DartKammApiAdapter({ transport, timers, now: timers.now, getState: () => state }); return { a, timers, transport }; };

test('Erfolg nur nach Bestätigung des Empfängers – vorher „Warte auf Bestätigung“', () => {
  const { a } = mk();
  assert.equal(a.status().text, 'Bitte Spiel verbinden');
  const r = a.submitTurn({ score: 60 });
  assert.equal(r.accepted, false);
  assert.match(a.status().text, /Warte auf Bestätigung/);
  a.onAck({ eventId: r.eventId, status: 'accepted', matchId: 'M1' });
  assert.equal(a.status().text, 'Punkteübertragung erfolgreich');
  assert.equal(a.status().state, 'ok');
});

test('Ohne Bestätigung: kontrollierte Wiederholungen mit derselben eventId, dann „fehlgeschlagen“', () => {
  const { a, timers, transport } = mk();
  const { eventId } = a.submitTurn({ score: 100 });
  timers.advance(4000); timers.advance(3000); timers.advance(8000); timers.advance(15000);
  const copies = transport.sent.filter((m) => m.eventId === eventId);
  assert.deepEqual(copies.map((m) => m.attempt), [1, 2, 3, 4]);
  assert.equal(a.status().text, 'Punkteübertragung fehlgeschlagen');
  assert.match(a.status().detail, /nicht bestätigt/);
  timers.advance(60000);
  assert.equal(transport.sent.filter((m) => m.eventId === eventId).length, 4, 'keine endlosen Wiederholungen');
  // späte Bestätigung zählt trotzdem
  a.onAck({ eventId, status: 'accepted' });
  assert.equal(a.status().state, 'ok');
});

test('Doppelte Bestätigung ändert nichts; Bestätigung für anderes Spiel wird abgelehnt', () => {
  const { a } = mk();
  const { eventId } = a.submitTurn({ score: 45 });
  a.onAck({ eventId, status: 'accepted' });
  a.onAck({ eventId, status: 'rejected', reason: 'zu spät' });
  assert.equal(a.status().state, 'ok');
  const second = a.submitTurn({ score: 26 });
  a.onAck({ eventId: second.eventId, status: 'accepted', matchId: 'ANDERES' });
  assert.equal(a.status().text, 'Punkteübertragung fehlgeschlagen');
  assert.match(a.status().detail, /anderen Spiel/);
  assert.equal(a.onAck({ eventId: 'unbekannt', status: 'accepted' }), false);
});

test('„Eingetragen“ ist kein Erfolg: Empfänger kann die Annahme in der Ziel-App nicht bestätigen', () => {
  const { a } = mk();
  const { eventId } = a.submitTurn({ score: 81 });
  a.onAck({ eventId, status: 'entered' });
  assert.equal(a.status().state, 'warn');
  assert.match(a.status().text, /bestätigt nicht/);
});

test('Abweichung: Übertragung angehalten, Konflikt angezeigt, nachvollziehbar aufgelöst', () => {
  const logs = [];
  const timers = fakeTimers(); const transport = fakeTransport();
  const a = new DartKammApiAdapter({ transport, timers, now: timers.now, getState: () => state, log: (l) => logs.push(l) });
  // gleiche Stände, andere Reihenfolge → kein Konflikt
  assert.equal(a.onExternalState({ matchId: 'M1', players: [{ name: 'Ben', score: 501 }, { name: 'anna', score: 441 }] }), null);
  const c = a.onExternalState({ matchId: 'M1', players: [{ name: 'Anna', score: 381 }, { name: 'Ben', score: 501 }] });
  assert.match(c.text, /Anna: DartKamm 441, Empfänger 381/);
  assert.equal(a.status().state, 'error');
  const before = transport.sent.length;
  const r = a.submitTurn({ score: 60 });
  assert.equal(r.held, true);
  assert.equal(transport.sent.length, before, 'während des Konflikts wird nichts gesendet');
  a.resolve('resend');
  assert.equal(transport.sent.at(-1).type, 'score_resync');
  assert.equal(transport.sent.length, before + 1, 'der Stand enthält die zurückgehaltene Aufnahme schon – nicht doppelt senden');
  // „Geprüft – DartKamm stimmt“: zurückgehaltene Aufnahmen nachsenden
  a.onExternalState({ matchId: 'M1', players: [{ name: 'Anna', score: 381 }, { name: 'Ben', score: 501 }] });
  a.submitTurn({ score: 45 });
  a.resolve('accept');
  assert.equal(transport.sent.at(-1).type, 'turn_completed');
  assert.equal(transport.sent.at(-1).payload.score, 45);
  assert.ok(logs.some((l) => /Abweichung erkannt/.test(l)) && logs.some((l) => /aufgelöst/.test(l)));
});

test('Spiel verbinden: nur das laufende Spiel', () => {
  const { a } = mk();
  assert.equal(a.linkMatch('FALSCH'), false);
  assert.equal(a.linkMatch('M1'), true);
  assert.match(a.status().text, /noch keine Aufnahme/);
});

test('DartCounter / Darts Scorer 180: ehrlich „nicht verfügbar“, nie ein Schein-Erfolg', () => {
  for (const ad of [new DartCounterAdapter(), new DartsScorer180Adapter(), adapterFor('dartcounter'), adapterFor('dartsscorer180')]) {
    assert.equal(ad.status().state, 'unavailable');
    assert.match(ad.status().text, /keine offizielle Schnittstelle/);
    assert.equal(ad.submitTurn({ score: 180 }).accepted, false);
  }
  assert.equal(new InternalScoringAdapter().submitTurn({}).accepted, true);
  assert.equal(adapterFor('irgendwas').id, 'internal');
});

test('Neues Spiel: alter Erfolg zählt nicht – wieder „Bitte Spiel verbinden“', () => {
  const timers = fakeTimers(); const transport = fakeTransport();
  let cur = { ...state };
  const a = new DartKammApiAdapter({ transport, timers, now: timers.now, getState: () => cur });
  const { eventId } = a.submitTurn({ score: 60 });
  a.onAck({ eventId, status: 'accepted', matchId: 'M1' });
  assert.equal(a.status().state, 'ok');
  cur = { ...state, matchId: 'M2' }; // neues Spiel
  assert.equal(a.status().text, 'Bitte Spiel verbinden');
  a.linkMatch('M2');
  assert.match(a.status().text, /noch keine Aufnahme/);
});

test('Neues Spiel während einer Abweichung: alte Aufnahmen landen nicht im neuen Spiel', () => {
  const timers = fakeTimers(); const transport = fakeTransport();
  let cur = { ...state };
  const a = new DartKammApiAdapter({ transport, timers, now: timers.now, getState: () => cur });
  a.onExternalState({ matchId: 'M1', players: [{ name: 'Anna', score: 1 }, { name: 'Ben', score: 501 }] });
  a.submitTurn({ score: 60 }); // zurückgehalten
  cur = { ...state, matchId: 'M2' };
  assert.equal(a.status().text, 'Bitte Spiel verbinden', 'die alte Abweichung ist erledigt');
  assert.equal(a.conflict, null);
  assert.equal(a.submitTurn({ score: 7 }).pending, true, 'das neue Spiel wird sofort übertragen');
  assert.equal(a.resolve('accept'), false);
  assert.deepEqual(transport.sent.map((m) => m.payload.score), [7]);
});

test('Ziel gewechselt: der alte Adapter sendet nichts mehr nach', () => {
  const { a, timers, transport } = mk();
  a.submitTurn({ score: 60 });
  a.dispose();
  timers.advance(60000);
  assert.equal(transport.sent.length, 1);
});

test('Abgleich: laufende und noch unbestätigte Aufnahmen sind keine Abweichung', () => {
  const timers = fakeTimers(); const transport = fakeTransport();
  const live = { matchId: 'M1', players: [{ name: 'Anna', score: 381 }, { name: 'Ben', score: 501 }] }; // Anna wirft gerade, 60 sind schon weg
  const a = new DartKammApiAdapter({ transport, timers, now: timers.now, getState: () => live, getSettled: () => state });
  const ext = (score) => a.onExternalState({ matchId: 'M1', players: [{ name: 'Anna', score }, { name: 'Ben', score: 501 }] });
  assert.equal(ext(441), null, 'Empfänger kennt nur fertige Aufnahmen');
  assert.equal(ext(381), null, 'Empfänger zählt Dart für Dart mit');
  const { eventId } = a.submitTurn({ score: 60 });
  assert.equal(ext(501), null, 'Aufnahme noch unterwegs');
  a.onAck({ eventId, status: 'accepted', matchId: 'M1' });
  assert.match(ext(501).text, /Anna: DartKamm 441, Empfänger 501/);
  a.resolve('resend');
  assert.deepEqual(transport.sent.at(-1).payload.state, state, 'neu gesendet wird der Stand ohne die laufende Aufnahme');
});
