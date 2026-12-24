// Lücken, die eine Gegenprobe gezeigt hat (kleine Fehler absichtlich eingebaut, kein Test schlug an): Grenzwerte und Randfälle.
import test from 'node:test';
import assert from 'node:assert/strict';
import { X01Game } from '../js/game.js';
import { CommitManager } from '../js/commit.js';
import { parseSegment, RADII } from '../js/board.js';
import { createGame } from '../js/atc.js';
import { liveAverages, dartsNeeded } from '../js/average.js';
import { BullOff } from '../js/bulloff.js';
import { fuseDetections } from '../js/fusion.js';
import { BACKUP_FORMAT, mergeData, parseBackup } from '../js/backup.js';
import { describeTraining, trainingLobbyKey } from '../js/training.js';
import { MeasureLog, wireRuleReport } from '../js/measure.js';
import { PlayerStore } from '../js/players.js';

const wirf = (g, ...darts) => darts.forEach((d) => (d === '>' ? g.next() : d === '?' ? g.unknownDart({ guesses: ['T20'] }) : g.dart(parseSegment(d))));

test('Grenzwerte: genau 140 und genau 100 zählen in der Statistik, 139 und 99 nicht', () => {
  const g = new X01Game({ startScore: 1001, players: ['A'] });
  wirf(g, 'T20', 'T20', 'S20', '>', 'T20', 'T19', 'D11', '>'); // 140, 139
  assert.deepEqual([g.playerStats(0).s140, g.playerStats(0).s100, g.playerStats(0).s180], [1, 2, 0]);
  wirf(g, 'T20', 'S20', 'S20', '>', 'T20', 'S20', 'S19', '>', 'T20', 'T20', 'T20', '>'); // 100, 99, 180
  assert.deepEqual([g.playerStats(0).s140, g.playerStats(0).s100, g.playerStats(0).s180], [2, 4, 1]);
  assert.equal(g.playerStats(0).darts, 15);
});

test('Nach drei Darts ist die Aufnahme voll – auch mit nicht erkanntem Dart und vor dem Double-In', () => {
  for (const [cfg, darts] of [[{}, ['?', 'S20', 'S5']], [{}, ['S20', 'S5', '?']], [{}, ['?', '?', '?']], [{ inMode: 'double' }, ['S20', 'S5', 'S1']]]) {
    const g = new X01Game({ startScore: 501, players: ['A', 'B'], ...cfg });
    wirf(g, ...darts.slice(0, 2)); assert.equal(g.canThrow(), true, `${darts}: nach zwei Darts`);
    wirf(g, darts[2]); assert.equal(g.canThrow(), false, `${darts}: nach drei Darts`); assert.equal(g.state.players[0].darts, 3);
    assert.equal(g.dart(parseSegment('S20')), false); assert.equal(g.state.turn.darts.length, 3);
  }
});

test('Rückgabewerte: Korrigieren, Bestätigen und Rückgängig melden, ob etwas geschehen ist', () => {
  const g = new X01Game({ startScore: 501, players: ['A'] });
  assert.equal(g.undo(), false, 'nichts zum Zurücknehmen');
  assert.equal(g.correct(2, parseSegment('T20')), false, 'kein Dart an dieser Stelle');
  g.dart(parseSegment('S20')); assert.equal(g.correct(0, parseSegment('T20')), true); assert.equal(g.state.players[0].score, 441);
  assert.equal(g.correct(1, parseSegment('S5'), null, 'r1'), true, 'fehlender Dart wird nachgetragen'); assert.equal(g.dartAction(1).rid, 'r1');
  assert.equal(g.undo(), true); assert.equal(g.state.turn.darts.length, 1);
});

test('Beginner: kleine, zu große und fehlende Angaben ergeben immer einen gültigen Spieler', () => {
  for (const [erster, soll] of [[0, 0], [1, 1], [2, 2], [3, 2], [99, 2], [-1, 0], [undefined, 0]]) assert.equal(new X01Game({ startScore: 501, players: ['A', 'B', 'C'], firstPlayer: erster }).state.current, soll, String(erster));
});

test('Mindestzahl Darts beim Checkout: 40 mit einem, 100 mit zwei, 170 mit drei, 169 gar nicht', () => {
  const darts = (rest) => { const g = new X01Game({ startScore: rest, players: ['A'], outMode: 'double' }); return [1, 2, 3].map((d) => g.total(rest, { checkoutDarts: d }) && (() => { const ok = g.state.finished; g.undo(); return ok; })()); };
  assert.deepEqual(darts(40), [true, true, true]);
  assert.equal(darts(170)[2], true);
  const g = new X01Game({ startScore: 169, players: ['A'], outMode: 'double' }); g.total(169); assert.equal(g.state.finished, false, '169 ist nicht auszumachen');
});

// ---- Korrekturfenster
function fenster(delay = 5000) {
  let t = 0; const timers = []; const ev = []; let weiter = 0;
  const cm = new CommitManager({ getDelayMs: () => delay, emit: (type, p) => ev.push([type, p]), onAdvance: () => weiter++, now: () => t, timers: { setTimeout: (fn, ms) => { const h = { fn, at: t + ms }; timers.push(h); return h; }, clearTimeout: (h) => { if (h) h.weg = true; } } });
  return { cm, ev, weiter: () => weiter, zeit: (ms) => { t += ms; for (const h of [...timers]) if (!h.weg && h.at <= t) { h.weg = true; h.fn(); } } };
}
const sicht = (o = {}) => ({ key: 'g:1', signature: 'a', complete: true, hasUnknown: false, mine: true, dartKeys: [], payload: { score: 60 }, ...o });

test('Korrekturfenster: Restzeit zählt herunter, wird nie negativ und bleibt angehalten stehen', () => {
  const f = fenster(); assert.equal(f.cm.countdownState(), null); f.cm.update(sicht());
  assert.equal(f.cm.countdownState().remainingMs, 5000); f.zeit(2000); assert.equal(f.cm.countdownState().remainingMs, 3000);
  f.cm.pause(); assert.deepEqual([f.cm.countdownState().paused, f.cm.countdownState().remainingMs], [true, 5000]);
  f.zeit(60000); assert.equal(f.ev.length, 0, 'angehalten: nichts wird gewertet');
  assert.equal(f.cm.commitNow(sicht(), { advance: false }), true); assert.equal(f.ev.length, 1); assert.equal(f.weiter(), 0);
});

test('Korrekturfenster: gewertet wird der neueste Stand derselben Aufnahme, nie der einer anderen', () => {
  const f = fenster(); f.cm.update(sicht());
  f.cm.setLatestView(sicht({ payload: { score: 60, neu: true } })); f.cm.setLatestView(sicht({ key: 'g:2', payload: { score: 999 } })); f.cm.setLatestView(sicht({ signature: 'b', payload: { score: 998 } }));
  f.zeit(5000); assert.deepEqual(f.ev.map((e) => e[1]), [{ score: 60, neu: true, corrected: false }]);
});

test('Korrekturfenster: Aufnahme verlassen wertet genau einmal, mit unbekanntem Dart gar nicht', () => {
  const f = fenster(); f.cm.update(sicht()); f.cm.turnLeft(sicht()); assert.equal(f.ev.length, 1); assert.equal(f.cm.countdownState(), null);
  f.cm.turnLeft(sicht()); f.zeit(10000); assert.equal(f.ev.length, 1);
  f.cm.turnLeft(sicht({ key: 'g:2', hasUnknown: true })); assert.equal(f.ev.length, 1);
  f.cm.update(sicht({ key: 'g:3' })); f.cm.turnLeft(sicht()); assert.equal(f.cm.countdownState()?.key, 'g:3', 'schon gewertete alte Aufnahme: das Fenster der neuen läuft weiter');
});

test('Korrekturfenster: „Weiter“ mit unbekanntem Dart ist blockiert, läuft schon → kein Neustart', () => {
  const f = fenster(); assert.equal(f.cm.update(sicht({ hasUnknown: true })), 'idle'); assert.equal(f.cm.requestAdvance(sicht({ hasUnknown: true })), 'blocked'); assert.equal(f.cm.update(sicht({ hasUnknown: true })), 'blocked');
  assert.equal(f.cm.update(sicht()), 'started'); f.zeit(3000); assert.equal(f.cm.requestAdvance(sicht()), 'running'); assert.equal(f.cm.countdownState().remainingMs, 2000);
  assert.equal(f.cm.requestAdvance(sicht({ signature: 'b' })), 'restarted'); f.zeit(5000); assert.equal(f.weiter(), 1);
});

// ---- Mehrere Kameras, Messprotokoll, Profile
test('Zwei gleich starke Kamera-Gruppen mit verschiedenen Feldern: nie „sicher“, auch weit weg vom Draht', () => {
  // Achse a läuft durch die Mitte von S20 und S1; b trifft sie in S20, c in S1. Beide Felder sind für sich eindeutig.
  const det = (camId, x, y, tx, ty) => ({ camId, tip: { x, y }, tail: { x: tx, y: ty }, confidence: 0.8, errMm: 0.8 });
  const r = fuseDetections([det('a', 15, -127, 215, -103), det('b', -10, -150, -10, -300), det('c', 40, -150, 40, -300)]);
  assert.equal(r.uncertain, true, JSON.stringify(r)); assert.equal(r.method, 'best');
  const nur = fuseDetections([det('a', 15, -127, 215, -103), det('b', -10, -150, -10, -300)]);
  assert.notEqual(nur.method, 'average');
});

test('Messprotokoll: Zurücknehmen trifft nur den einen Eintrag; Abpraller, Median und Grenzen der Auswertung', () => {
  const m = new MeasureLog({ load: () => null, save: () => {} }); m.setActive(true, 'Raum A'); m.setActive(true); assert.equal(m.label, 'Raum A');
  for (const [rid, name] of [['a', 'S20'], ['b', 'S5'], ['c', 'S1']]) m.missed(rid, parseSegment(name), null, 1);
  m.deleted('b'); assert.deepEqual(m.records.map((x) => x.rid), ['a', 'c']);
  const erkannt = (rid, extra) => m.detection(rid, { segment: parseSegment('S20'), point: { x: 0, y: -130 }, confidence: 0.9, errMm: 1, ...extra });
  erkannt('d', { setup: 10, latencyMs: 100 }); erkannt('e', { setup: 2, latencyMs: 300 }); erkannt('f', { setup: 2, latencyMs: -5 }); erkannt('g', { latencyMs: 99999 }); m.bounced('g');
  const g = m.stats().gesamt; assert.deepEqual([g.erkannt, g.nichtErkannt, g.abpraller, g.fehlalarme, g.medianLatenzMs], [3, 2, 1, 0, 200]);
  assert.deepEqual(Object.keys(m.stats()), ['gesamt', '1 Kamera', '2 Kameras', '10 Kameras']);
  assert.equal(new MeasureLog({ load: () => ({ records: [], label: 'Keller', active: true }), save: () => {} }).label, 'Keller');
});

test('Drahtregel: lockerer erst ab genau 150 geprüften Darts, davon 30 nahe am Draht, und ohne einen einzigen falschen', () => {
  const dart = (margin, falsch) => ({ kind: 'detected', outcome: falsch ? 'corrected' : 'ok', margin, errMm: 1, reasons: [], predicted: { name: 'S20' }, final: { name: falsch ? 'S5' : 'S20' } });
  const regeln = wireRuleReport([dart(50)]).rules.map((r) => r.id); const locker = regeln.find((x) => x !== 'streng');
  const knapp = Array.from({ length: 400 }, (_, i) => i / 100).find((mg) => { const r = wireRuleReport([dart(mg)]).rules.find((x) => x.id === locker); return r.neu === 1; }); // Abstand, den nur die lockere Regel zählt
  const bericht = (weit, nah, falsch = 0) => wireRuleReport([...Array(weit).fill(dart(50)), ...Array(nah - falsch).fill(dart(knapp)), ...Array(falsch).fill(dart(knapp, true))]);
  const ok = (b) => b.rules.find((x) => x.id === locker).ok;
  assert.equal(ok(bericht(120, 30)), true); assert.equal(ok(bericht(119, 30)), false); assert.equal(ok(bericht(121, 29)), false); assert.equal(ok(bericht(200, 60, 1)), false);
  assert.match(bericht(119, 30).why, /zu wenige/i); assert.doesNotMatch(bericht(120, 30).why, /Noch zu wenige/);
});

test('Profile: jede Spielart zählt ihre eigenen Spiele, Bestwerte steigen nur', () => {
  const st = new PlayerStore({ load: () => null, save: () => {} }); const a = st.create('Anna'), b = st.create('Ben'); const paar = [{ profileId: a.id }, { profileId: b.id }];
  const x01 = (darts) => { const g = new X01Game({ startScore: 101, players: ['Anna', 'Ben'] }); wirf(g, ...darts); assert.ok(g.state.finished); st.recordMatch(g, paar); };
  x01(['T20', 'S1', 'D20']); x01(['S20', 'S20', 'S20', '>', 'S1', '>', 'S1', 'D20']);
  const s = () => st.summary(a.id); assert.deepEqual([s().matches, s().x01Matches, s().wins, s().bestAverage], [2, 2, 2, 101]); assert.equal(st.summary(b.id).wins, 0);
  const sieg = (g) => { let i = 0; while (!g.state.finished && i++ < 400) { if (!g.canThrow()) { g.next(); continue; } const n = g.config.mode === 'cricket' ? [20, 19, 18, 17, 16, 15, 25].find((x) => (g.state.players[0].marks?.[x] || 0) < 3) : g.targetOf(0); if (g.state.current === 0) g.dart(parseSegment(n === 25 ? '25' : `S${n}`)); else g.next(); } return g.state.finished; };
  const cricket = createGame({ mode: 'cricket', players: ['Anna', 'Ben'] }); assert.ok(sieg(cricket)); st.recordMatch(cricket, paar); assert.deepEqual([s().cricketMatches, s().cricketWins, s().x01Matches, s().matches], [1, 1, 2, 3]);
  const atc = createGame({ mode: 'atc', players: ['Anna', 'Ben'] }); assert.ok(sieg(atc)); st.recordMatch(atc, paar); assert.deepEqual([s().atcMatches, s().atcWins, st.summary(b.id).atcWins, s().matches], [1, 1, 0, 4]);
  const high = (darts) => { const g = createGame({ mode: 'highscore', hsRounds: 1, players: ['Anna'] }); wirf(g, ...darts); if (!g.state.finished) g.next(); assert.ok(g.state.finished); st.recordMatch(g, [{ profileId: a.id }]); };
  high(['T20', 'T20', 'T20']); high(['S1', 'S1', 'S1']); assert.equal(s().training.highscore.best, 180); assert.equal(s().training.highscore.matches, 2);
  assert.equal(st.rename('gibt-es-nicht', 'X'), false); assert.equal(st.remove(b.id), true); assert.equal(st.remove(b.id), false);
});

// ---- Spielregeln je Variante
test('Around the Clock: Any, nur Doubles, nur Triples – was zählt, was nicht', () => {
  const zählt = (atcHit, ziel, dart) => { const g = createGame({ mode: 'atc', atcHit, atcBull: true, players: ['A'] }); return g.isHit({ number: Number(dart.replace(/\D/g, '')), multiplier: dart[0] === 'T' ? 3 : dart[0] === 'D' ? 2 : 1 }, ziel); };
  assert.deepEqual(['S5', 'D5', 'T5'].map((d) => zählt('any', 5, d)), [true, true, true]);
  assert.deepEqual(['S5', 'D5', 'T5'].map((d) => zählt('double', 5, d)), [false, true, false]);
  assert.deepEqual(['S5', 'D5', 'T5'].map((d) => zählt('triple', 5, d)), [false, false, true]);
  assert.deepEqual(['S25', 'D25'].map((d) => zählt('any', 25, d)), [true, true]);
  for (const art of ['double', 'triple']) assert.deepEqual(['S25', 'D25'].map((d) => zählt(art, 25, d)), [false, true], art);
  assert.equal(zählt('any', 5, 'S6'), false);
});

test('Around the Clock und Cricket: drei Darts je Aufnahme, auch mit nicht erkanntem; Zählung und Legs stimmen', () => {
  for (const mode of ['atc', 'cricket']) for (const darts of [['S5', 'S4', 'S3'], ['?', 'S4', 'S3'], ['S5', 'S4', '?']]) {
    const g = createGame({ mode, players: ['A', 'B'] }); wirf(g, ...darts.slice(0, 2)); assert.equal(g.canThrow(), true); wirf(g, darts[2]); assert.equal(g.canThrow(), false, `${mode} ${darts}`);
    assert.equal(g.state.players[0].darts, 3); g.next(); assert.equal(g.state.current, darts.includes('?') ? 0 : 1, 'mit nicht erkanntem Dart geht es nicht weiter');
  }
  const g = createGame({ mode: 'atc', legsToWin: 2, players: ['A', 'B'] }); const leg = (fehl) => { let n = 0, i = 0; while (!g.state.legOver && i++ < 200) { if (!g.canThrow()) { g.next(); continue; } if (g.state.current === 1) { g.next(); continue; } wirf(g, n++ < fehl ? 'S25' : `S${g.targetOf(0)}`); } };
  leg(0); assert.deepEqual([g.playerStats(0).bestLeg, g.playerStats(0).hits, g.playerStats(0).darts], [20, 20, 20]); g.next(); assert.equal(g.state.current, 1, 'im zweiten Leg beginnt der andere');
  leg(4); assert.deepEqual([g.playerStats(0).bestLeg, g.playerStats(0).legs, g.state.finished], [20, 2, true]);
});

test('Cricket: genau fünf und neun Marks, Beginner wechselt je Leg, bestes Leg ist das kürzeste', () => {
  const g = createGame({ mode: 'cricket', legsToWin: 2, players: ['A', 'B'] });
  wirf(g, 'T20', 'D20', 'S1', '>', 'S1', '>', 'T19', 'S19', 'S1', '>', 'S1', '>', 'T18', 'T17', 'T16', '>'); const st = g.playerStats(0);
  assert.deepEqual([st.fiveMarks, st.nineMarks, st.bestTurnMarks, st.marks], [2, 1, 9, 18]);
  const fertig = () => { let i = 0; while (!g.state.legOver && i++ < 200) { if (!g.canThrow()) { g.next(); continue; } if (g.state.current === 1) { wirf(g, 'S1', '>'); continue; } const n = g.openNumbers(0)[0]; wirf(g, n === 25 ? '50' : `T${n}`); } };
  fertig(); const erstes = g.playerStats(0).bestLeg; g.next(); assert.equal(g.state.current, 1); fertig(); assert.ok(g.state.finished); assert.equal(g.playerStats(0).bestLeg, Math.min(erstes, 8)); assert.ok(erstes > 8);
});

test('Ausbullen: knapp bleibt knapp – beide Messfehler zählen zusammen; Grenze zwischen 50 und 25', () => {
  const runde = (...w) => { const b = new BullOff(w.map((_, i) => ({ name: `S${i}` }))); for (const [x, errMm] of w) b.record({ point: { x, y: 0 }, errMm }); return b; };
  assert.equal(runde([30, 2], [34, 2]).result.decided, false, '4 mm Abstand bei ±2 und ±2 mm'); assert.equal(runde([30, 2], [34.6, 2]).result.decided, true); assert.equal(runde([30, 0], [30.5, 0]).result.decided, false); assert.equal(runde([30, 0], [30.6, 0]).result.decided, true);
  const klar = runde([40, 1], [20, 1]).result; assert.deepEqual([klar.winner, klar.margin], [1, 20]);
  assert.equal(runde([RADII.bull, 0], [RADII.bull + 1, 0]).result.decided, true, '50 gegen 25'); assert.equal(runde([RADII.bull + 0.1, 0], [RADII.outerBull, 0]).result.decided, false, 'beide 25'); assert.equal(runde([RADII.bull, 0], [1, 0]).result.decided, false, 'beide 50');
  const b = runde([30, 2], [34, 2]); assert.equal(b.round, 1); assert.equal(b.rethrow(), true); assert.equal(b.round, 2); assert.equal(b.rethrow(), false); assert.equal(b.undo(), false, 'noch nichts geworfen');
  b.record({ point: { x: 5, y: 0 } }); assert.equal(b.undo(), true); assert.equal(b.current, 1, 'umgekehrte Reihenfolge');
});

test('121: Darts je Versuch, Reihenfolge am Ende, Korrektur trifft den richtigen Dart', () => {
  const g = createGame({ mode: 'c121', coStart: 121, players: ['A'] });
  wirf(g, 'T20', 'S20', 'S1'); assert.equal(g.state.players[0].score, 40); assert.equal(g.correct(1, parseSegment('T20')), true); assert.equal(g.state.turn.bust, true, '121 − 120 = 1 ist überworfen');
  assert.equal(g.state.turn.darts.length, 2, 'danach gibt es keinen dritten Dart'); assert.equal(g.correct(1, parseSegment('T17')), true); assert.equal(g.state.players[0].score, 10); wirf(g, 'S1', '>');
  const a = g.state.players[0]; assert.equal(a.darts, 3);
  const h = createGame({ mode: 'c121', coStart: 121, players: ['A'] }); wirf(h, 'T20', 'T11', 'D14', '>'); assert.deepEqual(h.state.players[0].attempts, [{ target: 121, ok: true, darts: 3 }]);
  wirf(h, ...Array(3).fill(['S1', 'S1', 'S1', '>']).flat()); assert.deepEqual(h.state.players[0].attempts.slice(1).map((x) => [x.ok, x.darts]), [[false, 9]]);
});

test('Schnitt-Rechner: laufende Aufnahme zählt einmal, nach dem Verbuchen nicht doppelt', () => {
  const g = new X01Game({ startScore: 501, players: ['A', 'B'] }); wirf(g, 'T20', 'T20');
  assert.deepEqual([liveAverages(g, 0).darts, liveAverages(g, 0).points, liveAverages(g, 0).match, liveAverages(g, 0).projectedTurns], [2, 120, 180, 3]); assert.equal(liveAverages(g, 1).darts, 0); assert.equal(liveAverages(g, 1).projectedTurns, null);
  wirf(g, 'S20', '>'); assert.deepEqual([liveAverages(g, 0).darts, liveAverages(g, 0).points], [3, 140]); wirf(g, 'S5'); assert.equal(liveAverages(g, 0).darts, 3);
  assert.equal(dartsNeeded(60, 0), null); assert.equal(dartsNeeded(501, 60), 26);
});

test('Summen-Eingabe ohne Angabe der Darts: kürzester Weg wird angenommen; Sätze werden gezählt', () => {
  for (const [rest, darts] of [[40, 1], [100, 2], [170, 3]]) { const g = new X01Game({ startScore: rest, players: ['A'] }); assert.equal(g.minCheckoutDarts(), darts); assert.equal(g.total(rest), true); assert.deepEqual([g.state.finished, g.state.players[0].darts], [true, darts]); }
  assert.equal(new X01Game({ startScore: 169, players: ['A'] }).minCheckoutDarts(), null);
  const g = new X01Game({ startScore: 101, legsToWin: 1, setsToWin: 3, players: ['A'] }); const nr = []; for (let i = 0; i < 3; i++) { wirf(g, 'T20', 'S1', 'D20'); nr.push(g.summary().setNo ?? g.state.setNo); g.next(); } assert.deepEqual(nr, [1, 2, 3]); assert.equal(g.state.finished, true);
});

test('121: Rangfolge am Ende – mehr geschaffte Ziele, dann höchstes Ziel, dann weniger Darts', () => {
  const g121 = ['T20', 'T11', 'D14'], g122 = ['T18', 'T18', 'D7'], g140 = ['T20', 'T20', 'D10'], leer = ['S1', 'S1', 'S1'];
  const spiel = (coStart, ...spieler) => { const g = createGame({ mode: 'c121', coStart, coRounds: spieler[0].length, coVisits: 1, players: spieler.map((_, i) => `S${i}`) }); for (let r = 0; r < spieler[0].length; r++) for (const sp of spieler) wirf(g, ...sp[r], '>'); assert.equal(g.state.finished, true); return g; };
  const mehr = spiel(121, [g121, leer, leer], [g121, g122, leer]); assert.deepEqual([mehr.state.players.map((p) => p.successes), mehr.state.winner, !!mehr.state.tie], [[1, 2], 1, false]);
  const gleich = spiel(140, [g140], [g140]); assert.deepEqual([gleich.state.winner, gleich.state.tie], [0, true]);
  const darts = spiel(40, [['S20', 'D10']], [['D20']]); assert.deepEqual([darts.state.players.map((p) => p.darts), darts.state.winner], [[2, 1], 1], 'gleich viele Ziele: weniger Darts');
});

test('Sicherung laden: falsche Dateien werden verständlich abgelehnt, Namensdoppel bekommen einen eigenen Namen', () => {
  const gut = { format: BACKUP_FORMAT, data: {} }; assert.ok(parseBackup(JSON.stringify(gut)));
  for (const b of [null, 5, [], { ...gut, format: 'x' }, { ...gut, data: null }, { ...gut, data: [] }, { ...gut, data: 'x' }, { data: {} }]) assert.throws(() => parseBackup(JSON.stringify(b)), /keine DartKamm-Sicherung/, JSON.stringify(b));
  assert.throws(() => parseBackup('kein json'), /kein JSON/);
  const p = (id, name) => ({ id, name, stats: {} }); const spiel = (id, date) => ({ id, date, players: [] });
  const r = mergeData({ players: { players: [p('1', 'Anna'), p('2', 'Anna (Import)')], history: [spiel('a', '2026-01-02')] } }, { players: { players: [p('3', 'ANNA'), p('4', 'Ben'), p('5', 'Anna'), p('1', 'Anders')], history: [spiel('a', '2026-01-02'), spiel('b', '2026-01-03')] } }).players;
  assert.deepEqual(r.players.map((x) => x.name), ['Anna', 'Anna (Import)', 'ANNA (Import 2)', 'Ben', 'Anna (Import 3)']); assert.deepEqual(r.history.map((x) => x.id), ['b', 'a']);
  assert.deepEqual(mergeData({}, { players: { players: [p('9', 'Solo')], history: [] } }).players.players.map((x) => x.name), ['Solo']);
});

test('Profile: „Rückgängig“ nach Spielende nimmt nur das letzte Spiel heraus', () => {
  const st = new PlayerStore({ load: () => null, save: () => {} }); const a = st.create('Anna'); const spiel = (cfg = {}) => { const g = new X01Game({ startScore: 101, players: ['Anna'], ...cfg }); wirf(g, 'T20', 'S1', 'D20'); st.recordMatch(g, [{ profileId: a.id }]); return g.config.id; };
  const eins = spiel(), zwei = spiel(); assert.equal(st.unrecordMatch(zwei), true); assert.deepEqual(st.history.map((h) => h.id), [eins]); assert.equal(st.summary(a.id).matches, 1); assert.equal(st.history[0].setsToWin, undefined);
});

test('Sicherung: jedes Spiel im Verlauf kommt unverändert zurück – alle Spielarten und Varianten', () => {
  const st = new PlayerStore({ load: () => null, save: () => {} }); const a = st.create('Anna'), b = st.create('Ben');
  const varianten = [
    { startScore: 101, outMode: 'single', legsToWin: 2, setsToWin: 2 }, { startScore: 101, inMode: 'double' }, { mode: 'atc', atcHit: 'double', atcBull: true, atcJump: true }, { mode: 'cricket', cricketVariant: 'cutthroat' }, { mode: 'cricket', cricketVariant: 'standard' },
    { mode: 'c121', coStart: 60, coRounds: 2, coVisits: 1, coFail: 'reset' }, { mode: 'bobs27', bobsBull: false, bobsMinus: true }, { mode: 'shanghai', shRounds: 20, shWin: false }, { mode: 'halveit' }, { mode: 'highscore', hsRounds: 2 }, { mode: 'cotrain', ctRange: 'low', ctRounds: 2, ctVisits: 1 },
  ];
  for (const v of varianten) {
    const g = createGame({ mode: 'x01', ...v, players: ['Anna', 'Ben'] }); let i = 0;
    while (!g.state.finished && i++ < 4000) {
      if (!g.canThrow()) { g.next(); continue; }
      const t = g.targetOf?.(), rest = g.state.players[g.state.current].score, m = g.config.mode;
      wirf(g, m === 'cricket' ? (g.openNumbers()[0] === 25 ? '50' : g.openNumbers()[0] ? `T${g.openNumbers()[0]}` : 'T20') : m === 'atc' ? (t === 25 ? '50' : `D${t}`) : t?.n ? (t.n === 25 ? '50' : `D${t.n}`) : t ? 'T16' : g.config.inMode === 'double' && rest > 40 ? 'D20' : rest > 40 ? 'S20' : rest % 2 ? 'S1' : `D${rest / 2}`);
    }
    assert.ok(g.state.finished, JSON.stringify(v)); st.recordMatch(g, [{ profileId: a.id }, { profileId: b.id }]);
  }
  const vorher = JSON.parse(JSON.stringify({ players: st.players, history: st.history })); assert.equal(vorher.history.length, varianten.length);
  const { backup, summary } = parseBackup(JSON.stringify({ format: BACKUP_FORMAT, data: { players: vorher } })); assert.equal(summary.skipped, 0);
  const ohneLeer = (x) => (Array.isArray(x) ? x.map(ohneLeer) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).filter(([, w]) => w !== undefined && w !== null && w !== false && !(Array.isArray(w) && !w.length)).map(([k, w]) => [k, ohneLeer(w)])) : x);
  vorher.history.forEach((h, k) => assert.deepEqual(ohneLeer(JSON.parse(JSON.stringify(backup.data.players.history[k]))), ohneLeer(h), h.mode));
  assert.deepEqual(ohneLeer(JSON.parse(JSON.stringify(backup.data.players.players))), ohneLeer(vorher.players));
});

test('Korrekturfenster: Anhalten, Verlassen und Stoppen treffen nur die richtige Aufnahme', () => {
  let t = 0; const uhr = { list: [], setTimeout(f, ms) { this.list.push({ f, at: t + ms }); return this.list.length; }, clearTimeout(id) { if (id) this.list[id - 1] = null; } };
  const lauf = (ms) => { t += ms; uhr.list.forEach((x, i) => { if (x && x.at <= t) { uhr.list[i] = null; x.f(); } }); };
  const gewertet = []; const cm = new CommitManager({ getDelayMs: () => 5000, now: () => t, timers: uhr, emit: (art) => gewertet.push(art) });
  const v = (key) => ({ key, complete: true, hasUnknown: false, signature: `${key}-60`, dartKeys: [], darts: [] });
  cm.startCountdown(v('a')); cm.stopCountdown('b'); assert.ok(cm.countdown, 'fremder Schlüssel stoppt nichts'); cm.stopCountdown('a'); assert.equal(cm.countdown, null);
  cm.startCountdown(v('c')); cm.pause(); assert.equal(cm.countdown.paused, true); lauf(60000); assert.deepEqual(gewertet, [], 'angehalten wird nicht gewertet'); cm.pause(); assert.equal(cm.countdown.paused, true);
  cm.stopCountdown(); cm.pause(); assert.equal(cm.countdown, null);
});

test('Trainingsspiele: Texte, Lobby-Schlüssel und Anzeige', () => {
  assert.equal(describeTraining({ mode: 'highscore' }), 'Highscore (10 Aufnahmen)'); assert.equal(describeTraining({ mode: 'highscore', hsRounds: 5 }), 'Highscore (5 Aufnahmen)'); assert.equal(describeTraining({ mode: 'halveit' }), 'Halve-It'); assert.ok(describeTraining({ mode: 'c121', coStart: 121 }).includes('121')); assert.equal(describeTraining({ mode: 'x01' }), '');
  assert.deepEqual([{ mode: 'highscore' }, { mode: 'highscore', hsRounds: 5 }, { mode: 'bobs27' }, { mode: 'bobs27', bobsBull: false, bobsMinus: true }, { mode: 'shanghai', shRounds: 20, shWin: true }, { mode: 'c121', coVisits: 2 }, { mode: 'x01' }].map(trainingLobbyKey), ['hs-10', 'hs-5', 'b27-b', 'b27-m', 'sh-20-w', 'c121-121-10-2-s', null]);
  const g = createGame({ mode: 'c121', coStart: 121, coRounds: 2, coVisits: 2, players: ['A'] }); const zeile = () => [g.chips(0)[1], g.chips(0)[3], g.turnInfo(g.summary()).label];
  assert.deepEqual(zeile(), ['Versuch 1/2', 'Darts übrig 6', 'Aufnahme 1/2']); wirf(g, 'S1', 'S1', 'S1', '>'); assert.deepEqual(zeile(), ['Versuch 1/2', 'Darts übrig 3', 'Aufnahme 2/2']); wirf(g, '>'); assert.deepEqual(zeile(), ['Versuch 2/2', 'Darts übrig 6', 'Aufnahme 1/2']); wirf(g, '>', '>'); assert.equal(g.chips(0)[1], 'Versuch 2/2'); assert.equal(g.state.finished, true);
  const h = createGame({ mode: 'highscore', hsRounds: 3, players: ['A'] }); wirf(h, 'T20', '>'); assert.equal(h.playerStats(0).rounds, 1); assert.deepEqual(h.state.turns[0].darts, ['T20', 'Miss', 'Miss']); assert.deepEqual([h.state.turns[0].dartsUsed, h.state.turns[0].total], [3, false]); assert.equal(h.total(100), true); wirf(h, '>'); assert.equal(h.state.turns[1].total, true);
  const c = createGame({ mode: 'cricket', players: ['A', 'B'] }); wirf(c, 'T20', '>', 'T20', 'T19', 'T18', '>'); assert.deepEqual(c.state.turns.map((x) => [x.darts, x.dartsUsed]), [[['T20', 'Miss', 'Miss'], 3], [['T20', 'T19', 'T18'], 3]]);
});
