// Die zehn Störfälle aus dem Auftrag und vollständige simulierte Spiele gegen einen Empfänger, der SELBST mitzählt.
// Echte Teile: Spiel-Engine, Korrekturfenster, Übertragungskern. TESTDOUBLES: Verbindung, Empfänger, Uhr (helpers/uebertragung.js).
// Das prüft DartKamms Seite. Ob DartCounter oder Darts Scorer sich so verhalten, prüft es NICHT.
import test from 'node:test';
import assert from 'node:assert/strict';
import { match, Receiver, Link, fakeTimers, settle } from './helpers/uebertragung.js';
import { FusionCollector } from '../js/fusion.js';
import { turnPayload } from '../js/integration/turn.js';
import { gameFromJSON } from '../js/atc.js';

const setup = (o = {}) => {
  const m = match(o);
  m.rx = new Receiver(m.game.config.players, m.game.config.startScore);
  m.link.receiver = m.rx;
  m.same = (leg = 1) => assert.deepEqual(m.rx.scores(leg), m.scores(), 'Empfänger und DartKamm haben denselben Stand');
  return m;
};

// ------------------------------------------------------------------ zehn Störfälle

test('1 · Internet bricht mitten in der Aufnahme ab: es geht weiter, danach kommt alles in der richtigen Reihenfolge an', async () => {
  const m = setup();
  m.turn('T20 T20 T20'); await settle();
  m.dart('T19');
  m.link.down();
  m.dart('T19'); m.dart('T19'); m.next();          // Ben fertig, ohne Verbindung
  m.turn('S20 S20 S20'); m.turn('S1 S1 S1');
  assert.deepEqual(m.scores(), [261, 327], 'DartKamm zählt ohne Verbindung normal weiter');
  assert.match(m.manager.status().text, /nicht verbunden.*3 Aufnahmen warten/);
  assert.equal(m.link.turns().length, 1, 'ohne Verbindung wird nichts ins Leere gesendet');
  m.link.connect(); await settle();
  assert.deepEqual(m.link.turns().map((x) => x.payload.score), [180, 171, 60, 3]);
  assert.equal(m.api().queue.length, 0);
  assert.equal(m.manager.status().state, 'ok');
  m.same();
});

test('2 · Empfänger trennt sich nach dem Empfang, die Bestätigung geht verloren: gleiche Kennung, nur einmal gezählt', async () => {
  const m = setup();
  m.link.loseAck = true;
  m.turn('T20 T20 T20'); await settle();
  assert.equal(m.rx.applied, 1);
  m.link.down();
  m.link.loseAck = false;
  m.link.connect(); await settle();
  const t = m.link.turns();
  assert.equal(t.length, 2);
  assert.equal(t[0].eventId, t[1].eventId, 'dieselbe Kennung');
  assert.equal(m.rx.applied, 1, 'beim Empfänger nur einmal gezählt');
  m.same();
});

test('3 · Dieselbe Aufnahme kommt doppelt an: zählt einmal, die zweite Bestätigung ändert nichts', async () => {
  const m = setup();
  const once = m.link.carry.bind(m.link);
  m.link.carry = (x) => { once(x); once(x); }; // Netz verdoppelt jede Nachricht
  m.turn('T20 S5 S1'); m.turn('S20 S20 S20'); await settle();
  assert.equal(m.rx.applied, 2);
  assert.equal(m.manager.status().state, 'ok');
  m.same();
});

test('4 · Späte Bestätigung – auch nach „fehlgeschlagen“ – wird angenommen und die Schlange läuft weiter', async () => {
  const m = setup();
  m.link.ackDelay = 5000; // später als die Wartezeit von 4 s
  m.turn('T20 T20 T20'); await settle();
  m.timers.advance(4500);
  assert.equal(m.link.turns().at(-1).attempt, 2);
  m.timers.advance(1000); // die erste Antwort kommt jetzt
  assert.equal(m.manager.status().state, 'ok');
  assert.equal(m.rx.applied, 1);
  // ganz ohne Antwort: begrenzte Wiederholungen, dann Fehler, dann doch noch eine Antwort
  m.rx.mute = true;
  m.turn('S20 S20 S20'); await settle();
  m.turn('S5 S5 S5'); await settle();
  m.timers.advance(5 * 60000);
  assert.equal(m.link.turns().filter((x) => x.payload.score === 60).length, 4, '1 Versuch + 3 Wiederholungen, nicht endlos');
  assert.match(m.manager.status().text, /fehlgeschlagen/);
  assert.ok(!m.link.turns().some((x) => x.payload.score === 15), 'die nächste Aufnahme überholt nie');
  m.rx.mute = false; m.link.ackDelay = 0;
  m.manager.onAck({ eventId: m.api().head.msg.eventId, status: 'accepted' }); await settle();
  assert.equal(m.api().queue.length, 0);
  m.same();
});

test('5 · Derselbe Dart in mehreren Kamerabildern: ein Dart im Spiel, eine Aufnahme beim Empfänger', async () => {
  const m = setup();
  let t = 100000, darts = 0;
  const fusion = new FusionCollector({ expectedCams: () => 2, now: () => t, onResult: (res) => { darts++; m.dart('T20', { rid: `r${darts}`, source: 'camera', point: res.point }); } });
  const det = (camId, id, ms) => ({ camId, id, tip: { x: 0, y: -103 }, tail: { x: 5, y: -43 }, confidence: 0.9, errMm: 0.8, detectedAt: 100000 + ms });
  fusion.add(det('a', 'a1', 0)); fusion.add(det('b', 'b1', 40)); // beide Kameras sehen den Pfeil
  t += 300; fusion.add(det('a', 'a1', 0));                        // dieselbe Meldung noch einmal
  fusion.flush(); fusion.clear();
  // dieselbe Dart-Kennung ein zweites Mal
  const n = m.game.state.turn.darts.length;
  assert.equal(n, 1, `ein Pfeil im Board = ein Dart (${n})`);
  const rid = m.game.state.turn.darts[0].rid;
  m.dart('T20', { rid });
  assert.equal(m.game.state.turn.darts.length, 1, 'gleiche Kennung wird nie zweimal gezählt');
  m.dart('S5'); m.dart('S1'); m.next(); await settle();
  assert.equal(m.link.turns().length, 1);
  m.same();
});

test('6 · Die andere App schaltet auf den falschen Spieler: Abweichung erkannt, angehalten, aufgelöst', async () => {
  const m = setup({ integration: { dartkamm_api: { on: true }, dartcounter: { on: true } } });
  m.turn('T20 T20 T20'); await settle(); m.dc().confirm();
  // Empfänger bucht Bens Aufnahme auf Anna
  m.turn('S20 S20 S20'); await settle();
  const c = m.manager.onExternalState({ matchId: 'M1', players: [{ name: 'Anna', score: 261 }, { name: 'Ben', score: 501 }] });
  assert.match(c.text, /Anna: DartKamm 321, Empfänger 261 · Ben: DartKamm 441, Empfänger 501/);
  const n = m.link.turns().length;
  m.turn('S1 S1 S1'); await settle();
  assert.equal(m.link.turns().length, n, 'bis zur Entscheidung wird nichts gesendet');
  m.api().resolve('resend'); await settle();
  m.same();
  // Eintrag-Hilfe: dort steht für Ben der Stand von Anna
  assert.equal(m.dc().report(318), 'conflict');
  assert.equal(m.dc().conflict.code, 'player');
  assert.equal(m.dc().confirm(), false, 'kein „eingetragen“, solange der Stand abweicht');
});

test('7 · Die andere App wertet „überworfen“ falsch: benannt, angehalten, berichtigt', async () => {
  const m = setup({ startScore: 40, integration: { dartcounter: { on: true } } });
  m.turn('S20 S1 T20'); // 40-20-1 = 19, dann -60 → überworfen
  assert.deepEqual(m.scores(), [40, 40]);
  assert.equal(m.dc().card().head.big, '0', 'eingetragen wird 0');
  assert.match(m.dc().card().head.label, /überworfen/);
  assert.equal(m.dc().report(19), 'conflict');
  assert.equal(m.dc().conflict.code, 'bust');
  m.turn('S20 S1 S1');
  assert.equal(m.dc().queue.length, 2, 'die nächste Aufnahme wartet');
  m.dc().resolve('fixed');
  assert.equal(m.dc().card().head.after, 18);
  assert.equal(m.dc().report(18), 'same');
  assert.equal(m.manager.status().state, 'ok');
});

test('8 · Die andere App erkennt das Checkout nicht (oder zu früh): benannt und angehalten', async () => {
  const m = setup({ startScore: 40, integration: { dartcounter: { on: true } } });
  m.dart('D20');
  assert.equal(m.game.state.finished, true);
  assert.match(m.dc().card().head.label, /Checkout/);
  assert.match(m.dc().card().head.sub, /mit 1 Dart/);
  assert.equal(m.dc().report(40), 'conflict');
  assert.equal(m.dc().conflict.code, 'no-checkout');
  assert.equal(m.dc().canAdopt(), false, 'ein beendetes Leg lässt sich nicht einfach zurückdrehen');
  m.dc().resolve('fixed');
  // umgekehrt: dort schon zu Ende
  const k = setup({ startScore: 60, integration: { dartcounter: { on: true } } });
  k.turn('S20 S10 S10');
  k.dc().report(0);
  assert.equal(k.dc().conflict.code, 'finished');
});

test('9 · App-Neustart mitten im Spiel: offene Aufnahmen bleiben, nichts wird doppelt gezählt', async () => {
  const m = setup({ integration: { dartkamm_api: { on: true }, dartcounter: { on: true } } });
  m.turn('T20 T20 T20'); await settle(); m.dc().confirm();
  m.link.loseAck = true;           // angekommen, aber die App weiß es nicht
  m.turn('T19 T19 T19'); await settle();
  m.link.up = false;
  m.turn('S20 S20 S20');           // wartet noch
  m.dart('S5');                    // angefangene Aufnahme
  const saved = m.saved();
  const first = m.link.turns().at(-1).eventId;
  // Neustart: nur Speicher und Spiel bleiben
  const link = new Link(m.timers); link.n = 100; link.receiver = m.rx; link.up = false;
  const k = match({ restore: saved, store: m.store, link, timers: m.timers, integration: { dartkamm_api: { on: true }, dartcounter: { on: true } } });
  assert.deepEqual(k.scores(), [261, 325], 'Spiel samt angefangener Aufnahme ist da');
  assert.deepEqual(k.api().queue.map((e) => e.payload.score), [171, 60]);
  assert.deepEqual(k.dc().queue.map((e) => e.payload.score), [171, 60], 'Eintrag-Hilfe weiß noch, was fehlt');
  link.connect(); await settle();
  assert.equal(link.turns()[0].eventId, first, 'erneut mit derselben Kennung');
  k.dart('S5'); k.dart('S5'); k.next(); await settle();
  assert.equal(m.rx.applied, 4, 'vier Aufnahmen, jede genau einmal');
  assert.deepEqual(m.rx.scores(1), k.scores());
});

test('10 · Beide Seiten haben verschiedene Stände: anhalten, Ursache nennen, auf drei Wegen zurück auf gleichen Stand', async () => {
  const mk = () => { const m = setup({ integration: { dartcounter: { on: true } } }); m.turn('T20 T20 S5'); return m; };
  // a) dort falsch eingetippt → dort berichtigen
  const a = mk();
  assert.equal(a.dc().report(446), 'conflict');
  assert.deepEqual([a.dc().conflict.code, a.dc().conflict.text], ['value', 'Dort wurden 55 statt 125 Punkte eingetragen.']);
  a.turn('S1 S1 S1');
  assert.equal(a.dc().confirm(), false);
  a.dc().resolve('fixed');
  assert.equal(a.dc().card().head.who, 'Ben');
  // b) dort noch gar nicht eingetragen → bleibt offen
  const b = mk();
  b.dc().report(501);
  assert.equal(b.dc().conflict.code, 'missing');
  b.dc().resolve('open');
  assert.equal(b.dc().queue.length, 1);
  b.dc().confirm();
  // c) die andere App stimmt → DartKamm übernimmt
  const c = mk();
  c.dc().report(441);
  assert.equal(c.dc().resolve('adopt'), true);
  assert.deepEqual(c.scores(), [441, 501]);
  assert.equal(c.game.state.current, 1, 'Ben ist dran');
  c.turn('S20 S20 S20');
  assert.equal(c.dc().card().head.after, 441);
  c.undo(); c.undo(); c.undo(); c.undo(); // Bens drei Darts und sein „Weiter“
  assert.deepEqual(c.scores(), [441, 501]);
  c.undo();
  assert.deepEqual(c.scores(), [376, 501], '„Rückgängig“ nimmt auch die Übernahme zurück');
});

// ------------------------------------------------------------------ ganze Spiele

function randomDart(r) {
  const x = r();
  if (x < 0.08) return '0';
  if (x < 0.12) return r() < 0.5 ? 'S25' : 'BULL';
  const n = 1 + Math.floor(r() * 20), k = r();
  return (k < 0.2 ? 'T' : k < 0.35 ? 'D' : 'S') + n;
}
const rng = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };

for (const [name, cfg] of [
  ['501 Double Out, 2 Legs', { startScore: 501, legsToWin: 2 }],
  ['301 Double Out', { startScore: 301 }],
  ['101 Double In, drei Spieler, Sätze', { startScore: 101, inMode: 'double', players: ['A', 'B', 'C'], legsToWin: 2, setsToWin: 2 }],
  ['170 Single Out', { startScore: 170, outMode: 'single', legsToWin: 3 }],
]) {
  test(`Zufallsspiele mit Störungen: ${name}`, async () => {
    let games = 0, busts = 0, undos = 0, corrections = 0, checkouts = 0, restarts = 0, drops = 0;
    for (let seed = 1; seed <= 25; seed++) {
      const r = rng(seed * 7919);
      let m = setup({ ...cfg, id: `G${seed}` });
      const rx = m.rx;
      for (let step = 0; step < 900 && !m.game.state.finished; step++) {
        const s = m.game.state, x = r();
        if (s.legOver || s.turn.complete) { m.next(); continue; }
        if (x < 0.03 && m.game.actions.length) { for (let k = 1 + Math.floor(r() * 7); k > 0; k--) if (m.undo()) undos++; await settle(); continue; }
        if (x < 0.06 && s.turn.darts.length) { m.correct(Math.floor(r() * s.turn.darts.length), randomDart(r)); corrections++; continue; }
        if (x < 0.075) { if (m.link.up) { m.link.down(); drops++; } else { m.link.connect(); } }
        else if (x < 0.085) m.link.loseAck = !m.link.loseAck;
        else if (x < 0.095) m.link.loseMessage = !m.link.loseMessage;
        else if (x < 0.1) { // Neustart
          restarts++;
          for (const x of m.manager.active()) x.dispose(); // nach einem Neustart laufen keine alten Uhren weiter
          const link = new Link(m.timers); link.n = 1e6 * restarts + m.link.n; link.receiver = rx; link.up = m.link.up;
          m = Object.assign(match({ restore: m.saved(), store: m.store, link, timers: m.timers }), { rx });
        }
        const p = s.players[s.turn.player ?? s.current];
        const fin = p.score <= 40 && p.score % 2 === 0 && r() < 0.35 ? `D${p.score / 2}` : p.score === 50 && r() < 0.35 ? 'BULL' : null;
        m.dart(fin || randomDart(r));
        if (m.game.state.turn.bust) busts++;
        if (m.game.state.turn.checkout) checkouts++;
        await settle();
        m.timers.advance(r() * 6000);
      }
      // Störungen vorbei: Es muss von selbst wieder derselbe Stand werden
      Object.assign(m.link, { loseAck: false, loseMessage: false });
      if (m.link.up) m.link.down();
      m.link.connect();
      for (let k = 0; k < 40; k++) { await settle(); m.timers.advance(2000); }
      assert.equal(m.api().queue.length, 0, `Spiel ${seed}: nichts offen`);
      const view = m.game.toJSON();
      // Vergleich je Leg aus den Aufnahmen der Engine
      const mine = new Map();
      for (let n = 1; n <= view.actions.length; n++) {
        const g = gameFromJSON({ ...view, actions: view.actions.slice(0, n) });
        const pay = turnPayload(g.summary());
        if (g.state.turn.complete) mine.set(pay.turnId, [pay.player.id, pay.leg, pay.bust ? 0 : pay.score]);
        else if (view.actions[n]?.type === 'next') mine.set(pay.turnId, [pay.player.id, pay.leg, pay.bust ? 0 : pay.score]);
      }
      const theirs = new Map([...rx.turns].map(([k, t]) => [k, [t.player, t.leg, t.points]]));
      const last = turnPayload(m.game.summary()).turnId; // noch laufende Aufnahme: dort steht evtl. der Wert von vor „Rückgängig“
      if (!m.game.state.turn.complete) { mine.delete(last); theirs.delete(last); }
      assert.deepEqual([...theirs].sort(), [...mine].sort(), `Spiel ${seed}: Empfänger kennt genau dieselben Aufnahmen`);
      assert.deepEqual(rx.problems, [], `Spiel ${seed}`);
      if (m.game.state.finished) games++;
    }
    assert.ok(games >= 15, `beendete Spiele: ${games}`);
    assert.ok(busts && undos && corrections && checkouts && restarts && drops, JSON.stringify({ busts, undos, corrections, checkouts, restarts, drops }));
  });
}

test('Vielleicht angekommen, dann zurückgenommen: die Rücknahme wird gesendet, nicht verschluckt', async () => {
  const m = setup();
  m.link.loseAck = true;
  m.turn('T20 T20 T20'); await settle();
  m.link.down(); m.link.loseAck = false;
  for (let i = 0; i < 4; i++) m.undo();  // „Weiter“ und alle drei Darts
  m.dart('S1'); m.undo();
  m.turn('S5 S5 S5');                    // stattdessen
  m.link.connect(); await settle();
  assert.deepEqual(m.rx.problems, []);
  m.same();
  // bis in die vorige Aufnahme zurück: Bens Aufnahme gibt es nicht mehr
  m.turn('S20 S20 S20'); await settle();
  m.link.loseAck = true; m.turn('S3 S3 S3'); await settle();
  m.link.down(); m.link.loseAck = false;
  for (let i = 0; i < 5; i++) m.undo();
  m.link.connect(); await settle();
  assert.equal(m.link.turns().at(-1).type, 'turn_revoked');
  assert.deepEqual(m.rx.scores(1), [486, 441], 'die dritte Aufnahme ist beim Empfänger wieder weg');
  assert.deepEqual(m.rx.problems, []);
});

test('Schnelle Würfe: 30 Aufnahmen ohne Pause, langsamer Empfänger – Reihenfolge bleibt, nichts doppelt', async () => {
  const m = setup({ startScore: 1001 });
  m.link.ackDelay = 700;
  for (let i = 0; i < 30; i++) m.turn(i % 2 ? 'S1 S2 S3' : 'S5 S4 S3');
  for (let k = 0; k < 60; k++) { await settle(); m.timers.advance(700); }
  assert.equal(m.rx.applied, 30);
  assert.deepEqual(m.link.turns().map((x) => Number(x.payload.turnId.split(':')[1])), [...Array(30)].map((_, i) => m.link.turns()[0].payload.turnId.split(':')[1] * 1 + i));
  m.same();
});
