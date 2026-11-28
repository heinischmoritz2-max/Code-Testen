// X01-Spiellogik (301/501/…), Double-/Master-/Single-Out, Double-In, Legs, Statistik, Checkout-Wege.
// Das Spiel wird aus einer Liste von Aktionen rekonstruiert (Replay). Dadurch sind Rückgängig,
// Korrekturen und die Synchronisation bei Online-Spielen einfach und deterministisch.

import { seg, segmentName } from './board.js';

export const DEFAULT_CONFIG = {
  startScore: 501,
  outMode: 'double',   // 'double' | 'master' | 'single'
  inMode: 'single',    // 'single' | 'double'
  legsToWin: 1,
  players: ['Spieler 1', 'Spieler 2'],
};

const isFinisher = (s, outMode) =>
  outMode === 'single' ? s.score > 0 : outMode === 'master' ? s.multiplier >= 2 : s.multiplier === 2;

export class X01Game {
  constructor(config = {}, actions = []) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.config.players = [...this.config.players];
    // eindeutige Spiel-ID (für Ereignisse/Integrationen); bleibt bei Replay und Online-Sync erhalten
    if (!this.config.id) this.config.id = newId();
    this.actions = [];
    this.replay(actions);
  }

  static fromJSON(data) {
    return new X01Game(data.config, data.actions);
  }

  toJSON() {
    return { config: this.config, actions: this.actions };
  }

  // ---------- öffentliche Aktionen ----------

  /** @returns {boolean} ob der Dart gezählt wurde */
  dart(segment, meta = {}) {
    const action = { type: 'dart', n: segment.number, m: segment.multiplier };
    if (meta.point) action.p = { x: +meta.point.x.toFixed(1), y: +meta.point.y.toFixed(1) };
    if (meta.source) action.src = meta.source;
    if (meta.uncertain) { action.u = 1; if (meta.reasons?.length) action.why = meta.reasons.slice(0, 4); }
    if (meta.rid) action.rid = meta.rid;
    if (Number.isFinite(meta.confidence)) action.c = +meta.confidence.toFixed(2);
    if (Number.isFinite(meta.errMm)) action.e = +meta.errMm.toFixed(1);
    if (meta.method) action.mt = meta.method;
    if (meta.cams?.length) action.k = meta.cams.length;
    if (!this.canThrow()) return false;
    this.actions.push(action);
    this.applyAction(action);
    return true;
  }

  /**
   * Ein Dart steckt, aber das System ist sich nicht sicher, welches Feld es ist.
   * Er belegt einen Platz in der Aufnahme, zählt aber KEINE Punkte, bis der Spieler ihn einträgt.
   * @param {{guesses?:string[], reasons?:string[], point?:{x,y}, rid?:string, source?:string}} meta
   */
  unknownDart(meta = {}) {
    if (!this.canThrow()) return false;
    const action = { type: 'dart', unk: 1 };
    if (meta.point) action.p = { x: +meta.point.x.toFixed(1), y: +meta.point.y.toFixed(1) };
    if (meta.source) action.src = meta.source;
    if (meta.reasons?.length) action.why = meta.reasons.slice(0, 4);
    if (meta.guesses?.length) action.g = meta.guesses.slice(0, 4);
    if (meta.rid) action.rid = meta.rid;
    if (Number.isFinite(meta.confidence)) action.c = +meta.confidence.toFixed(2);
    if (Number.isFinite(meta.errMm)) action.e = +meta.errMm.toFixed(1);
    if (meta.cams?.length) action.k = meta.cams.length;
    this.actions.push(action);
    this.applyAction(action);
    return true;
  }

  /** Indizes der nicht erkannten Darts in der laufenden Aufnahme. */
  unknownDarts() {
    return this.state.turn.darts.map((d, i) => (d.unknown ? i : -1)).filter((i) => i >= 0);
  }

  /** Aufnahme beenden (fehlende Darts zählen als 0) bzw. nächstes Leg beginnen. */
  next() {
    if (this.state.finished) return false;
    // Nie mit einem offenen, nicht erkannten Dart weitermachen – sonst würde „irgendwas“ gewertet
    if (!this.state.legOver && this.unknownDarts().length) return false;
    const a = { type: 'next' };
    this.actions.push(a);
    this.applyAction(a);
    return true;
  }

  undo() {
    if (!this.actions.length) return false;
    this.actions.pop();
    this.replay(this.actions);
    return true;
  }

  /** Korrigiert den i-ten Dart (0–2) der aktuellen Aufnahme. */
  correct(index, segment, point) {
    const turn = this.state.turn;
    const actionIdx = turn.actionIndices[index];
    if (actionIdx === undefined) {
      // Dart fehlte → nachtragen, falls noch Platz in der Aufnahme
      if (index === turn.darts.length) return this.dart(segment, { source: 'correction', point });
      return false;
    }
    const old = this.actions[actionIdx];
    const { u, why, unk, g, ...rest } = old;
    const { p, ...noPoint } = rest;
    // Ein angetippter Punkt ersetzt den erkannten; ohne Punkt wird die Feldmitte angezeigt
    const np = point ? { x: +point.x.toFixed(1), y: +point.y.toFixed(1) } : undefined;
    this.actions[actionIdx] = { ...noPoint, ...(np ? { p: np } : {}), n: segment.number, m: segment.multiplier, corr: 1, orig: old.orig || (unk ? { unknown: true, guesses: g, p } : { n: old.n, m: old.m, p }) };
    this.replay(this.actions);
    return true;
  }

  /** Bestätigt einen als unsicher markierten Dart der aktuellen Aufnahme. */
  confirm(index) {
    const actionIdx = this.state.turn.actionIndices[index];
    if (actionIdx === undefined || !this.actions[actionIdx].u) return false;
    const { u, why, ...rest } = this.actions[actionIdx];
    this.actions[actionIdx] = { ...rest, ok: 1 };
    this.replay(this.actions);
    return true;
  }

  /**
   * Nimmt einem Dart nachträglich seinen Wert, weil er nicht mehr sicher ist
   * (z. B. möglicher Abpraller). Der bisherige Wert bleibt nur als Vorschlag erhalten.
   */
  flag(index, reason) {
    const actionIdx = this.state.turn.actionIndices[index];
    if (actionIdx === undefined) return false;
    const a = this.actions[actionIdx];
    const { ok, u, n, m, ...rest } = a;
    const guesses = a.unk ? a.g || [] : [segmentName(n, m)];
    this.actions[actionIdx] = { ...rest, unk: 1, g: [...new Set([...guesses, 'Miss'])].slice(0, 4), why: [...new Set([...(a.why || []), reason])].slice(0, 4) };
    this.replay(this.actions);
    return true;
  }

  /** Indizes der unsicheren Darts in der laufenden Aufnahme. */
  uncertainDarts() {
    return this.state.turn.darts.map((d, i) => (d.uncertain ? i : -1)).filter((i) => i >= 0);
  }

  /** Aktion zum i-ten Dart der laufenden Aufnahme (für Protokoll/Ereignisse). */
  dartAction(index) {
    return this.actions[this.state.turn.actionIndices[index]];
  }

  canThrow() {
    const s = this.state;
    return !s.finished && !s.turn.complete && !s.legOver;
  }

  // ---------- Replay ----------

  replay(actions) {
    const cfg = this.config;
    this.actions = [];
    this.state = {
      players: cfg.players.map((name) => ({
        name,
        score: cfg.startScore,
        legs: 0,
        opened: cfg.inMode !== 'double',
        darts: 0,
        points: 0,
        legDarts: 0,
        best: 0,
        checkouts: [],
        lastTurn: null,
      })),
      legStarter: 0,
      current: 0,
      legNo: 1,
      legOver: false,
      finished: false,
      winner: null,
      turns: [],
      turn: null,
    };
    this.startTurn();
    for (const a of actions) {
      if (a.type === 'dart' && !this.canThrow()) continue;
      this.actions.push(a);
      this.applyAction(a);
    }
  }

  startTurn() {
    const s = this.state;
    const p = s.players[s.current];
    s.turnSeq = (s.turnSeq || 0) + 1;
    s.turn = {
      seq: s.turnSeq, // fortlaufende Nummer der Aufnahme (stabil bei Replay) – Schlüssel für die Wertung
      player: s.current,
      startScore: p.score,
      darts: [],
      actionIndices: [],
      bust: false,
      checkout: false,
      complete: false,
      openedBefore: p.opened,
    };
  }

  applyAction(a) {
    const s = this.state;
    if (a.type === 'dart') return this.applyDart(a);
    if (a.type === 'next') {
      if (s.legOver) return this.startNextLeg();
      this.finishTurn();
      s.current = (s.current + 1) % s.players.length;
      this.startTurn();
    }
  }

  applyDart(a) {
    const s = this.state;
    const cfg = this.config;
    const turn = s.turn;
    const p = s.players[s.current];
    if (a.unk) {
      turn.darts.push({
        number: 0, multiplier: 0, score: 0, name: '?', ring: 'unknown', unknown: true,
        point: a.p, source: a.src, reasons: a.why, guesses: a.g, rid: a.rid, confidence: a.c, errMm: a.e, cams: a.k,
      });
      turn.actionIndices.push(this.actions.length - 1);
      turn.pending = true;
      p.darts++;
      p.legDarts++;
      if (turn.darts.length >= 3) turn.complete = true;
      return;
    }
    const d = seg(a.n, a.m);
    turn.darts.push({
      ...d, point: a.p, source: a.src, uncertain: !!a.u, reasons: a.why, corrected: !!a.corr, confirmed: !!a.ok,
      rid: a.rid, confidence: a.c, errMm: a.e, method: a.mt, cams: a.k,
    });
    turn.actionIndices.push(this.actions.length - 1);
    p.darts++;
    p.legDarts++;

    // Nach einem nicht erkannten Dart kann weder Bust noch Checkout sicher bestimmt werden:
    // Wertung zurückstellen, bis der unbekannte Dart eingetragen ist (dann rechnet das Replay neu).
    if (turn.pending) {
      turn.darts[turn.darts.length - 1].deferred = true;
      if (turn.darts.length >= 3) turn.complete = true;
      return;
    }

    if (!p.opened) {
      if (d.multiplier === 2) p.opened = true;
      else { d.counted = 0; if (turn.darts.length >= 3) turn.complete = true; return; }
    }

    const rest = p.score - d.score;
    const bust = rest < 0 || (rest === 0 && !isFinisher(d, cfg.outMode)) || (rest === 1 && cfg.outMode !== 'single');
    if (bust) {
      turn.bust = true;
      turn.complete = true;
      p.score = turn.startScore;
      p.opened = turn.openedBefore;
      return;
    }
    p.score = rest;
    if (rest === 0) {
      turn.checkout = true;
      turn.complete = true;
      this.finishTurn();
      p.legs++;
      p.checkouts.push(turn.startScore);
      s.legOver = true;
      if (p.legs >= cfg.legsToWin) { s.finished = true; s.winner = s.current; }
      return;
    }
    if (turn.darts.length >= 3) turn.complete = true;
  }

  finishTurn() {
    const s = this.state;
    const t = s.turn;
    if (t.recorded) return;
    t.recorded = true;
    const p = s.players[t.player];
    const pts = t.bust ? 0 : t.startScore - p.score;
    p.points += pts;
    if (pts > p.best) p.best = pts;
    p.lastTurn = { score: pts, bust: t.bust, darts: t.darts.map((d) => d.name) };
    s.turns.push({ leg: s.legNo, player: t.player, score: pts, bust: t.bust, checkout: t.checkout, darts: t.darts.map((d) => d.name) });
  }

  startNextLeg() {
    const s = this.state;
    const cfg = this.config;
    s.legNo++;
    s.legOver = false;
    s.legStarter = (s.legStarter + 1) % s.players.length;
    s.current = s.legStarter;
    for (const p of s.players) {
      p.score = cfg.startScore;
      p.opened = cfg.inMode !== 'double';
      p.legDarts = 0;
    }
    this.startTurn();
  }

  // ---------- Auswertung ----------

  get currentPlayer() { return this.state.players[this.state.current]; }

  average(i) {
    const p = this.state.players[i];
    const t = this.state.turn;
    // laufende (noch nicht verbuchte) Aufnahme mitzählen
    const running = t && t.player === i && !t.recorded && !t.bust ? t.startScore - p.score : 0;
    return p.darts ? ((p.points + running) / p.darts) * 3 : 0;
  }

  /** Aktueller Restwert inkl. noch nicht abgeschlossener Aufnahme. */
  checkoutHint() {
    const s = this.state;
    if (s.finished || s.legOver || s.turn.complete || s.turn.pending) return null;
    const p = this.currentPlayer;
    if (!p.opened) return null;
    return checkoutRoute(p.score, 3 - s.turn.darts.length, this.config.outMode);
  }

  summary() {
    const s = this.state;
    return {
      config: this.config,
      matchId: this.config.id,
      legNo: s.legNo,
      current: s.current,
      finished: s.finished,
      legOver: s.legOver,
      winner: s.winner,
      players: s.players.map((p, i) => ({
        name: p.name, score: p.score, legs: p.legs, average: +this.average(i).toFixed(2), darts: p.darts, best: p.best,
      })),
      turn: {
        player: s.turn.player,
        darts: s.turn.darts.map((d) => ({
          name: d.name, score: d.score, number: d.number, multiplier: d.multiplier,
          uncertain: d.uncertain, reasons: d.reasons, corrected: d.corrected, confirmed: d.confirmed,
          confidence: d.confidence, errMm: d.errMm, method: d.method, cams: d.cams, source: d.source,
          point: d.point || null, unknown: !!d.unknown, guesses: d.guesses, rid: d.rid, deferred: !!d.deferred,
        })),
        bust: s.turn.bust,
        checkout: s.turn.checkout,
        complete: s.turn.complete,
        unknown: s.turn.darts.filter((d) => d.unknown).length,
        legNo: s.legNo,
        seq: s.turn.seq,
        score: s.turn.bust ? 0 : s.turn.startScore - s.players[s.turn.player].score,
      },
      checkout: this.checkoutHint(),
    };
  }
}

export function newId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

// ---------- Checkout-Berechnung ----------

const SETUP_ORDER = (() => {
  const list = [];
  for (let n = 20; n >= 1; n--) list.push(seg(n, 3));
  list.push(seg(25, 1), seg(25, 2));
  for (let n = 20; n >= 1; n--) list.push(seg(n, 1));
  for (let n = 20; n >= 1; n--) list.push(seg(n, 2));
  return list;
})();

const DOUBLE_PREF = [20, 16, 18, 12, 10, 8, 19, 17, 15, 14, 13, 11, 9, 7, 6, 5, 4, 3, 2, 1];

function finishers(outMode) {
  const list = DOUBLE_PREF.map((n) => seg(n, 2));
  list.push(seg(25, 2));
  if (outMode === 'master') for (let n = 20; n >= 1; n--) list.push(seg(n, 3));
  if (outMode === 'single') return [...list, ...SETUP_ORDER.filter((s) => s.multiplier !== 2)];
  return list;
}

const cache = new Map();

/** Liefert einen Checkout-Weg (z. B. ["T20","T20","Bull"]) oder null. */
export function checkoutRoute(score, dartsLeft = 3, outMode = 'double') {
  const key = `${score}|${dartsLeft}|${outMode}`;
  if (cache.has(key)) return cache.get(key);
  let res = null;
  const fins = finishers(outMode);
  for (let darts = 1; darts <= dartsLeft && !res; darts++) {
    res = search(score, darts, fins, outMode);
  }
  const out = res ? res.map((s) => segmentName(s.number, s.multiplier)) : null;
  cache.set(key, out);
  return out;
}

function oneDart(score) {
  if (score >= 1 && score <= 20) return seg(score, 1);
  if (score === 25) return seg(25, 1);
  if (score === 50) return seg(25, 2);
  if (score % 3 === 0 && score / 3 <= 20) return seg(score / 3, 3);
  if (score % 2 === 0 && score / 2 <= 20) return seg(score / 2, 2);
  return null;
}

function search(score, darts, fins, outMode) {
  if (darts === 1) {
    const f = fins.find((s) => s.score === score);
    return f ? [f] : null;
  }
  if (darts === 2) {
    // letzter Dart zuerst: bevorzugtes Doppel, das sich mit einem Dart stellen lässt
    for (const f of fins) {
      const rest = score - f.score;
      if (rest < 1) continue;
      const setup = oneDart(rest);
      if (setup) return [setup, f];
    }
    return null;
  }
  for (const s of SETUP_ORDER) {
    const rest = score - s.score;
    if (rest < 2) continue;
    const tail = search(rest, darts - 1, fins, outMode);
    if (tail) return [s, ...tail];
  }
  return null;
}
