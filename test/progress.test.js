import test from 'node:test';
import assert from 'node:assert/strict';
import { METRICS, seriesFor, availableMetrics, movingAverage, compareFirstLast, niceTicks, yDomain, tickDecimals, fmtMetric, metricById } from '../js/progress.js';
import { PlayerStore } from '../js/players.js';
import { X01Game, checkoutRoute } from '../js/game.js';
import { createGame } from '../js/atc.js';
import { parseSegment } from '../js/board.js';
import { sanitizeData } from '../js/backup.js';

const entry = (date, mode, players, extra = {}) => ({ id: `m-${date}-${mode}`, date, mode, players, ...extra });

test('seriesFor: nur der Spieler, nur passende Modi, älteste zuerst', () => {
  const history = [ // neueste zuerst, wie im PlayerStore
    entry('2026-03-03T10:00:00Z', 'x01', [{ profileId: 'a', average: 60, first9: 70, darts: 30, checkoutPct: 25 }, { profileId: 'b', average: 40, darts: 33 }]),
    entry('2026-03-02T10:00:00Z', 'cotrain', [{ profileId: 'a', result: 45 }]),
    entry('2026-03-01T10:00:00Z', 'x01', [{ profileId: 'a', average: 50, first9: 55, darts: 36, checkoutPct: null }]),
    entry('2026-02-28T10:00:00Z', 'x01', [{ profileId: 'a', average: 0, darts: 0 }]), // abgebrochen/leer → nicht zählen
    entry('2026-02-27T10:00:00Z', 'highscore', [{ profileId: 'a', result: 600 }], { hsRounds: 10 }),
    entry('2026-02-26T10:00:00Z', 'atc', [{ profileId: 'a', hitRate: 33.3 }]),
    { id: 'kaputt', date: 'x', players: null },
  ];
  assert.deepEqual(seriesFor(history, 'a', 'x01avg').map((p) => p.value), [50, 60]);
  assert.deepEqual(seriesFor(history, 'b', 'x01avg').map((p) => p.value), [40]);
  assert.deepEqual(seriesFor(history, 'a', 'x01co').map((p) => p.value), [25], 'Spiele ohne Checkout-Versuch fehlen');
  assert.deepEqual(seriesFor(history, 'a', 'cotrain').map((p) => p.value), [45]);
  assert.deepEqual(seriesFor(history, 'a', 'highscore').map((p) => p.value), [60], 'Ø je Aufnahme');
  assert.deepEqual(seriesFor(history, 'a', 'atc').map((p) => p.value), [33.3]);
  assert.deepEqual(seriesFor(history, 'a', 'gibtsnicht'), []);
  assert.deepEqual(seriesFor(history, null, 'x01avg'), []);
  assert.deepEqual(availableMetrics(history, 'a').map((x) => [x.metric.id, x.count]),
    [['x01avg', 2], ['x01first9', 2], ['x01co', 1], ['cotrain', 1], ['atc', 1], ['highscore', 1]], 'feste Reihenfolge wie METRICS');
  assert.deepEqual(availableMetrics(history, 'zzz'), []);
  assert.deepEqual(availableMetrics([], 'a'), []);
});

test('seriesFor: gleiches Datum behält die Spielreihenfolge', () => {
  const t = '2026-03-01T10:00:00Z';
  const h = [entry(t, 'x01', [{ profileId: 'a', average: 3, darts: 9 }]), entry(t, 'x01', [{ profileId: 'a', average: 2, darts: 9 }]), entry(t, 'x01', [{ profileId: 'a', average: 1, darts: 9 }])];
  assert.deepEqual(seriesFor(h, 'a', 'x01avg').map((p) => p.value), [1, 2, 3]);
});

test('movingAverage, compareFirstLast', () => {
  assert.deepEqual(movingAverage([], 5), []);
  assert.deepEqual(movingAverage([10], 5), [10]);
  assert.deepEqual(movingAverage([1, 2, 3, 4, 5, 6, 7], 5), [1, 1.5, 2, 2.5, 3, 4, 5]);
  assert.equal(compareFirstLast([5]), null);
  assert.deepEqual(compareFirstLast([1, 3]), { n: 1, first: 1, last: 3, delta: 2 });
  const v = Array.from({ length: 30 }, (_, i) => i);
  const c = compareFirstLast(v, 10);
  assert.equal(c.n, 10);
  assert.equal(c.first, 4.5);
  assert.equal(c.last, 24.5);
  assert.equal(c.delta, 20);
  assert.equal(compareFirstLast([1, 2, 3, 4, 5], 10).n, 2, 'ohne Überschneidung');
});

test('Achsen: schöne Werte, Quoten in 0–100, Einzelwert', () => {
  assert.deepEqual(niceTicks(0, 100, 4), { min: 0, max: 100, ticks: [0, 25, 50, 75, 100] });
  const a = yDomain([41.2, 63.8], metricById('x01avg'));
  assert.ok(a.min <= 41.2 && a.max >= 63.8 && a.ticks.length >= 3 && a.ticks.length <= 7, JSON.stringify(a));
  const q = yDomain([2, 99], metricById('cotrain'));
  assert.ok(q.min >= 0 && q.max <= 100, JSON.stringify(q));
  const one = yDomain([50], metricById('x01avg'));
  assert.ok(one.min < 50 && one.max > 50);
  const neg = yDomain([-30, 120], metricById('bobs27'));
  assert.ok(neg.min <= -30 && neg.max >= 120);
  const zero = yDomain([0, 0], metricById('bobs27'));
  assert.ok(zero.min <= 0 && zero.max > 0);
  assert.deepEqual(niceTicks(NaN, 1), { min: 0, max: 1, ticks: [0, 1] });
});

test('fmtMetric: mit Punkt wie überall in der App, mit Einheit', () => {
  assert.equal(fmtMetric(45.25, metricById('cotrain')), '45.3 %');
  assert.equal(fmtMetric(2.5, metricById('cricket')), '2.50');
  assert.equal(fmtMetric(121, metricById('c121')), '121');
  assert.equal(fmtMetric(null, metricById('c121')), '–');
  assert.equal(new Set(METRICS.map((m) => m.id)).size, METRICS.length);
});

test('Ende zu Ende: Spiele aufzeichnen → Verlauf → Kennzahlen (X01 + Checkout-Trainer), auch nach Sicherung', () => {
  let saved = null;
  const ps = new PlayerStore({ load: () => null, save: (d) => { saved = d; } });
  const a = ps.create('Anna');
  // X01 101: T20 S1 D20
  const g = new X01Game({ startScore: 101, players: ['Anna'] });
  for (const s of ['T20', 'S1', 'D20']) g.dart(parseSegment(s));
  assert.ok(ps.recordMatch(g, [{ profileId: a.id }]));
  // Checkout-Trainer: 2 Finishes, das erste geschafft (Weg aus checkoutRoute), das zweite verfehlt
  const ct = createGame({ mode: 'cotrain', ctRange: 'low', ctRounds: 2, ctVisits: 1, players: ['Anna'] });
  const first = ct.state.players[0].target;
  for (const s of checkoutRoute(first, 3, 'double')) ct.dart(parseSegment(s));
  ct.next();
  for (let k = 0; k < 3; k++) ct.dart(parseSegment('MISS'));
  ct.next();
  assert.ok(ct.state.finished);
  assert.ok(ps.recordMatch(ct, [{ profileId: a.id }]));
  const h = ps.history[0];
  assert.equal(h.mode, 'cotrain');
  assert.equal(h.ctRange, 'low');
  assert.equal(h.ctRounds, 2);
  assert.equal(h.players[0].result, 50);
  assert.equal(h.players[0].attempts, 2);
  assert.ok(h.players[0].dartsPerCheckout >= 1);
  assert.deepEqual(seriesFor(ps.history, a.id, 'cotrain').map((p) => p.value), [50]);
  assert.deepEqual(seriesFor(ps.history, a.id, 'x01avg').map((p) => p.value), [101]);
  assert.match(ps.summary(a.id).trainingLine, /Checkout-Trainer \(beste Quote %\): 1 Spiel · Bestwert 50/, 'allein gespielt: kein Sieg');
  // Sicherung: Felder bleiben erhalten, Unsinn fällt weg
  const back = sanitizeData({ players: { ...saved, history: [...saved.history, { ...h, id: 'x2', ctRange: '<b>', players: [{ ...h.players[0], attempts: 'viele' }] }] } }).data.players;
  const c = back.history.find((x) => x.id === h.id);
  assert.equal(c.ctRange, 'low');
  assert.equal(c.ctRounds, 2);
  assert.equal(c.players[0].attempts, 2);
  const bad = back.history.find((x) => x.id === 'x2');
  assert.equal(bad.ctRange, undefined);
  assert.equal(bad.players[0].attempts, null);
});

test('Verlauf hält bis zu 1000 Spiele', () => {
  const ps = new PlayerStore({ load: () => null, save: () => {} });
  const a = ps.create('Ben');
  for (let k = 0; k < 1005; k++) {
    const g = new X01Game({ startScore: 2, players: ['Ben'], id: `g${k}` });
    g.dart(parseSegment('D1'));
    ps.recordMatch(g, [{ profileId: a.id }]);
  }
  assert.equal(ps.history.length, 1000);
  assert.equal(seriesFor(ps.history, a.id, 'x01avg').length, 1000);
});

test('Achsenbeschriftung zeigt jeden Wert genau (0,25 nicht als „0,3“, keine doppelten Werte)', () => {
  assert.equal(tickDecimals([0, 25, 50]), 0);
  assert.equal(tickDecimals([0, 0.5, 1]), 1);
  assert.equal(tickDecimals([2, 2.25, 2.5]), 2);
  for (const values of [[2.02, 2.11], [2.1, 2.9], [0.4, 1.3], [41.2, 41.3], [5], [27, -30, 400]]) {
    const { ticks } = yDomain(values, metricById('cricket'));
    const labels = ticks.map((v) => fmtMetric(v, { decimals: tickDecimals(ticks) }));
    assert.equal(new Set(labels).size, labels.length, labels.join(' '));
    labels.forEach((l, i) => assert.ok(Math.abs(Number(l.replace(',', '.')) - ticks[i]) < 1e-9, `${l} statt ${ticks[i]}`));
  }
});
