// TESTDOUBLES für die Punkteübertragung – nur für Tests, keine echte Verbindung und keine echte Dart-App.
//  • fakeTimers   Uhr zum Vorspulen
//  • Link         Verbindung mit einstellbaren Störungen (Abbruch, verlorene oder doppelte Nachrichten, späte Antworten)
//  • Receiver     empfangendes Programm nach docs/API.md: zählt aus den Aufnahmen SELBST mit (rechnet nicht DartKamms Rest nach)
//  • match()      Spiel wie in der App verdrahtet: echte Engine + Korrekturfenster + Übertragungskern
import { createGame, gameFromJSON } from '../../js/atc.js';
import { CommitManager } from '../../js/commit.js';
import { IntegrationManager } from '../../js/integration/manager.js';
import { turnPayload, matchState, settledActions } from '../../js/integration/turn.js';

export function fakeTimers() {
  let t = 1000, id = 0;
  const q = new Map();
  return {
    setTimeout(fn, ms) { q.set(++id, { at: t + (ms || 0), fn }); return id; },
    clearTimeout(i) { q.delete(i); },
    now: () => t,
    pending: () => q.size,
    /** Zeit in der richtigen Reihenfolge der Termine vorspulen (auch neu entstandene Termine im Zeitraum). */
    advance(ms) {
      const end = t + ms;
      for (;;) {
        const next = [...q].filter(([, e]) => e.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
        if (!next) break;
        q.delete(next[0]);
        t = Math.max(t, next[1].at);
        next[1].fn();
      }
      t = end;
    },
  };
}

/** Speicher wie localStorage: alles geht als JSON hinein und heraus. */
export function memoryStore(data = {}) {
  return { data, get: (k, d) => (k in data ? JSON.parse(data[k]) : d), set: (k, v) => { data[k] = JSON.stringify(v); } };
}

export class Link {
  constructor(timers, { oneWay = false } = {}) {
    Object.assign(this, { timers, up: true, way: oneWay, n: 0, sent: [], receiver: null, manager: null, loseMessage: false, loseAck: false, ackDelay: 0, postOk: true, probes: 0 });
  }
  configured() { return true; }
  connected() { return this.up && !this.way; }
  oneWay() { return this.way; }
  posted() { return Promise.resolve(this.postOk); }
  probe() { this.probes++; }
  send(type, payload, { matchId = null } = {}) { const m = { eventId: `e${++this.n}`, type, payload, matchId, attempt: 1 }; this.carry(m); return m; }
  resend(m, attempt) { this.carry({ ...m, attempt }); }
  carry(m) {
    this.sent.push(structuredClone(m));
    if (!this.up || this.loseMessage) return;
    this.receiver?.receive(structuredClone(m), (a) => {
      const deliver = () => { if (this.up && !this.loseAck) this.manager?.onAck(a); };
      if (this.ackDelay) this.timers.setTimeout(deliver, this.ackDelay); else queueMicrotask(deliver);
    });
  }
  down() { this.up = false; this.manager.onConnection(false); }
  connect() { this.up = true; this.manager.onConnection(true); }
  turns() { return this.sent.filter((m) => m.type.startsWith('turn_')); }
}

export class Receiver {
  constructor(names, startScore) {
    Object.assign(this, { names, startScore, seen: new Set(), turns: new Map(), order: [], base: names.map(() => startScore), leg: 1, matchId: null, mute: false, applied: 0, problems: [] });
  }
  receive(m, reply) {
    if (m.type === 'score_resync') { this.adoptState(m.payload.state); return; }
    if (m.type !== 'turn_completed' && m.type !== 'turn_revoked') return;
    if (!this.seen.has(m.eventId)) { this.seen.add(m.eventId); this.apply(m); }
    if (!this.mute) reply({ eventId: m.eventId, status: 'accepted', matchId: m.matchId });
  }
  apply(m) {
    const p = m.payload;
    this.applied++;
    this.matchId = m.matchId;
    const known = this.turns.has(p.turnId);
    if (m.type === 'turn_revoked') { if (!known) this.problems.push(`Rücknahme ohne Aufnahme ${p.turnId}`); this.turns.delete(p.turnId); return; }
    if (known !== !!p.corrected) this.problems.push(`${p.turnId}: ${known ? 'zweites Mal ohne' : 'erstes Mal mit'} „corrected“`);
    this.turns.set(p.turnId, { player: p.player.id, leg: p.leg, points: p.bust ? 0 : p.score, checkout: p.checkout });
  }
  adoptState(s) { this.turns.clear(); this.base = s.players.map((x) => x.score); this.leg = s.leg; }
  /** eigener Stand im Leg „leg“ aus den eigenen Aufzeichnungen */
  scores(leg) {
    return this.names.map((_, i) => {
      const from = leg === this.leg ? this.base[i] : this.startScore;
      return [...this.turns.values()].filter((t) => t.player === i && t.leg === leg).reduce((a, t) => a - t.points, from);
    });
  }
  state(leg) { return { matchId: this.matchId, players: this.scores(leg).map((score, i) => ({ name: this.names[i], score })) }; }
}

const SEG = /^(T|D|S)(\d+)$/;
export function segment(name) {
  if (name === 'BULL') return { name, number: 25, multiplier: 2, score: 50 };
  if (name === 'S25') return { name, number: 25, multiplier: 1, score: 25 };
  if (name === '0') return { name: 'MISS', number: 0, multiplier: 0, score: 0 };
  const [, k, n] = SEG.exec(name);
  const multiplier = { S: 1, D: 2, T: 3 }[k];
  return { name, number: Number(n), multiplier, score: Number(n) * multiplier };
}

/**
 * Spiel mit derselben Verdrahtung wie js/app.js (action → afterGameChange → Wertung → Übertragung).
 * restore: { game, committed, store } setzt ein gespeichertes Spiel nach einem Neustart fort.
 */
export function match({ players = ['Anna', 'Ben'], startScore = 501, integration = { dartkamm_api: { on: true } }, link, timers = fakeTimers(), store = memoryStore(), delayMs = 0, restore = null, id = 'M1', ...cfg } = {}) {
  const m = { timers, store, events: [] };
  m.link = link || new Link(timers);
  m.game = restore ? gameFromJSON(restore.game) : createGame({ mode: 'x01', players, startScore, outMode: 'double', inMode: 'single', legsToWin: 1, id, ...cfg });
  m.game.config.id ||= id;
  const settled = () => { const j = m.game.toJSON(); return gameFromJSON({ ...j, actions: settledActions(j.actions) }); };
  m.manager = new IntegrationManager({
    store, transport: m.link, timers, now: timers.now,
    getState: () => matchState(m.game), getSettled: () => matchState(settled()),
    adopt: (i, d) => { if (m.game.state.turn.complete) m.next(); return m.game.adjust(i, m.game.state.players[i].score + d); },
  });
  m.link.manager = m.manager;
  m.commits = new CommitManager({ getDelayMs: () => delayMs, timers, now: timers.now, emit: (type, p) => { m.events.push(type); if (type === 'turn_completed') m.manager.submitTurn(p); } });
  for (const [k, s] of restore?.committed || []) m.commits.committed.set(k, s);
  m.manager.configure(integration);
  m.manager.startMatch(m.game.config.id);

  const view = (sum) => {
    const t = sum.turn;
    return {
      key: `${sum.matchId}:${t.seq}`, signature: t.darts.map((d) => d.name).join(',') + (t.bust ? '|bust' : '') + (t.checkout ? '|checkout' : ''),
      complete: !!t.complete, hasUnknown: t.darts.some((d) => d.unknown), mine: true, dartKeys: [], payload: turnPayload(sum),
    };
  };
  const change = (fn) => {
    const before = m.game.summary();
    if (!fn()) return false;
    const after = m.game.summary();
    for (let seq = before.turn.seq; seq > after.turn.seq; seq--) { const key = `${after.matchId}:${seq}`; m.commits.revoke(key); m.manager.revokeTurn(key); }
    if (after.turn.seq > before.turn.seq) m.commits.turnLeft(view(before));
    m.commits.update(view(after));
    return true;
  };
  m.dart = (name, meta = {}) => change(() => (name === '?' ? m.game.unknownDart(meta) : m.game.dart(segment(name), meta)));
  m.next = () => { const v = view(m.game.summary()); if (v.hasUnknown) return false; m.commits.commitNow(v, { advance: false }); return change(() => m.game.next()); };
  /** Aufnahme „T20 T20 S5“ und weiter */
  m.turn = (text) => { for (const d of text.split(' ')) m.dart(d); return m.next(); };
  m.undo = () => change(() => m.game.undo());
  m.correct = (i, name) => change(() => m.game.correct(i, segment(name)));
  m.scores = () => m.game.state.players.map((p) => p.score);
  /** Was nach einem Neustart der App noch da ist: Speicher und Spiel, sonst nichts. */
  m.saved = () => JSON.parse(JSON.stringify({ game: m.game.toJSON(), committed: [...m.commits.committed] }));
  m.api = () => m.manager.get('dartkamm_api');
  m.dc = () => m.manager.get('dartcounter');
  return m;
}

/** Offene Antworten zustellen (Promise-Schritte abarbeiten). */
export const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
