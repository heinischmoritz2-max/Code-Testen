// Around the Clock: die Felder 1 bis 20 der Reihe nach treffen (optional mit Bull zum Abschluss).
// Varianten: was zählt (Single/Double/Triple, nur Doubles, nur Triples) und „Springen“
// (Double = 2 Felder weiter, Triple = 3). Wer zuerst durch ist, gewinnt das Leg.
//
// Die Aktionslogik (Rückgängig, Korrektur, nicht erkannte Darts, Online-Sync) stammt aus X01Game;
// hier wird nur die Wertung eines Darts ersetzt. „score“ ist die Anzahl der noch offenen Felder,
// damit Anzeige, Wertung und Schnittstelle unverändert funktionieren.

import { seg } from './board.js';
import { X01Game } from './game.js';
import { CricketGame } from './cricket.js';
import { createTrainingGame } from './training.js';

export const ATC_DEFAULTS = { mode: 'atc', atcHit: 'any', atcBull: false, atcJump: false };

export const ATC_HIT_LABEL = { any: 'Single, Double und Triple zählen', double: 'nur Doubles', triple: 'nur Triples' };

export class AtcGame extends X01Game {
  constructor(config = {}, actions = []) {
    super({ ...ATC_DEFAULTS, ...config, mode: 'atc' }, actions);
  }

  static fromJSON(data) {
    return new AtcGame(data.config, data.actions);
  }

  /** Reihenfolge der Ziele: 1–20, optional Bull (25). */
  get targets() {
    const t = Array.from({ length: 20 }, (_, i) => i + 1);
    if (this.config.atcBull) t.push(25);
    return t;
  }

  createPlayer(name) {
    return {
      name, idx: 0, score: this.targets.length, legs: 0, opened: true,
      darts: 0, hits: 0, legDarts: 0, legHits: 0, legsDarts: [], points: 0, best: 0,
      checkouts: [], dartsAtDouble: 0, lastTurn: null,
    };
  }

  /** Aktuelles Ziel eines Spielers (Zahl, 25 = Bull) oder null, wenn fertig. */
  targetOf(i = this.state.current) {
    const p = this.state.players[i];
    return this.targets[p.idx] ?? null;
  }

  targetLabel(i = this.state.current) {
    const t = this.targetOf(i);
    if (t === null) return '✓';
    const pre = this.config.atcHit === 'double' ? 'D' : this.config.atcHit === 'triple' && t !== 25 ? 'T' : '';
    return t === 25 ? 'Bull' : `${pre}${t}`;
  }

  /** Zählt der Dart für das Ziel? */
  isHit(d, target) {
    if (target === null || d.number !== target) return false;
    const mode = this.config.atcHit;
    if (target === 25) return mode === 'any' ? d.multiplier >= 1 : d.multiplier === 2; // Triple-Bull gibt es nicht
    if (mode === 'double') return d.multiplier === 2;
    if (mode === 'triple') return d.multiplier === 3;
    return d.multiplier >= 1;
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
      p.darts++; p.legDarts++;
      if (turn.darts.length >= 3) turn.complete = true;
      return;
    }
    const d = seg(a.n, a.m);
    this.logDart(a, d);
    const dart = {
      ...d, point: a.p, source: a.src, reasons: a.why, corrected: !!a.corr, bounceOut: !!a.bo, rid: a.rid,
      confidence: a.c, errMm: a.e, method: a.mt, cams: a.k, target: this.targetOf(),
    };
    turn.darts.push(dart);
    turn.actionIndices.push(this.actions.length - 1);
    p.darts++; p.legDarts++;
    // nach einem nicht erkannten Dart ist das Ziel unklar → zurückstellen
    if (turn.pending) {
      dart.deferred = true;
      if (turn.darts.length >= 3) turn.complete = true;
      return;
    }
    const target = this.targetOf();
    if (this.isHit(d, target)) {
      const step = cfg.atcJump && target !== 25 ? d.multiplier : 1;
      // Ein Sprung endet spätestens nach der 20 – Bull (falls gespielt) muss extra getroffen werden
      const cap = target === 25 ? this.targets.length : 20;
      p.idx = Math.min(p.idx + step, cap);
      p.score = this.targets.length - p.idx;
      p.hits++; p.legHits++;
      dart.hit = true;
      if (p.idx >= this.targets.length) {
        turn.checkout = true;
        turn.complete = true;
        this.finishTurn();
        p.legs++;
        p.legsDarts.push(p.legDarts);
        s.legOver = true;
        s.legWinner = s.current;
        if (p.legs >= cfg.legsToWin) { s.finished = true; s.winner = s.current; }
        return;
      }
    }
    if (turn.darts.length >= 3) turn.complete = true;
  }

  // Summen-Eingabe gibt es hier nicht – jeder Dart zählt einzeln
  total() { return false; }
  applyTotal() {}
  minCheckoutDarts() { return null; }
  checkoutHint() { return null; }

  startNextLeg() {
    const s = this.state;
    s.legNo++;
    s.legOver = false;
    s.legWinner = null;
    s.legStarter = (s.legStarter + 1) % s.players.length;
    s.current = s.legStarter;
    for (const p of s.players) {
      p.idx = 0;
      p.score = this.targets.length;
      p.legDarts = 0;
      p.legHits = 0;
    }
    this.startTurn();
  }

  /** Trefferquote in % (Darts, die ein Ziel abgehakt haben). */
  average(i) {
    const p = this.state.players[i];
    return p.darts ? (p.hits / p.darts) * 100 : 0;
  }

  playerStats(i) {
    const p = this.state.players[i];
    return {
      mode: 'atc',
      darts: p.darts,
      hits: p.hits,
      hitRate: p.darts ? +((p.hits / p.darts) * 100).toFixed(1) : null,
      legs: p.legs,
      legDarts: p.legDarts,
      bestLeg: p.legsDarts.length ? Math.min(...p.legsDarts) : null,
      dartsPerTarget: p.hits ? +(p.darts / p.hits).toFixed(2) : null,
      target: this.targetLabel(i),
      // X01-Felder neutral, damit gemeinsame Auswertungen nicht stolpern
      average: null, first9: null, first9Points: 0, first9Darts: 0, points: 0,
      s180: 0, s140: 0, s100: 0, best: 0, highestCheckout: 0, checkouts: 0, dartsAtDouble: 0, checkoutPct: null,
    };
  }

  summary() {
    const sum = super.summary();
    sum.mode = 'atc';
    sum.players = sum.players.map((pl, i) => ({ ...pl, display: this.targetLabel(i), target: this.targetOf(i), hitRate: this.playerStats(i).hitRate }));
    sum.target = this.targetOf(sum.turn.player);
    sum.targetLabel = this.targetLabel(sum.turn.player);
    sum.turn.darts = sum.turn.darts.map((d, k) => ({ ...d, hit: !!this.state.turn.darts[k]?.hit }));
    return sum;
  }
}

/** Passendes Spiel zur Konfiguration (X01, Around the Clock, Cricket oder ein Trainings-/Partyspiel). */
export function createGame(config, actions = []) {
  if (config?.mode === 'atc') return new AtcGame(config, actions);
  if (config?.mode === 'cricket') return new CricketGame(config, actions);
  const tr = createTrainingGame(config, actions);
  if (tr) return tr;
  return new X01Game(config, actions);
}

export function gameFromJSON(data) {
  return createGame(data.config, data.actions);
}
