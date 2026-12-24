import test from 'node:test';
import assert from 'node:assert/strict';
import { CommitManager } from '../js/commit.js';

function setup(delay = 5000) {
  let t = 0;
  const timers = [];
  const fake = {
    setTimeout: (fn, ms) => { const h = { fn, at: t + ms, done: false }; timers.push(h); return h; },
    clearTimeout: (h) => { if (h) h.done = true; },
  };
  const tick = (ms) => {
    t += ms;
    for (const h of [...timers].sort((a, b) => a.at - b.at)) if (!h.done && h.at <= t) { h.done = true; h.fn(); }
  };
  const events = [];
  let advanced = 0;
  const cm = new CommitManager({ getDelayMs: () => delay, emit: (type, p) => events.push([type, p]), onAdvance: () => advanced++, now: () => t, timers: fake });
  return { cm, tick, events, adv: () => advanced, types: () => events.map((e) => e[0]) };
}
const view = (o = {}) => ({ key: 'g:1', signature: 'T20,T20,T20', complete: true, hasUnknown: false, mine: true, dartKeys: ['a', 'b', 'c'], payload: { score: 180 }, ...o });

test('Dart wird erst nach 5 s bestätigt, Korrektur startet neu', () => {
  const { cm, tick, types } = setup();
  let val = 'T20';
  cm.dartValue('a', () => ({ segment: val }));
  tick(3000);
  assert.deepEqual(types(), []);
  val = 'S20';
  assert.equal(cm.dartChanged('a', () => ({ segment: val })), false);
  tick(3000);
  assert.deepEqual(types(), [], 'Neustart nach Korrektur');
  tick(2100);
  assert.deepEqual(types(), ['dart_confirmed']);
  assert.equal(cm.dartChanged('a', () => ({})), true, 'nach Bestätigung → dart_corrected nötig');
});

test('Aufnahme: Wartezeit, Korrektur, dann Wertung und Weiter nach dem Ziehen', () => {
  const { cm, tick, types, adv } = setup();
  assert.equal(cm.update(view()), 'started');
  tick(4000);
  assert.equal(cm.update(view({ signature: 'T20,T20,S20', payload: { score: 140 } })), 'restarted');
  tick(4000);
  assert.ok(!types().includes('turn_completed'));
  assert.equal(cm.requestAdvance(view({ signature: 'T20,T20,S20', payload: { score: 140 } })), 'running');
  tick(1100);
  assert.deepEqual(types(), ['turn_completed']);
  assert.equal(adv(), 1);
});

test('Ziehen nach Ablauf schaltet sofort weiter; ohne Wartezeit sofort gewertet', () => {
  const a = setup();
  a.cm.update(view()); a.tick(5000);
  assert.equal(a.cm.requestAdvance(view()), 'advanced');
  assert.equal(a.adv(), 1);
  const b = setup(0);
  assert.equal(b.cm.update(view()), 'committed');
  assert.deepEqual(b.types(), ['turn_completed']);
});

test('Nicht erkannter Dart: niemals werten, auch nicht über „Jetzt werten“', () => {
  const { cm, tick, types, adv } = setup();
  const v = view({ hasUnknown: true });
  assert.equal(cm.update(v), 'idle');
  assert.equal(cm.requestAdvance(v), 'blocked');
  assert.equal(cm.commitNow(v), false);
  tick(20000);
  assert.deepEqual(types(), []);
  assert.equal(adv(), 0);
});

test('Anhalten und „Jetzt werten“; weniger als 3 Darts beim Ziehen', () => {
  const { cm, tick, types, adv } = setup();
  cm.update(view()); cm.pause(); tick(60000);
  assert.deepEqual(types(), []);
  cm.commitNow(view());
  assert.deepEqual(types(), ['turn_completed']);
  const two = view({ key: 'g:2', complete: false, signature: 'S1,S1' });
  assert.equal(cm.update(two), 'idle');
  assert.equal(cm.requestAdvance(two), 'started');
  tick(5000);
  assert.equal(adv(), 1);
  assert.equal(types().filter((t) => t === 'turn_completed').length, 2);
});

test('Erneute Wertung nach späterer Korrektur ist als korrigiert markiert, Leg-Ereignis nur einmal', () => {
  const { cm, events } = setup(0);
  cm.update(view({ extra: [['leg_completed', {}]] }));
  cm.update(view({ signature: 'x', extra: [['leg_completed', {}]] }));
  assert.deepEqual(events.map((e) => e[0]), ['turn_completed', 'leg_completed', 'turn_completed']);
  assert.equal(events[2][1].corrected, true);
});

test('Gezogen während ein Dart unbekannt ist: nach dem Eintragen werten und weiter', () => {
  const { cm, tick, types, adv } = setup();
  const unk = view({ hasUnknown: true, signature: 'T20,?,T20' });
  assert.equal(cm.update(unk), 'idle');
  assert.equal(cm.requestAdvance(unk), 'blocked');
  tick(10000);
  assert.equal(adv(), 0);
  assert.equal(cm.update(view({ signature: 'T20,T20,T20' })), 'started');
  tick(5000);
  assert.deepEqual(types(), ['turn_completed']);
  assert.equal(adv(), 1);
});

test('„Weiter“-Wunsch springt nie in die nächste Aufnahme über', () => {
  const { cm, tick, adv } = setup();
  const unk = view({ key: 'g:1', hasUnknown: true });
  cm.requestAdvance(unk);                     // gezogen, Dart 2 unbekannt → wartet
  // Spieler schaltet anders weiter (z. B. Gegner-Sync); neue Aufnahme beginnt
  const next = view({ key: 'g:2', complete: false, signature: 'S1' });
  assert.equal(cm.update(next), 'idle', 'kein Countdown für die neue, unvollständige Aufnahme');
  tick(10000);
  assert.equal(adv(), 0);
});

test('Nach der Wertung in ein Leg-Ende korrigiert: Leg und Spiel werden noch gemeldet, aber nur einmal', () => {
  const { cm, events } = setup(0);
  cm.update(view({ signature: 'T20,T20,S20' }));                       // zuerst normal gewertet
  const won = view({ signature: 'T20,T20,D20|checkout', extra: [['leg_completed', { n: 1 }], ['match_completed', { n: 1 }]] });
  cm.update(won);                                                       // Korrektur: es war doch das Doppel
  assert.deepEqual(events.map((e) => e[0]), ['turn_completed', 'turn_completed', 'leg_completed', 'match_completed']);
  assert.equal(events[1][1].corrected, true);
  cm.update({ ...won, signature: 'T20,S20,D20|checkout' });             // weitere Korrektur: nicht noch einmal melden
  assert.deepEqual(events.map((e) => e[0]).slice(4), ['turn_completed']);
});

test('flush: laufende oder angehaltene Korrekturzeit wird sofort gewertet, danach kommt nichts mehr nach', () => {
  const { cm, tick, events, types, adv } = setup();
  assert.equal(cm.flush(), false, 'ohne laufende Korrekturzeit nichts zu tun');
  const won = view({ extra: [['match_completed', { winner: 'Anna' }]] });
  cm.update(won);
  assert.equal(cm.flush(), true);
  assert.deepEqual(types(), ['turn_completed', 'match_completed']);
  tick(20000);
  assert.equal(events.length, 2, 'der alte Zeitgeber meldet nicht noch einmal');
  cm.update(view({ key: 'g:2', signature: 'S1,S1,S1' }));
  cm.pause();
  assert.equal(cm.flush(), true, 'auch eine angehaltene Aufnahme geht nicht verloren');
  assert.equal(types().at(-1), 'turn_completed');
  assert.equal(adv(), 0, 'flush schaltet nicht weiter – das Spiel wird gerade ersetzt');
});

test('flush wertet den letzten Stand der Aufnahme und nie einen unbekannten Dart', () => {
  const { cm, events, tick } = setup();
  cm.update(view({ signature: 'T20,T20,S20', payload: { score: 140 } }));
  cm.update(view({ signature: 'T20,T20,T20', payload: { score: 180 } }));
  cm.flush();
  assert.deepEqual(events.map((e) => e[1].score), [180]);
  cm.update(view({ key: 'g:2', hasUnknown: true, signature: '?,T20,T20' }));
  assert.equal(cm.flush(), false);
  tick(20000);
  assert.equal(events.length, 1);
});

test('Zurückgenommene Aufnahme: gilt nicht mehr als gewertet und wird beim nächsten Mal wieder gemeldet – samt Leg-Ende', () => {
  const { cm, types } = setup(0);
  const v = view({ extra: [['leg_completed', {}]] });
  cm.update(v);
  assert.equal(cm.revoke('g:1'), true);
  assert.equal(cm.revoke('g:1'), false, 'nur einmal');
  assert.equal(cm.isCommitted(v), false);
  cm.update(v);
  assert.deepEqual(types(), ['turn_completed', 'leg_completed', 'turn_completed', 'leg_completed']);
});

test('Aufnahme wieder offen (dritter Dart zurückgenommen): kein Werten und kein Weiter nach der Wartezeit', () => {
  const { cm, tick, types, adv } = setup();
  cm.update(view()); cm.requestAdvance(view());
  tick(2000);
  cm.dropAdvance();
  assert.equal(cm.update(view({ signature: 'T20,T20', complete: false, dartKeys: ['a', 'b'] })), 'cancelled');
  tick(20000);
  assert.deepEqual(types(), []);
  assert.equal(adv(), 0);
  // neu eingetragen: läuft wieder normal
  cm.update(view({ signature: 'T20,T20,S5' })); cm.requestAdvance(view({ signature: 'T20,T20,S5' }));
  tick(5000);
  assert.deepEqual(types(), ['turn_completed']);
  assert.equal(adv(), 1);
});
