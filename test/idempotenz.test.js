// Spiellogik: derselbe Dart (gleiche Kennung) zählt nie zweimal – in X01, Around the Clock und Cricket.
// Schnelle, verschiedene Darts zählen alle. Mehr als 3 Darts pro Aufnahme werden abgewiesen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../js/atc.js';
import { parseSegment } from '../js/board.js';
import { isRepeatedNext } from '../js/game.js';

const seg = (n) => parseSegment(n);
const P = ['Anna', 'Ben'];

for (const config of [{ mode: 'x01', startScore: 501, players: P }, { mode: 'atc', players: P }, { mode: 'cricket', players: P }]) {
  test(`${config.mode}: dieselbe Dart-Kennung zweimal → einmal gezählt`, () => {
    const g = createGame(config);
    const first = config.mode === 'atc' ? seg('S1') : seg('T20');
    assert.equal(g.dart(first, { rid: 'r1', source: 'camera' }), true);
    const after1 = JSON.stringify(g.summary());
    assert.equal(g.dart(first, { rid: 'r1', source: 'camera' }), false, 'Wiederholung abgewiesen');
    assert.equal(JSON.stringify(g.summary()), after1, 'Stand unverändert');
    assert.equal(g.state.turn.darts.length, 1);
    // unsicherer Dart mit derselben Kennung ebenso
    assert.equal(g.unknownDart({ rid: 'r1' }), false);
    assert.equal(g.state.turn.darts.length, 1);
  });

  test(`${config.mode}: drei verschiedene schnelle Darts zählen alle, der vierte nicht`, () => {
    const g = createGame(config);
    const d = config.mode === 'atc' ? ['S1', 'S2', 'S3', 'S4'] : ['S5', 'S1', 'S20', 'S20'];
    d.slice(0, 3).forEach((n, i) => assert.equal(g.dart(seg(n), { rid: `x${i}` }), true));
    assert.equal(g.state.turn.darts.length, 3);
    assert.equal(g.dart(seg(d[3]), { rid: 'x3' }), false, 'vierter Dart in derselben Aufnahme abgewiesen');
    assert.equal(g.state.turn.darts.length, 3);
  });

  test(`${config.mode}: Spielstand aus der Aktionsliste wiederhergestellt bleibt idempotent`, () => {
    const g = createGame(config);
    g.dart(config.mode === 'atc' ? seg('S1') : seg('T20'), { rid: 'k1' });
    const copy = createGame(g.config, g.actions);
    assert.equal(copy.dart(seg('T20'), { rid: 'k1' }), false, 'nach Neuladen bekannt');
    assert.equal(JSON.stringify(copy.summary()), JSON.stringify(g.summary()));
  });
}

test('„Weiter“ doppelt (zwei Quellen fast gleichzeitig) wird erkannt – absichtliche Null-Aufnahme bleibt möglich', () => {
  const t = 1_000_000;
  assert.equal(isRepeatedNext(t, t + 200, 0), true, 'zweites Weiter nach 0,2 s auf leere Aufnahme = Doppelung');
  assert.equal(isRepeatedNext(t, t + 1499, 0), true);
  assert.equal(isRepeatedNext(t, t + 1600, 0), false, 'später: absichtlich leere Aufnahme');
  assert.equal(isRepeatedNext(t, t + 200, 1), false, 'neue Aufnahme hat schon einen Dart → echtes Weiter');
  assert.equal(isRepeatedNext(t, t + 200, 0, true), false, 'Leg vorbei: Weiter startet das nächste Leg');
  assert.equal(isRepeatedNext(undefined, t, 0), false);
  assert.equal(isRepeatedNext(t, t + 3900, 0, false, true), true, 'App hat selbst weitergeschaltet: „Weiter“ aus Gewohnheit überspringt niemanden');
  assert.equal(isRepeatedNext(t, t + 4100, 0, false, true), false);
  assert.equal(isRepeatedNext(t, t + 200, 1, false, true), false);
  assert.equal(isRepeatedNext(t, t + 200, 0, true, true), false);
  // Spiellogik selbst: leere Aufnahme mit „Weiter“ ist erlaubt (0 Punkte) – die Sperre sitzt davor in der App
  const g = createGame({ mode: 'x01', startScore: 501, players: P });
  ['T20', 'T20', 'T20'].forEach((n, i) => g.dart(seg(n), { rid: `a${i}` }));
  g.next();
  assert.equal(g.state.current, 1);
});
