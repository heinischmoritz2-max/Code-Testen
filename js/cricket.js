// Cricket: Die Felder 15–20 und Bull je dreimal treffen („schließen“).
// Single = 1 Mark, Double = 2, Triple = 3; beim Bull zählt 25 als 1 und 50 als 2 Marks.
// Treffer auf ein eigenes geschlossenes Feld bringen Punkte, solange es nicht alle Gegner geschlossen haben.
//  • Standard: Punkte bekommt der Werfer; es gewinnt, wer alles geschlossen hat und nicht weniger Punkte hat.
//  • Cut-Throat: Punkte bekommen die Gegner, die das Feld noch offen haben; es gewinnt, wer alles
//    geschlossen hat und nicht mehr Punkte hat.
//
// Die Aktionslogik (Rückgängig, Korrektur, nicht erkannte Darts, Online-Sync) stammt aus X01Game.
// „score“ sind hier die Punkte; turn.score in der Übersicht sind die Marks der Aufnahme.

import { seg } from './board.js';
import { X01Game } from './game.js';

export const CRICKET_NUMBERS = [20, 19, 18, 17, 16, 15, 25];
export const CRICKET_DEFAULTS = { mode: 'cricket', cricketVariant: 'standard' };

export class CricketGame extends X01Game {
  constructor(config = {}, actions = []) {
    super({ ...CRICKET_DEFAULTS, ...config, mode: 'cricket' }, actions);
  }

  static fromJSON(data) {
    return new CricketGame(data.config, data.actions);
  }

  get cutThroat() { return this.config.cricketVariant === 'cutthroat'; }

  createPlayer(name) {
    return {
      name, score: 0, legs: 0, opened: true,
      marks: Object.fromEntries(CRICKET_NUMBERS.map((n) => [n, 0])),
      darts: 0, legDarts: 0, marksTotal: 0, legMarks: 0, points: 0, best: 0,
      checkouts: [], dartsAtDouble: 0, lastTurn: null, legsDarts: [],
    };
  }

  startTurn() {
    super.startTurn();
    this.state.turn.marks = 0;
  }

  /** Hat jeder außer dem Spieler i das Feld n geschlossen? */
  closedByAllOthers(i, n) {
    return this.state.players.every((p, k) => k === i || p.marks[n] >= 3);
  }

  isClosedFor(i) {
    return CRICKET_NUMBERS.every((n) => this.state.players[i].marks[n] >= 3);
  }

  applyDart(a) {
    const s = this.state;
    const cfg = this.config;
    const turn = s.turn;
    const i = s.current;
    const p = s.players[i];
    if (a.unk) {
      turn.darts.push({
        number: 0, multiplier: 0, score: 0, name: '?', ring: 'unknown', unknown: true,
        point: a.p, source: a.src, reasons: a.why, guesses: a.g, rid: a.rid, confidence: a.c, errMm: a.e, cams: a.k,
      });
      turn.actionIndices.push(this.actions.length - 1);
      turn.pending = true;
      p.darts++; p.legDarts++;
      if (turn.darts.length >= 3) turn.complete = true;
      return;
    }
    const d = seg(a.n, a.m);
    this.logDart(a, d);
    const dart = { ...d, point: a.p, source: a.src, reasons: a.why, corrected: !!a.corr, bounceOut: !!a.bo, rid: a.rid, confidence: a.c, errMm: a.e, method: a.mt, cams: a.k, marks: 0, points: 0 };
    turn.darts.push(dart);
    turn.actionIndices.push(this.actions.length - 1);
    p.darts++; p.legDarts++;
    if (turn.pending) {
      dart.deferred = true;
      if (turn.darts.length >= 3) turn.complete = true;
      return;
    }
    const n = d.number;
    if (CRICKET_NUMBERS.includes(n) && d.multiplier > 0) {
      const hits = d.multiplier; // 25 → 1, Bull (50) → 2
      const need = Math.max(0, 3 - p.marks[n]);
      const closing = Math.min(hits, need);
      p.marks[n] += closing;
      let extra = hits - closing;
      // Punkte nur, solange mindestens ein Gegner das Feld noch offen hat
      if (extra > 0 && this.closedByAllOthers(i, n)) extra = 0;
      const value = n === 25 ? 25 : n;
      if (extra > 0) {
        if (this.cutThroat) {
          s.players.forEach((q, k) => { if (k !== i && q.marks[n] < 3) q.score += extra * value; });
        } else {
          p.score += extra * value;
        }
        dart.points = extra * value;
      }
      dart.marks = closing + extra;
      p.marksTotal += dart.marks;
      p.legMarks += dart.marks;
      turn.marks += dart.marks;
      const w = this.findWinner(i);
      if (w >= 0) {
        const win = s.players[w];
        turn.checkout = true; // diese Aufnahme hat das Leg beendet
        turn.complete = true;
        this.finishTurn();
        win.legs++;
        win.legsDarts.push(win.legDarts);
        s.legOver = true;
        s.legWinner = w;
        if (win.legs >= cfg.legsToWin) { s.finished = true; s.winner = w; }
        return;
      }
    }
    if (turn.darts.length >= 3) turn.complete = true;
  }

  /**
   * Wer hat das Leg nach diesem Dart gewonnen? Zuerst wird der Werfer geprüft, dann die anderen in Wurfreihenfolge:
   * Beim Cut-Throat mit drei und mehr Spielern kann ein Wurf die Punkte eines Gegners so erhöhen, dass ein Dritter
   * (alles geschlossen, jetzt am wenigsten Punkte) gewonnen hat.
   * @returns {number} Spielerindex oder -1
   */
  findWinner(thrower) {
    const n = this.state.players.length;
    for (let k = 0; k < n; k++) { const j = (thrower + k) % n; if (this.checkWin(j)) return j; }
    return -1;
  }

  checkWin(i) {
    if (!this.isClosedFor(i)) return false;
    const me = this.state.players[i].score;
    const others = this.state.players.filter((_, k) => k !== i).map((q) => q.score);
    if (!others.length) return true;
    return this.cutThroat ? me <= Math.min(...others) : me >= Math.max(...others);
  }

  finishTurn() {
    const s = this.state;
    const t = s.turn;
    if (t.recorded) return;
    t.recorded = true;
    const p = s.players[t.player];
    p.lastTurn = { score: t.marks, darts: t.darts.map((d) => d.name) };
    if (t.marks > p.best) p.best = t.marks;
    s.turns.push({
      seq: t.seq, leg: s.legNo, player: t.player, score: t.marks, marks: t.marks, bust: false, checkout: t.checkout,
      darts: [...t.darts.map((d) => d.name), ...Array(t.missed || 0).fill('Miss')], dartsUsed: t.darts.length + (t.missed || 0),
    });
  }

  startNextLeg() {
    const s = this.state;
    s.legNo++;
    s.legOver = false;
    s.legWinner = null;
    s.legStarter = (s.legStarter + 1) % s.players.length;
    s.current = s.legStarter;
    for (const p of s.players) {
      p.score = 0;
      p.marks = Object.fromEntries(CRICKET_NUMBERS.map((n) => [n, 0]));
      p.legDarts = 0;
      p.legMarks = 0;
    }
    this.startTurn();
  }

  total() { return false; }
  applyTotal() {}
  minCheckoutDarts() { return null; }
  checkoutHint() { return null; }

  /** Marks pro Aufnahme (MPR) – die übliche Cricket-Kennzahl. */
  average(i) {
    const p = this.state.players[i];
    return p.darts ? (p.marksTotal / p.darts) * 3 : 0;
  }

  /** Offene Felder eines Spielers (für Anzeige und Bot). */
  openNumbers(i = this.state.current) {
    return CRICKET_NUMBERS.filter((n) => this.state.players[i].marks[n] < 3);
  }

  playerStats(i) {
    const p = this.state.players[i];
    const turns = this.state.turns.filter((t) => t.player === i);
    return {
      mode: 'cricket',
      darts: p.darts,
      marks: p.marksTotal,
      mpr: p.darts ? +((p.marksTotal / p.darts) * 3).toFixed(2) : null,
      points: p.score,
      legs: p.legs,
      bestLeg: p.legsDarts.length ? Math.min(...p.legsDarts) : null,
      bestTurnMarks: p.best,
      fiveMarks: turns.filter((t) => t.marks >= 5).length,
      nineMarks: turns.filter((t) => t.marks >= 9).length,
      // X01-Felder neutral
      average: null, first9: null, first9Points: 0, first9Darts: 0, s180: 0, s140: 0, s100: 0, best: 0,
      highestCheckout: 0, checkouts: 0, dartsAtDouble: 0, checkoutPct: null, hitRate: null,
    };
  }

  summary() {
    const sum = super.summary();
    const s = this.state;
    sum.mode = 'cricket';
    sum.cricket = { numbers: CRICKET_NUMBERS, variant: this.config.cricketVariant };
    sum.players = sum.players.map((pl, i) => ({
      ...pl, display: s.players[i].score, marks: { ...s.players[i].marks }, mpr: this.playerStats(i).mpr, open: this.openNumbers(i),
    }));
    sum.turn.score = s.turn.marks || 0;
    sum.turn.darts = sum.turn.darts.map((d, k) => ({ ...d, marks: s.turn.darts[k]?.marks || 0, points: s.turn.darts[k]?.points || 0 }));
    return sum;
  }
}
