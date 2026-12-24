// X01-Spiellogik (301/501/…), Double-/Master-/Single-Out, Double-In, Legs, Statistik, Checkout-Wege.
// Das Spiel wird aus einer Liste von Aktionen rekonstruiert (Replay). Dadurch sind Rückgängig,
// Korrekturen und die Synchronisation bei Online-Spielen einfach und deterministisch.

import { seg, segmentName } from './board.js';

export const DEFAULT_CONFIG = {
  mode: 'x01',
  startScore: 501,
  outMode: 'double',   // 'double' | 'master' | 'single'
  inMode: 'single',    // 'single' | 'double'
  legsToWin: 1,        // mit Sätzen: Legs je Satz
  setsToWin: 1,        // 1 = ohne Sätze (nur Legs)
  players: ['Player 1', 'Player 2'],
  firstPlayer: 0,      // wer das erste Leg beginnt (z. B. nach dem Ausbullen)
  // external: [1] – Gegner, der in einer anderen App spielt (nur X01): Er wirft hier nie, zählt aber Legs und Sätze
};

/** Mit drei Darts unmögliche Aufnahmen. */
export const IMPOSSIBLE_TOTALS = new Set([163, 166, 169, 172, 173, 175, 176, 178, 179]);
export const isPossibleTotal = (t) => Number.isInteger(t) && t >= 0 && t <= 180 && !IMPOSSIBLE_TOTALS.has(t);

const isFinisher = (s, outMode) =>
  outMode === 'single' ? s.score > 0 : outMode === 'master' ? s.multiplier >= 2 : s.multiplier === 2;

/**
 * „Weiter“ kann aus mehreren Quellen fast gleichzeitig kommen (Knopf, automatisches Weiterschalten nach dem
 * Korrekturfenster/Ziehen, iPhone, Bluetooth-Pedal). Ein zweites „Weiter“ kurz nach dem ersten, während die neue
 * Aufnahme noch leer ist, würde den nächsten Spieler mit 0 überspringen → als Doppelung verwerfen.
 * Eine absichtlich leere Aufnahme (alle Darts daneben) bleibt möglich: einfach etwas später „Weiter“.
 * Hat die App selbst weitergeschaltet (auto), gilt länger: Wer aus Gewohnheit nach dem dritten Dart noch „Weiter“ tippt,
 * tut das erst nach einem Blick auf den Stand.
 */
export const REPEAT_NEXT_MS = 1500;
export const REPEAT_NEXT_AUTO_MS = 4000;
export function isRepeatedNext(lastNextAt, now, dartsInTurn, legOver = false, auto = false) {
  return !legOver && dartsInTurn === 0 && Number.isFinite(lastNextAt) && now - lastNextAt >= 0 && now - lastNextAt < (auto ? REPEAT_NEXT_AUTO_MS : REPEAT_NEXT_MS);
}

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

  /** Ist ein Dart mit dieser Kennung schon verbucht? (dieselbe Meldung darf nie zweimal zählen) */
  hasRid(rid) {
    return !!rid && this.actions.some((a) => a.rid === rid);
  }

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
    if (!this.canThrow() || this.hasRid(meta.rid)) return false;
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
    if (!this.canThrow() || this.hasRid(meta.rid)) return false;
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

  /**
   * Aufnahme als Summe eintragen (wie bei üblichen Zähler-Apps), nur bei leerer Aufnahme.
   * @param {number} total 0–180
   * @param {{checkoutDarts?:1|2|3}} meta Anzahl Darts beim Checkout (sonst 3)
   */
  total(total, meta = {}) {
    if (!this.canThrow() || this.state.turn.darts.length || !isPossibleTotal(total)) return false;
    const action = { type: 'total', s: total };
    if (meta.checkoutDarts) action.d = meta.checkoutDarts;
    if (meta.source) action.src = meta.source;
    this.actions.push(action);
    this.applyAction(action);
    return true;
  }

  /** Mindestanzahl Darts, mit der ein Rest ausgecheckt werden kann (null = nicht möglich). */
  minCheckoutDarts(score = this.currentPlayer.score) {
    for (let d = 1; d <= 3; d++) if (checkoutRoute(score, d, this.config.outMode)) return d;
    return null;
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

  /** Spielt dieser Gegner in einer anderen App? (nur X01) */
  isExternal(i) {
    return Array.isArray(this.config.external) && this.config.external.includes(i);
  }

  /** Der Gegner in der anderen App hat das Leg gewonnen: Leg zählen, gleich das nächste beginnen. */
  externalLeg(i) {
    const a = { type: 'extleg', i };
    if (!this.canBook(a)) return false;
    this.actions.push(a);
    this.applyAction(a);
    return true;
  }

  /** Rest eines Spielers auf den Stand der anderen App setzen (nach einer Abweichung). Mit „Rückgängig“ umkehrbar. */
  adjust(i, score) {
    const a = { type: 'adjust', i, s: score };
    if (!this.canBook(a)) return false;
    this.actions.push(a);
    this.applyAction(a);
    return true;
  }

  /** Buchungen ohne Dart nur zwischen zwei Aufnahmen – mitten in einer Aufnahme wäre ihr Startwert falsch. */
  canBook(a) {
    const s = this.state;
    const p = s.players[a.i];
    if ((this.config.mode || 'x01') !== 'x01' || !p || s.finished || s.legOver || s.turn.darts.length || s.turn.total !== undefined) return false;
    if (a.type === 'extleg') return this.isExternal(a.i);
    const min = this.config.outMode === 'single' ? 1 : 2;
    return a.type === 'adjust' && !this.isExternal(a.i) && Number.isInteger(a.s) && a.s >= min && a.s <= this.config.startScore && a.s !== p.score;
  }

  undo() {
    if (!this.actions.length) return false;
    this.actions.pop();
    this.replay(this.actions);
    return true;
  }

  /** Korrigiert den i-ten Dart (0–2) der aktuellen Aufnahme. rid = Kennung für einen nachgetragenen Dart. */
  correct(index, segment, point, rid) {
    const turn = this.state.turn;
    const actionIdx = turn.actionIndices[index];
    if (actionIdx === undefined) {
      // Dart fehlte → nachtragen, falls noch Platz in der Aufnahme
      if (index === turn.darts.length) return this.dart(segment, { source: 'correction', point, rid });
      return false;
    }
    const old = this.actions[actionIdx];
    if (old.type !== 'dart') return false; // Summen-Eingabe: nur per Rückgängig änderbar
    const { u, why, unk, g, bo, ...rest } = old;
    const bounced = segment.number === 0 && (bo || why?.includes('abgeprallt?')); // bestätigter Abpraller, nicht einfach daneben
    const { p, ...noPoint } = rest;
    // Ein angetippter Punkt ersetzt den erkannten; ohne Punkt wird die Feldmitte angezeigt
    const np = point ? { x: +point.x.toFixed(1), y: +point.y.toFixed(1) } : undefined;
    this.actions[actionIdx] = { ...noPoint, ...(np ? { p: np } : {}), n: segment.number, m: segment.multiplier, corr: 1, ...(bounced ? { bo: 1 } : {}), orig: old.orig || (unk ? { unknown: true, guesses: g, p } : { n: old.n, m: old.m, p }) };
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
    if (a.type !== 'dart') return false; // Summen-Eingabe: kein einzelner Dart
    const { ok, u, n, m, bo, ...rest } = a;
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
      players: cfg.players.map((name) => this.createPlayer(name)),
      legStarter: Math.min(Math.max(0, cfg.firstPlayer | 0), cfg.players.length - 1),
      current: Math.min(Math.max(0, cfg.firstPlayer | 0), cfg.players.length - 1),
      legNo: 1,
      setNo: 1,
      setStarter: Math.min(Math.max(0, cfg.firstPlayer | 0), cfg.players.length - 1),
      legOver: false,
      legWinner: null, // wer das beendete Leg gewonnen hat (beim Cut-Throat nicht immer der Werfer)
      setOver: false,
      finished: false,
      winner: null,
      turns: [],
      turn: null,
      dartLog: [], // Darts mit Position (für die Treffer-Heatmap); folgt Korrekturen, weil per Replay erzeugt
    };
    this.state.current = this.thrower(this.state.current);
    this.startTurn();
    for (const a of actions) {
      if (a.type === 'dart' && !this.canThrow()) continue;
      if (a.type === 'total' && (!this.canThrow() || this.state.turn.darts.length)) continue;
      if (a.type === 'next' && this.state.finished) continue;
      if ((a.type === 'extleg' || a.type === 'adjust') && !this.canBook(a)) continue;
      this.actions.push(a);
      this.applyAction(a);
    }
  }

  /** Wer wirft, wenn Platz i an der Reihe ist? Gegner in einer anderen App werden übersprungen. */
  thrower(i) {
    const n = this.config.players.length;
    for (let k = 0; k < n; k++) if (!this.isExternal((i + k) % n)) return (i + k) % n;
    return i;
  }

  /** Dart mit bekannter Position für die Heatmap merken. */
  logDart(a, d) {
    if (!a.p) return;
    const s = this.state;
    s.dartLog.push({ player: s.current, leg: s.legNo, x: a.p.x, y: a.p.y, name: d.name, src: a.src || 'manual' });
  }

  /** Anfangszustand eines Spielers (in abgeleiteten Spielmodi überschrieben). */
  createPlayer(name) {
    const cfg = this.config;
    return {
      name,
      score: cfg.startScore,
      legs: 0,
      setLegs: 0,
      sets: 0,
      opened: cfg.inMode !== 'double',
      darts: 0,
      points: 0,
      legDarts: 0,
      best: 0,
      checkouts: [],
      dartsAtDouble: 0,
      lastTurn: null,
    };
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
    if (a.type === 'total') return this.applyTotal(a);
    if (a.type === 'next') {
      if (s.legOver) return this.startNextLeg();
      this.fillMissing();
      this.finishTurn();
      s.current = this.thrower((s.current + 1) % s.players.length);
      this.startTurn();
    }
    if (a.type === 'extleg') {
      this.winLeg(a.i);
      if (!s.finished) this.startNextLeg();
    }
    if (a.type === 'adjust') {
      const p = s.players[a.i];
      p.points += p.score - a.s; // was hier nicht gezählt wurde, zählt jetzt auch im Schnitt (und umgekehrt)
      p.score = a.s;
      if (a.s < this.config.startScore) p.opened = true;
      s.adjusts = (s.adjusts || 0) + 1;
      if (s.turn.player === a.i) { s.turn.startScore = a.s; s.turn.openedBefore = p.opened; }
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
    this.logDart(a, d);
    turn.darts.push({
      ...d, point: a.p, source: a.src, uncertain: !!a.u, reasons: a.why, corrected: !!a.corr, confirmed: !!a.ok, bounceOut: !!a.bo,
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

    // Darts auf ein Finish (für die Checkout-Quote): Rest mit einem Dart auscheckbar
    if (p.opened && checkoutRoute(p.score, 1, cfg.outMode)) { p.dartsAtDouble++; turn.atDouble = (turn.atDouble || 0) + 1; }

    if (!p.opened) {
      if (d.multiplier === 2) p.opened = true;
      else { if (turn.darts.length >= 3) turn.complete = true; return; }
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
      p.checkouts.push(turn.startScore);
      this.winLeg(s.current);
      return;
    }
    if (turn.darts.length >= 3) turn.complete = true;
  }

  applyTotal(a) {
    const s = this.state;
    const cfg = this.config;
    const turn = s.turn;
    const p = s.players[s.current];
    turn.total = a.s;
    turn.complete = true;
    turn.actionIndices.push(this.actions.length - 1);
    const rest = p.score - a.s;
    if (rest === 0) {
      // Checkout nur, wenn der Rest mit der angegebenen Dartzahl überhaupt auscheckbar ist
      const darts = a.d || this.minCheckoutDarts(p.score);
      if (darts && checkoutRoute(p.score, darts, cfg.outMode)) {
        turn.dartsUsed = darts;
        p.darts += darts; p.legDarts += darts;
        p.dartsAtDouble++;
        p.opened = true;
        p.score = 0;
        turn.checkout = true;
        this.finishTurn();
        p.checkouts.push(turn.startScore);
        this.winLeg(s.current);
        return;
      }
    }
    turn.dartsUsed = 3;
    p.darts += 3; p.legDarts += 3;
    if (!p.opened && a.s > 0) p.opened = true; // bei Double-In: Summe > 0 heißt, das Doppel wurde getroffen
    if (rest < 0 || rest === 0 || (rest === 1 && cfg.outMode !== 'single')) {
      turn.bust = true;
      p.opened = turn.openedBefore;
      return;
    }
    p.score = rest;
  }

  /**
   * Aufnahme mit weniger als 3 Darts beendet („Weiter“ bzw. Ziehen): Die fehlenden Darts wurden
   * geworfen und haben nichts getroffen (oder wurden nicht erkannt und nicht eingetragen) → sie zählen
   * als Darts mit 0 Punkten. Nicht bei Bust/Checkout (dann endet die Aufnahme regulär früher) und
   * nicht bei Summen-Eingabe (zählt schon 3 Darts).
   */
  fillMissing() {
    const s = this.state;
    const t = s.turn;
    if (t.total !== undefined || t.bust || t.checkout || t.recorded) return;
    const missing = 3 - t.darts.length;
    if (missing <= 0) return;
    const p = s.players[t.player];
    p.darts += missing;
    p.legDarts += missing;
    t.missed = missing;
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
    s.turns.push({
      seq: t.seq, leg: s.legNo, player: t.player, score: pts, bust: t.bust, checkout: t.checkout,
      remaining: p.score, atDouble: t.total !== undefined ? null : t.atDouble || 0,
      darts: t.total !== undefined ? [String(t.total)] : [...t.darts.map((d) => d.name), ...Array(t.missed || 0).fill('Miss')],
      dartsUsed: t.dartsUsed ?? t.darts.length + (t.missed || 0), total: t.total !== undefined,
    });
  }

  /**
   * Leg gewonnen. Ohne Sätze (setsToWin 1) endet das Spiel bei legsToWin Legs. Mit Sätzen gewinnt legsToWin Legs
   * den Satz, setsToWin Sätze das Spiel; im neuen Satz zählen die Legs wieder von 0.
   */
  winLeg(i) {
    const s = this.state;
    const cfg = this.config;
    const p = s.players[i];
    p.legs++;
    p.setLegs = (p.setLegs || 0) + 1;
    s.legOver = true;
    s.legWinner = i;
    if (p.setLegs < cfg.legsToWin) return;
    p.sets = (p.sets || 0) + 1;
    s.setOver = true;
    if (p.sets >= this.setsToWin) { s.finished = true; s.winner = i; }
  }

  get setsToWin() { return Math.max(1, Math.min(13, Number(this.config.setsToWin) | 0 || 1)); }

  startNextLeg() {
    const s = this.state;
    const cfg = this.config;
    s.legNo++;
    s.legOver = false;
    s.legWinner = null;
    if (s.setOver) {
      // neuer Satz: Legs je Satz zurück auf 0, der Beginner des Satzes wechselt
      s.setOver = false;
      s.setNo = (s.setNo || 1) + 1;
      s.setStarter = ((s.setStarter ?? s.legStarter) + 1) % s.players.length;
      s.legStarter = s.setStarter;
      for (const p of s.players) p.setLegs = 0;
    } else {
      s.legStarter = (s.legStarter + 1) % s.players.length;
    }
    s.current = this.thrower(s.legStarter);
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

  /** Statistik eines Spielers im laufenden Spiel. */
  playerStats(i) {
    const s = this.state;
    const p = s.players[i];
    const turns = s.turns.filter((t) => t.player === i);
    const perLeg = new Map();
    for (const t of turns) { const l = perLeg.get(t.leg) || []; l.push(t); perLeg.set(t.leg, l); }
    let f9p = 0, f9d = 0;
    for (const l of perLeg.values()) for (const t of l.slice(0, 3)) { f9p += t.score; f9d += t.dartsUsed || 3; }
    return {
      average: +this.average(i).toFixed(2),
      first9: f9d ? +((f9p / f9d) * 3).toFixed(2) : 0,
      first9Points: f9p,
      first9Darts: f9d,
      darts: p.darts,
      points: p.points,
      legs: p.legs,
      sets: p.sets || 0,
      s180: turns.filter((t) => t.score === 180).length,
      s140: turns.filter((t) => t.score >= 140).length,
      s100: turns.filter((t) => t.score >= 100).length,
      best: p.best,
      highestCheckout: p.checkouts.length ? Math.max(...p.checkouts) : 0,
      checkouts: p.checkouts.length,
      dartsAtDouble: p.dartsAtDouble,
      checkoutPct: p.dartsAtDouble ? +((p.checkouts.length / p.dartsAtDouble) * 100).toFixed(1) : null,
    };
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
      setNo: s.setNo || 1,
      setsToWin: this.setsToWin,
      current: s.current,
      finished: s.finished,
      legOver: s.legOver,
      legWinner: s.legWinner ?? null,
      setOver: !!s.setOver,
      winner: s.winner,
      players: s.players.map((p, i) => ({
        name: p.name, score: p.score, legs: p.legs, setLegs: p.setLegs ?? p.legs, sets: p.sets || 0, average: +this.average(i).toFixed(2), darts: p.darts, best: p.best,
        ...(this.isExternal(i) ? { external: true, display: '–' } : {}), // sein Rest ist hier nicht bekannt
      })),
      turn: {
        player: s.turn.player,
        darts: s.turn.darts.map((d) => ({
          name: d.name, score: d.score, number: d.number, multiplier: d.multiplier,
          uncertain: d.uncertain, reasons: d.reasons, corrected: d.corrected, confirmed: d.confirmed, bounceOut: !!d.bounceOut,
          confidence: d.confidence, errMm: d.errMm, method: d.method, cams: d.cams, source: d.source,
          point: d.point || null, unknown: !!d.unknown, guesses: d.guesses, rid: d.rid, deferred: !!d.deferred,
        })),
        bust: s.turn.bust,
        checkout: s.turn.checkout,
        complete: s.turn.complete,
        unknown: s.turn.darts.filter((d) => d.unknown).length,
        legNo: s.legNo,
        seq: s.turn.seq,
        total: s.turn.total ?? null,
        startScore: s.turn.startScore,
        dartsUsed: s.turn.dartsUsed ?? s.turn.darts.length + (s.turn.missed || 0),
        atDouble: s.turn.total !== undefined ? null : s.turn.atDouble || 0,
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
//
// Der vorgeschlagene Weg soll der sein, den Spieler üblicherweise werfen. Dafür hat jedes Feld einen
// Schwierigkeitswert (kleiner = leichter); gesucht wird der Weg mit der kleinsten Summe:
//  • Stellen: Single am leichtesten, dann Triple (T20 zuerst), 25er-Ring; Doppel und Bull nur im Notfall.
//  • Letzter Dart: Lieblingsdoppel (D20, D16, dann gerade Doppel) vor ungeraden, Bull nur, wenn es sein muss.
//  • Jeder zusätzliche Dart kostet etwas – 50 mit zwei Darts ist trotzdem S10 · D20 statt Bull.

const STEP_COST = 1.5;     // jeder weitere Dart
const BULL_COST = 6;
const DOUBLE_EXTRA = { 20: 0, 16: 0.05, 18: 0.2, 8: 0.2, 12: 0.25, 10: 0.25, 4: 0.35, 14: 0.35, 2: 0.45, 6: 0.5, 19: 0.5, 17: 0.5, 15: 0.5, 13: 0.55, 11: 0.55, 9: 0.55, 7: 0.6, 5: 0.6, 3: 0.65, 1: 0.7 };
const tripleCost = (n) => (n === 20 ? 2.9 : n === 19 ? 2.98 : n === 18 ? 3 : n === 17 ? 3.05 : n >= 14 ? 3.1 : n >= 12 ? 3.15 : n >= 10 ? 3.2 : 3.3);
const singleCost = (n) => (n >= 10 ? 1 : n >= 5 ? 1.03 : 1.1);

/** Felder zum Stellen, bevorzugte zuerst (bei Gleichstand gewinnt das frühere). */
const SETUPS = (() => {
  const down = Array.from({ length: 20 }, (_, i) => 20 - i);
  return [
    ...down.map((n) => ({ s: seg(n, 3), cost: tripleCost(n) })),
    { s: seg(25, 1), cost: 3.3 },
    ...down.map((n) => ({ s: seg(n, 1), cost: singleCost(n) })),
    ...down.map((n) => ({ s: seg(n, 2), cost: 5 })),
    { s: seg(25, 2), cost: BULL_COST },
  ];
})();

/** Schwierigkeit als letzter Dart oder null, wenn das Feld nach der Regel nicht beenden darf. */
function finishCost(s, outMode) {
  if (!isFinisher(s, outMode)) return null;
  if (s.number === 25) return s.multiplier === 2 ? BULL_COST : 3.3;
  if (s.multiplier === 2) return 3 + DOUBLE_EXTRA[s.number];
  if (s.multiplier === 3) return tripleCost(s.number) + 0.6; // schmaler als ein Doppel
  return 1; // Single Out: als letzter Dart sind alle Singles gleich leicht
}

const wayCache = new Map();

/** Leichtester Weg mit GENAU so vielen Darts: {cost, route} oder null. */
function exactWay(score, darts, outMode) {
  const key = `${score}|${darts}|${outMode}`;
  if (wayCache.has(key)) return wayCache.get(key);
  let best = null;
  for (const { s, cost } of SETUPS) {
    let way = null;
    if (darts === 1) {
      const c = s.score === score ? finishCost(s, outMode) : null;
      if (c !== null) way = { cost: c, route: [s] };
    } else if (score - s.score >= darts - 1) {
      const tail = exactWay(score - s.score, darts - 1, outMode);
      if (tail) way = { cost: cost + STEP_COST + tail.cost, route: [s, ...tail.route] };
    }
    if (way && (!best || way.cost < best.cost - 1e-9)) best = way;
  }
  wayCache.set(key, best);
  return best;
}

const cache = new Map();

/** Liefert einen Checkout-Weg (z. B. ["T20","T20","Bull"]) mit höchstens dartsLeft Darts oder null. */
export function checkoutRoute(score, dartsLeft = 3, outMode = 'double') {
  if (!(score >= 1 && score <= 60 * dartsLeft)) return null;
  const key = `${score}|${dartsLeft}|${outMode}`;
  if (cache.has(key)) return cache.get(key);
  let best = null;
  for (let darts = 1; darts <= dartsLeft; darts++) {
    const way = exactWay(score, darts, outMode);
    if (way && (!best || way.cost < best.cost - 1e-9)) best = way;
  }
  const out = best ? best.route.map((s) => segmentName(s.number, s.multiplier)) : null;
  cache.set(key, out);
  return out;
}
