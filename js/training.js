// Weitere Spielmodi (Training und Party): 121 Checkout, Bob's 27, Shanghai, Halve-It, Highscore.
//
// Wie bei Around the Clock stammt die Aktionslogik (Rückgängig, Korrektur, nicht erkannte Darts, Online-Sync,
// gleiche Dart-Kennung nie doppelt) aus X01Game; ersetzt wird nur die Wertung. Jede Klasse liefert zusätzlich
// eine kleine Anzeige-Schnittstelle (title, chips, hint, boardTarget, statRows, avgBox, speech), damit die
// Oberfläche alle diese Modi gleich behandeln kann.

import { seg } from './board.js';
import { X01Game, checkoutRoute } from './game.js';
import { fmtAvg, fmtPct } from './average.js';

/** Kennungen, Namen und Kurzregeln (für Dialog, Verlauf und Doku). */
export const TRAINING_MODES = {
  c121: { name: '121 Checkout', rule: 'Ziel in wenigen Aufnahmen auschecken (Double Out, Standard 3 Aufnahmen = 9 Darts). Geschafft → Ziel +1.' },
  bobs27: { name: "Bob's 27", rule: 'Doppel-Training: Start mit 27 Punkten, D1 bis D20 (und Bull). Treffer zählen doppelt, ohne Treffer wird abgezogen.' },
  shanghai: { name: 'Shanghai', rule: 'Runde 1 auf die 1, Runde 2 auf die 2 … Single, Double und Triple derselben Zahl in einer Aufnahme = Shanghai, sofort gewonnen.' },
  halveit: { name: 'Halve-It', rule: 'Feste Ziele (12, 13, 14, Doppel, 15 …, Bull). Kein Treffer in der Runde → Punktestand wird halbiert.' },
  highscore: { name: 'Highscore', rule: 'Feste Zahl an Aufnahmen, alle Punkte zählen. Am meisten Punkte gewinnt.' },
  cotrain: { name: 'Checkout-Trainer', rule: 'Zufällige Finishes (Double Out) – auschecken in der vorgegebenen Zahl Aufnahmen. Alle Spieler bekommen dieselben Zahlen; Auswertung je Bereich.' },
};
export const isTrainingMode = (m) => Object.prototype.hasOwnProperty.call(TRAINING_MODES, m);

export const TRAINING_DEFAULTS = {
  coStart: 121, coRounds: 10, coVisits: 3, coFail: 'stay',
  bobsBull: true, bobsMinus: false,
  shRounds: 7, shWin: true,
  hsRounds: 10,
  ctRange: 'all', ctRounds: 20, ctVisits: 1,
};

/** Bereiche des Checkout-Trainers (Auswahl im Dialog) und Auswertungs-Gruppen. */
export const CT_RANGES = { all: [2, 170], low: [2, 40], mid: [41, 100], high: [101, 170] };
export const CT_RANGE_LABEL = { all: '2–170', low: '2–40 (Doppel)', mid: '41–100', high: '101–170' };
export const CT_BUCKETS = [[2, 40], [41, 80], [81, 120], [121, 170]];

export const HALVE_IT_TARGETS = [12, 13, 14, 'D', 15, 16, 17, 'T', 18, 19, 20, 'B'];

const label121Fail = { stay: 'bei Fehlversuch gleiches Ziel', reset: 'bei Fehlversuch zurück auf Start' };
const fmtSigned = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0');

/** Nicht erkannter Dart: belegt einen Platz, zählt nichts, stellt den Rest der Aufnahme zurück. */
function pushUnknown(game, a) {
  const s = game.state;
  const turn = s.turn;
  const p = s.players[s.current];
  turn.darts.push({
    number: 0, multiplier: 0, score: 0, name: '?', ring: 'unknown', unknown: true,
    point: a.p, source: a.src, reasons: a.why, guesses: a.g, rid: a.rid, confidence: a.c, errMm: a.e, cams: a.k,
  });
  turn.actionIndices.push(game.actions.length - 1);
  turn.pending = true;
  p.darts++; p.legDarts++;
  if (turn.darts.length >= 3) turn.complete = true;
}

/** X01-Felder neutral setzen, damit gemeinsame Auswertungen (Profile, Schnittstelle) nicht stolpern. */
const NEUTRAL_X01 = {
  average: null, first9: null, first9Points: 0, first9Darts: 0, points: 0,
  s180: 0, s140: 0, s100: 0, best: 0, highestCheckout: 0, checkouts: 0, dartsAtDouble: 0, checkoutPct: null,
};

// =====================================================================================================
// Rundenspiele: jede Aufnahme ist eine Runde mit einem Ziel (Shanghai, Halve-It, Bob's 27, Highscore)
// =====================================================================================================

class RoundGame extends X01Game {
  get isTraining() { return true; }

  /** Anzahl Runden. */
  get rounds() { return 1; }
  /** Ziel einer Runde: {kind:'num'|'double'|'triple'|'bull'|'any', n?, label}. */
  roundTarget() { return { kind: 'any', label: '' }; }
  /** Punkte für einen Dart auf ein Ziel. */
  dartValue() { return { pts: 0, hit: false }; }
  startPoints() { return 0; }
  /** Regel am Ende der Runde (Halbieren, Abzug). */
  endRound() {}

  createPlayer(name) {
    return {
      name, score: this.startPoints(), round: 0, legs: 0, opened: true, out: false,
      darts: 0, legDarts: 0, hits: 0, points: 0, best: 0, roundsHit: 0,
      checkouts: [], dartsAtDouble: 0, lastTurn: null,
    };
  }

  targetOf(i = this.state.current) {
    const p = this.state.players[i];
    return p.round < this.rounds ? this.roundTarget(p.round) : null;
  }

  /** Ziel für die Anzeige: „✓“ = alle Runden gespielt, „–“ = kommt nicht mehr dran (Spiel aus oder ausgeschieden). */
  targetLabel(i = this.state.current) {
    const p = this.state.players[i];
    if (p.round >= this.rounds) return '✓';
    return this.state.finished || p.out ? '–' : this.roundTarget(p.round).label;
  }

  startTurn() {
    super.startTurn();
    const t = this.state.turn;
    t.pts = 0;
    t.hits = 0;
    t.round = this.state.players[this.state.current].round;
  }

  applyAction(a) {
    if (a.type !== 'next') return super.applyAction(a);
    const s = this.state;
    const t = s.turn;
    const p = s.players[t.player];
    this.fillMissing();
    this.endRound(t, p);
    this.finishTurn();
    p.round++;
    if (s.players.every((q) => q.out || q.round >= this.rounds)) { this.finishGame(); return; }
    s.current = this.nextActive(s.current);
    this.startTurn();
  }

  nextActive(i) {
    const s = this.state;
    for (let k = 1; k <= s.players.length; k++) {
      const j = (i + k) % s.players.length;
      const q = s.players[j];
      if (!q.out && q.round < this.rounds) return j;
    }
    return i;
  }

  /** Sieger: meiste Punkte, dann mehr Treffer, dann weniger Darts. */
  ranking() {
    return this.state.players.map((p, i) => i).sort((a, b) => {
      const A = this.state.players[a], B = this.state.players[b];
      return B.score - A.score || B.hits - A.hits || A.darts - B.darts || a - b;
    });
  }

  finishGame(winner = this.ranking()[0]) {
    const s = this.state;
    s.finished = true;
    s.winner = winner;
    const w = s.players[winner];
    w.legs = 1;
    const top = this.ranking();
    s.tie = top.length > 1 && s.players[top[0]].score === s.players[top[1]].score && winner === top[0] && !s.turn.checkout;
  }

  applyDart(a) {
    const s = this.state;
    const turn = s.turn;
    const p = s.players[s.current];
    if (a.unk) return pushUnknown(this, a);
    const d = seg(a.n, a.m);
    this.logDart(a, d);
    const t = this.targetOf();
    const dart = {
      ...d, point: a.p, source: a.src, reasons: a.why, corrected: !!a.corr, bounceOut: !!a.bo, rid: a.rid,
      confidence: a.c, errMm: a.e, method: a.mt, cams: a.k, target: t?.label,
    };
    turn.darts.push(dart);
    turn.actionIndices.push(this.actions.length - 1);
    p.darts++; p.legDarts++;
    if (turn.pending) {
      dart.deferred = true;
      if (turn.darts.length >= 3) turn.complete = true;
      return;
    }
    const v = t ? this.dartValue(d, t) : { pts: 0, hit: false };
    dart.hit = v.hit;
    dart.value = v.pts;
    if (v.hit) { p.hits++; turn.hits++; }
    turn.pts += v.pts;
    p.score += v.pts;
    if (this.afterDart(turn, p, t)) return;
    if (turn.darts.length >= 3) turn.complete = true;
  }

  /** @returns {boolean} true, wenn das Spiel damit sofort endet */
  afterDart() { return false; }

  // Summen-Eingabe nur bei Highscore (dort zählt jede Zahl)
  total() { return false; }
  applyTotal() {}
  minCheckoutDarts() { return null; }
  checkoutHint() { return null; }

  finishTurn() {
    const s = this.state;
    const t = s.turn;
    if (t.recorded) return;
    t.recorded = true;
    const p = s.players[t.player];
    p.points += t.pts;
    if (t.pts > p.best) p.best = t.pts;
    if (t.hits) p.roundsHit++;
    const delta = p.score - t.startScore;
    p.lastTurn = { score: t.pts, delta, darts: t.darts.map((d) => d.name) };
    s.turns.push({
      seq: t.seq, leg: s.legNo, player: t.player, round: t.round, score: t.pts, delta, hits: t.hits, halved: !!t.halved, penalty: t.penalty || 0,
      checkout: !!t.checkout, bust: false,
      darts: t.total !== undefined ? [String(t.total)] : [...t.darts.map((d) => d.name), ...Array(t.missed || 0).fill('Miss')],
      dartsUsed: t.dartsUsed ?? t.darts.length + (t.missed || 0), total: t.total !== undefined,
    });
  }

  average(i) {
    const p = this.state.players[i];
    return p.darts ? (p.hits / p.darts) * 100 : 0;
  }

  playerStats(i) {
    const p = this.state.players[i];
    return {
      ...NEUTRAL_X01,
      mode: this.config.mode,
      darts: p.darts, hits: p.hits, legs: p.legs, legDarts: p.legDarts,
      hitRate: p.darts ? +((p.hits / p.darts) * 100).toFixed(1) : null,
      score: p.score, result: p.score, bestRound: p.best, rounds: Math.min(p.round, this.rounds), roundsHit: p.roundsHit,
      out: p.out,
    };
  }

  summary() {
    const sum = super.summary();
    const s = this.state;
    sum.mode = this.config.mode;
    sum.players = sum.players.map((pl, i) => ({
      ...pl, display: s.players[i].score, hitRate: this.playerStats(i).hitRate, round: s.players[i].round, out: s.players[i].out,
    }));
    sum.turn.score = s.turn.pts || 0;
    sum.turn.darts = sum.turn.darts.map((d, k) => ({ ...d, hit: !!s.turn.darts[k]?.hit, value: s.turn.darts[k]?.value || 0 }));
    sum.target = this.targetOf(sum.turn.player);
    sum.targetLabel = this.targetLabel(sum.turn.player);
    sum.tie = !!s.tie;
    return sum;
  }

  // ---------- Anzeige ----------
  /** Runde, in der der Spieler gerade ist – nach dem Spielende oder Ausscheiden die zuletzt gespielte. */
  roundInfo(i) {
    const p = this.state.players[i];
    const r = this.state.finished || p.out ? Math.max(1, p.round) : p.round + 1;
    return `Runde ${Math.min(r, this.rounds)}/${this.rounds}`;
  }

  chips(i) {
    const p = this.state.players[i];
    const st = this.playerStats(i);
    return [p.out ? 'ausgeschieden' : this.roundInfo(i), `Ziel ${this.targetLabel(i)}`, `Treffer ${fmtPct(st.hitRate)}`, `Darts ${p.darts}`];
  }

  dartNote(d) {
    if (d.deferred || d.unknown) return null;
    return d.hit ? `✓ ${d.value ? fmtSigned(d.value) : 'Treffer'}` : 'kein Treffer';
  }

  turnInfo(sum) { return { value: fmtSigned(sum.turn.score), label: 'Punkte' }; }

  hint(sum) {
    if (sum.finished) return '';
    return `Ziel: ${sum.targetLabel} · ${this.roundInfo(sum.turn.player)}`;
  }

  /** Für die Scheibe: {number, hit} (number 'D'/'T' = ganzer Doppel-/Triple-Ring) oder null. */
  boardTarget() {
    const t = this.targetOf();
    if (!t || this.state.finished) return null;
    if (t.kind === 'num') return { number: t.n, hit: 'any' };
    if (t.kind === 'bull') return { number: 25, hit: 'any' };
    if (t.kind === 'double') return t.n ? { number: t.n, hit: 'double' } : { number: 'D', hit: 'double' };
    if (t.kind === 'triple') return t.n ? { number: t.n, hit: 'triple' } : { number: 'T', hit: 'triple' };
    return null;
  }

  statRows() {
    return [['Punkte', 'score'], ['Darts', 'darts'], ['Treffer', 'hits'], ['Trefferquote', 'hitRate'], ['Beste Runde', 'bestRound'], ['Runden mit Treffer', 'roundsHit']];
  }

  avgBox(i) {
    const st = this.playerStats(i);
    const p = this.state.players[i];
    return {
      title: TRAINING_MODES[this.config.mode].name,
      big: String(p.score),
      bigLabel: 'Punkte',
      cells: [
        ['Ziel', this.targetLabel(i)],
        ['Runde', this.roundInfo(i).replace('Runde ', '')],
        ['Treffer / Darts', `${st.hits} / ${st.darts}`],
        ['Trefferquote', fmtPct(st.hitRate)],
        ['Beste Runde', String(st.bestRound)],
        ['Runden mit Treffer', String(st.roundsHit)],
      ],
    };
  }

  /**
   * Ansage, sobald die Aufnahme fertig ist (vor „Weiter“ – die Rundenregel ist dann noch nicht angewendet,
   * deshalb wird sie hier vorausberechnet). null = übliche Punkte-Ansage.
   */
  speech(sum, lang) {
    const t = this.state.turn;
    return t.pts ? String(t.pts) : lang === 'en' ? 'No score' : 'Keine Punkte';
  }

  /** Text für Verlauf/Lobby. */
  static describe(cfg) { return TRAINING_MODES[cfg.mode]?.name || cfg.mode; }
}

// ---------- Highscore ----------
export class HighscoreGame extends RoundGame {
  constructor(config = {}, actions = []) { super({ ...TRAINING_DEFAULTS, ...config, mode: 'highscore' }, actions); }
  static fromJSON(d) { return new HighscoreGame(d.config, d.actions); }
  get rounds() { return Math.min(30, Math.max(1, Number(this.config.hsRounds) || 10)); }
  roundTarget(r) { return { kind: 'any', label: `Runde ${r + 1}` }; }
  dartValue(d) { return { pts: d.score, hit: d.score > 0 }; }
  targetLabel() { return 'alles'; }
  title() { return `Highscore · ${this.rounds} Aufnahmen`; }
  chips(i) {
    const p = this.state.players[i];
    return [this.roundInfo(i), `Ø ${fmtAvg(p.round ? p.points / p.round : null)} / Aufnahme`, `Beste ${p.best}`, `Darts ${p.darts}`];
  }
  dartNote() { return null; }
  hint(sum) { return sum.finished ? '' : this.roundInfo(sum.turn.player); }
  boardTarget() { return null; }
  statRows() { return [['Punkte', 'score'], ['Ø pro Aufnahme', 'perTurn'], ['Beste Aufnahme', 'bestRound'], ['Darts', 'darts'], ['100+', 's100'], ['140+', 's140'], ['180er', 's180']]; }
  playerStats(i) {
    const st = super.playerStats(i);
    const turns = this.state.turns.filter((t) => t.player === i);
    const n = turns.length;
    return {
      ...st, perTurn: n ? +(this.state.players[i].points / n).toFixed(1) : null, // nur fertige Aufnahmen
      s100: turns.filter((t) => t.score >= 100).length, s140: turns.filter((t) => t.score >= 140).length, s180: turns.filter((t) => t.score === 180).length,
      average: st.darts ? +((st.score / st.darts) * 3).toFixed(2) : null,
    };
  }
  avgBox(i) {
    const st = this.playerStats(i);
    return {
      title: 'Highscore', big: String(st.score), bigLabel: 'Punkte',
      cells: [
        ['Aufnahme', this.roundInfo(i).replace('Runde ', '')],
        ['Ø pro Aufnahme', fmtAvg(st.perTurn)],
        ['Beste Aufnahme', String(st.bestRound)],
        ['100+ / 140+', `${st.s100} / ${st.s140}`],
        ['180er', String(st.s180)],
        ['Darts', String(st.darts)],
      ],
    };
  }
  // Summe eintragen wie bei X01 (jede Zahl zählt)
  total(total, meta = {}) { return X01Game.prototype.total.call(this, total, meta); }
  applyTotal(a) {
    const s = this.state;
    const t = s.turn;
    const p = s.players[s.current];
    t.total = a.s;
    t.complete = true;
    t.dartsUsed = 3;
    t.actionIndices.push(this.actions.length - 1);
    t.pts = a.s;
    if (a.s > 0) { t.hits = 1; p.hits++; }
    p.score += a.s;
    p.darts += 3; p.legDarts += 3;
  }
  botAim() { return seg(20, 3); }
  static describe(cfg) { return `Highscore (${Number(cfg.hsRounds) || 10} Aufnahmen)`; }
}

// ---------- Shanghai ----------
export class ShanghaiGame extends RoundGame {
  constructor(config = {}, actions = []) { super({ ...TRAINING_DEFAULTS, ...config, mode: 'shanghai' }, actions); }
  static fromJSON(d) { return new ShanghaiGame(d.config, d.actions); }
  get rounds() { return Number(this.config.shRounds) === 20 ? 20 : 7; }
  roundTarget(r) { return { kind: 'num', n: r + 1, label: String(r + 1) }; }
  dartValue(d, t) { return d.number === t.n ? { pts: d.score, hit: true } : { pts: 0, hit: false }; }
  afterDart(turn, p, t) {
    if (!this.config.shWin || !t) return false;
    const mult = new Set(turn.darts.filter((d) => !d.deferred && !d.unknown && d.number === t.n).map((d) => d.multiplier));
    if (!(mult.has(1) && mult.has(2) && mult.has(3))) return false;
    turn.checkout = true; // „Shanghai“
    turn.shanghai = true;
    turn.complete = true;
    this.finishTurn();
    p.round++;
    this.finishGame(this.state.current);
    return true;
  }
  title() { return `Shanghai · 1–${this.rounds}${this.config.shWin ? ' · Shanghai gewinnt sofort' : ''}`; }
  botAim() { const t = this.targetOf(); return seg(t ? t.n : 20, 3); }
  speech(sum, lang) {
    if (this.state.turn.shanghai) return 'Shanghai!';
    return super.speech(sum, lang);
  }
  static describe(cfg) { return `Shanghai (1–${Number(cfg.shRounds) === 20 ? 20 : 7})`; }
}

// ---------- Halve-It ----------
export class HalveItGame extends RoundGame {
  constructor(config = {}, actions = []) { super({ ...TRAINING_DEFAULTS, ...config, mode: 'halveit' }, actions); }
  static fromJSON(d) { return new HalveItGame(d.config, d.actions); }
  get rounds() { return HALVE_IT_TARGETS.length; }
  roundTarget(r) {
    const x = HALVE_IT_TARGETS[r];
    if (x === 'D') return { kind: 'double', label: 'Doppel' };
    if (x === 'T') return { kind: 'triple', label: 'Triple' };
    if (x === 'B') return { kind: 'bull', label: 'Bull' };
    return { kind: 'num', n: x, label: String(x) };
  }
  dartValue(d, t) {
    const hit = t.kind === 'num' ? d.number === t.n
      : t.kind === 'double' ? d.multiplier === 2
      : t.kind === 'triple' ? d.multiplier === 3
      : t.kind === 'bull' ? d.number === 25 : false;
    return hit ? { pts: d.score, hit: true } : { pts: 0, hit: false };
  }
  endRound(t, p) {
    if (t.hits || t.pending) return; // offener, nicht erkannter Dart: „Weiter“ ist dann ohnehin gesperrt
    t.halved = true;
    p.score = Math.floor(p.score / 2);
  }
  title() { return 'Halve-It · 12 Runden'; }
  hint(sum) {
    if (sum.finished) return '';
    return `${super.hint(sum)} · kein Treffer = halbiert`;
  }
  statRows() { return [...super.statRows(), ['Mal halbiert', 'halved']]; }
  playerStats(i) { return { ...super.playerStats(i), halved: this.state.turns.filter((t) => t.player === i && t.halved).length }; }
  botAim() {
    const t = this.targetOf();
    if (!t) return seg(20, 1);
    if (t.kind === 'double') return seg(20, 2);
    if (t.kind === 'triple') return seg(20, 3);
    if (t.kind === 'bull') return seg(25, 1);
    return seg(t.n, 1); // sicher ins große Single-Feld – halbiert werden ist teuer
  }
  speech(sum, lang) {
    const t = this.state.turn;
    if (!t.hits && !t.pending) return lang === 'en' ? 'Halved' : 'Halbiert';
    return super.speech(sum, lang);
  }
  static describe() { return 'Halve-It'; }
}

// ---------- Bob's 27 ----------
export class Bobs27Game extends RoundGame {
  constructor(config = {}, actions = []) { super({ ...TRAINING_DEFAULTS, ...config, mode: 'bobs27' }, actions); }
  static fromJSON(d) { return new Bobs27Game(d.config, d.actions); }
  get rounds() { return this.config.bobsBull === false ? 20 : 21; }
  startPoints() { return 27; }
  roundTarget(r) { return r < 20 ? { kind: 'double', n: r + 1, label: `D${r + 1}` } : { kind: 'double', n: 25, label: 'Bull' }; }
  /** Wert des Ziels: Doppel = 2 × Zahl, Bull = 50. */
  targetValue(t) { return t.n === 25 ? 50 : t.n * 2; }
  dartValue(d, t) { return d.number === t.n && d.multiplier === 2 ? { pts: this.targetValue(t), hit: true } : { pts: 0, hit: false }; }
  endRound(t, p) {
    if (t.hits || t.pending) return;
    const tgt = this.roundTarget(t.round);
    t.penalty = this.targetValue(tgt);
    p.score -= t.penalty;
    if (p.score < 0 && !this.config.bobsMinus) p.out = true;
  }
  title() { return `Bob's 27 · D1–D20${this.config.bobsBull === false ? '' : ' + Bull'}${this.config.bobsMinus ? ' · weiter bei Minus' : ''}`; }
  hint(sum) {
    if (sum.finished) return '';
    const t = this.targetOf(sum.turn.player);
    return t ? `Ziel: ${t.label} · Treffer +${this.targetValue(t)}, keiner −${this.targetValue(t)} · ${this.roundInfo(sum.turn.player)}` : '';
  }
  statRows() { return [['Punkte', 'score'], ['Doppel getroffen', 'hits'], ['Doppel-Quote', 'hitRate'], ['Runden mit Treffer', 'roundsHit'], ['Geschafft bis', 'reached'], ['Darts', 'darts']]; }
  playerStats(i) {
    const st = super.playerStats(i);
    const p = this.state.players[i];
    const lastRound = Math.min(p.round, this.rounds) - 1;
    return { ...st, reached: lastRound >= 0 ? this.roundTarget(lastRound).label : '–' };
  }
  botAim() { const t = this.targetOf(); return seg(t ? t.n : 20, 2); }
  speech(sum, lang) {
    const t = this.state.turn;
    const p = this.state.players[t.player];
    if (t.recorded) return String(p.score);
    // Rundenregel vorausberechnen: ohne Treffer wird der Wert des Doppels abgezogen
    const after = t.hits ? p.score : p.score - this.targetValue(this.roundTarget(t.round));
    if (after < 0 && !this.config.bobsMinus) return lang === 'en' ? `${p.name} is out` : `${p.name} ist raus`;
    return String(after);
  }
  static describe(cfg) { return `Bob's 27${cfg.bobsBull === false ? '' : ' + Bull'}`; }
}

// =====================================================================================================
// 121 Checkout: X01-Wertung (Bust, Double Out), aber je Versuch begrenzt viele Aufnahmen
// =====================================================================================================

export class Checkout121Game extends X01Game {
  constructor(config = {}, actions = []) {
    // 121 ist Doppel-Training: immer Double Out und ohne Double In – egal, was für X01 eingestellt ist
    const c = { ...TRAINING_DEFAULTS, ...config, mode: new.target.MODE, outMode: 'double', inMode: 'single' };
    c.coStart = Math.min(170, Math.max(2, Number(c.coStart) || 121));
    super(c, actions);
  }
  static MODE = 'c121';
  static fromJSON(d) { return new Checkout121Game(d.config, d.actions); }
  get isTraining() { return true; }
  get rounds() { return Math.min(50, Math.max(1, Number(this.config.coRounds) || 10)); }
  get visits() { return Math.min(5, Math.max(1, Number(this.config.coVisits) || 3)); }

  /** Hat der Spieler alle Versuche hinter sich? */
  playerDone(p) { return p.round >= this.rounds; }

  /** Ziel des ersten Versuchs. */
  firstTarget() { return this.config.coStart; }
  /** Ziel nach einem beendeten Versuch (p.round ist schon weitergezählt). */
  nextTarget(p, ok) {
    if (ok) return Math.min(170, p.target + 1);
    return this.config.coFail === 'reset' ? this.config.coStart : p.target;
  }

  createPlayer(name) {
    const start = this.firstTarget();
    return {
      name, target: start, score: start, visits: 0, round: 0, successes: 0, highest: 0, attempts: [], attemptStart: 0,
      legs: 0, opened: true, out: false, darts: 0, legDarts: 0, points: 0, best: 0, checkouts: [], dartsAtDouble: 0, lastTurn: null,
    };
  }

  // X01-Wertung, ohne dass ein Checkout das Leg beendet
  applyDart(a) {
    const s = this.state;
    const cfg = this.config;
    const turn = s.turn;
    const p = s.players[s.current];
    if (a.unk) return pushUnknown(this, a);
    const d = seg(a.n, a.m);
    this.logDart(a, d);
    turn.darts.push({
      ...d, point: a.p, source: a.src, uncertain: !!a.u, reasons: a.why, corrected: !!a.corr, confirmed: !!a.ok, bounceOut: !!a.bo,
      rid: a.rid, confidence: a.c, errMm: a.e, method: a.mt, cams: a.k,
    });
    turn.actionIndices.push(this.actions.length - 1);
    p.darts++; p.legDarts++;
    if (turn.pending) {
      turn.darts[turn.darts.length - 1].deferred = true;
      if (turn.darts.length >= 3) turn.complete = true;
      return;
    }
    if (this.minCheckoutDarts(p.score) === 1) p.dartsAtDouble++;
    const rest = p.score - d.score;
    const fin = cfg.outMode === 'single' ? d.score > 0 : cfg.outMode === 'master' ? d.multiplier >= 2 : d.multiplier === 2;
    if (rest < 0 || (rest === 0 && !fin) || (rest === 1 && cfg.outMode !== 'single')) {
      turn.bust = true;
      turn.complete = true;
      p.score = turn.startScore;
      return;
    }
    p.score = rest;
    if (rest === 0) {
      turn.checkout = true;
      turn.complete = true;
      p.successes++;
      p.checkouts.push(p.target);
      p.highest = Math.max(p.highest, p.target);
      return;
    }
    if (turn.darts.length >= 3) turn.complete = true;
  }

  total() { return false; }
  applyTotal() {}

  applyAction(a) {
    if (a.type !== 'next') return super.applyAction(a);
    const s = this.state;
    const t = s.turn;
    const p = s.players[t.player];
    this.fillMissing();
    this.finishTurn();
    p.visits++;
    if (t.checkout || p.visits >= this.visits) {
      p.attempts.push({ target: p.target, ok: !!t.checkout, darts: p.darts - p.attemptStart });
      p.attemptStart = p.darts;
      p.round++;
      // Nach dem letzten Versuch gibt es kein neues Ziel – Ziel und Rest des letzten Versuchs bleiben stehen
      if (!this.playerDone(p)) {
        p.target = this.nextTarget(p, !!t.checkout);
        p.score = p.target;
        p.visits = 0;
      }
    }
    if (s.players.every((q) => this.playerDone(q))) {
      s.finished = true;
      const order = s.players.map((_, i) => i).sort((a, b) => {
        const A = s.players[a], B = s.players[b];
        return B.successes - A.successes || B.highest - A.highest || A.darts - B.darts || a - b;
      });
      s.winner = order[0];
      s.players[order[0]].legs = 1;
      s.tie = order.length > 1 && s.players[order[0]].successes === s.players[order[1]].successes && s.players[order[0]].highest === s.players[order[1]].highest;
      return;
    }
    for (let k = 1; k <= s.players.length; k++) {
      const j = (s.current + k) % s.players.length;
      if (!this.playerDone(s.players[j])) { s.current = j; break; }
    }
    this.startTurn();
  }

  startTurn() {
    super.startTurn();
    const p = this.state.players[this.state.current];
    this.state.turn.attemptVisit = p.visits + 1;
    this.state.turn.target = p.target;
  }

  playerStats(i) {
    const p = this.state.players[i];
    const att = p.attempts.length;
    return {
      ...NEUTRAL_X01,
      mode: this.config.mode, darts: p.darts, legs: p.legs, legDarts: p.legDarts,
      successes: p.successes, attempts: att, successRate: att ? +((p.successes / att) * 100).toFixed(1) : null,
      highest: p.highest || null, target: p.target, result: p.highest || 0,
      checkouts: p.successes, dartsAtDouble: p.dartsAtDouble,
      checkoutPct: p.dartsAtDouble ? +((p.successes / p.dartsAtDouble) * 100).toFixed(1) : null,
      hitRate: att ? +((p.successes / att) * 100).toFixed(1) : null,
    };
  }

  summary() {
    const sum = super.summary();
    const s = this.state;
    sum.mode = this.config.mode;
    sum.players = sum.players.map((pl, i) => ({ ...pl, display: s.players[i].score, target: s.players[i].target, successes: s.players[i].successes }));
    sum.target = s.players[sum.turn.player].target;
    sum.tie = !!s.tie;
    return sum;
  }

  // ---------- Anzeige ----------
  dartsLeft(i = this.state.current) {
    const p = this.state.players[i];
    if (this.playerDone(p)) return 0;
    const t = this.state.turn;
    const inTurn = t.player === i && !t.recorded ? t.darts.length : 0;
    return (this.visits - p.visits) * 3 - inTurn;
  }
  title() { return `121 Checkout · Start ${this.config.coStart} · ${this.rounds} Versuche · ${this.visits * 3} Darts · ${label121Fail[this.config.coFail] || label121Fail.stay}`; }
  chips(i) {
    const p = this.state.players[i];
    return [`Ziel ${p.target}`, `Versuch ${Math.min(p.round + 1, this.rounds)}/${this.rounds}`, `Geschafft ${p.successes}`, `Darts übrig ${Math.max(0, this.dartsLeft(i))}`];
  }
  dartNote() { return null; }
  turnInfo(sum) { return { value: String(sum.turn.score), label: `Aufnahme ${this.state.turn.attemptVisit || 1}/${this.visits}` }; }
  hint(sum) {
    if (sum.finished) return '';
    const i = sum.turn.player;
    const route = sum.checkout ? ` · Weg: ${sum.checkout.join(' · ')}` : '';
    return `Ziel ${this.state.players[i].target} · noch ${Math.max(0, this.dartsLeft(i))} Darts${route}`;
  }
  boardTarget() { return null; }
  statRows() { return [['Geschafft', 'successes'], ['Versuche', 'attempts'], ['Erfolgsquote', 'successRate'], ['Höchstes geschafft', 'highest'], ['Darts aufs Doppel', 'dartsAtDouble'], ['Darts', 'darts']]; }
  avgBox(i) {
    const st = this.playerStats(i);
    const p = this.state.players[i];
    return {
      title: '121 Checkout', big: String(p.target), bigLabel: this.playerDone(p) ? 'letztes Ziel' : 'aktuelles Ziel',
      cells: [
        ['Rest', String(p.score)],
        ['Darts übrig', String(Math.max(0, this.dartsLeft(i)))],
        ['Geschafft / Versuche', `${st.successes} / ${st.attempts}`],
        ['Erfolgsquote', fmtPct(st.successRate)],
        ['Höchstes geschafft', st.highest ? String(st.highest) : '–'],
        ['Darts aufs Doppel', String(st.dartsAtDouble)],
      ],
    };
  }
  speech(sum, lang) {
    if (this.state.turn.checkout) return lang === 'en' ? 'Checkout' : 'Geschafft'; // ein Versuch ist kein Leg
    return null; // sonst übliche X01-Ansage (Punkte, Überworfen)
  }
  static describe(cfg) { return `121 Checkout (Start ${Number(cfg.coStart) || 121})`; }
}

// =====================================================================================================
// Checkout-Trainer: zufällige Finishes, alle Spieler bekommen dieselbe Folge (aus der Spiel-ID, also auch
// nach Rückgängig, Neuladen und im Online-Spiel gleich). Wertung wie bei 121, Auswertung je Bereich.
// =====================================================================================================

/** Kleine, feste Hash-Funktion (FNV-1a) → ganze Zahl; für die reproduzierbare Zufallsfolge. */
function hash32(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13;
  return h >>> 0;
}

/** Alle Finishes eines Bereichs, die mit 3 Darts gehen (ohne 159, 162, 163, 165, 166, 168, 169). */
const poolCache = new Map();
export function checkoutPool(range = 'all') {
  const key = CT_RANGES[range] ? range : 'all';
  if (!poolCache.has(key)) {
    const [lo, hi] = CT_RANGES[key];
    const list = [];
    for (let n = lo; n <= hi; n++) if (checkoutRoute(n, 3, 'double')) list.push(n);
    poolCache.set(key, list);
  }
  return poolCache.get(key);
}

export class CheckoutTrainerGame extends Checkout121Game {
  static MODE = 'cotrain';
  constructor(config = {}, actions = []) {
    const c = { ...config };
    c.ctRange = CT_RANGES[c.ctRange] ? c.ctRange : 'all';
    super(c, actions);
  }
  static fromJSON(d) { return new CheckoutTrainerGame(d.config, d.actions); }
  get rounds() { return Math.min(100, Math.max(1, Number(this.config.ctRounds) || 20)); }
  get visits() { return Math.min(3, Math.max(1, Number(this.config.ctVisits) || 1)); }

  /** Finish für Versuch k – für alle Spieler gleich; nie zweimal hintereinander dieselbe Zahl. */
  targetFor(k) {
    const pool = checkoutPool(this.config.ctRange);
    const pick = (j) => pool[hash32(`${this.config.id}|${this.config.ctRange}|${j}`) % pool.length];
    const t = pick(k);
    if (k > 0 && pool.length > 1 && t === this.targetFor(k - 1)) return pool[(pool.indexOf(t) + 1 + (hash32(`${this.config.id}|x|${k}`) % (pool.length - 1))) % pool.length];
    return t;
  }
  firstTarget() { return this.targetFor(0); }
  nextTarget(p) { return this.targetFor(p.round); }

  playerStats(i) {
    const st = super.playerStats(i);
    const p = this.state.players[i];
    const ok = p.attempts.filter((a) => a.ok);
    const buckets = CT_BUCKETS.map(([lo, hi]) => {
      const inB = p.attempts.filter((a) => a.target >= lo && a.target <= hi);
      return { lo, hi, n: inB.length, ok: inB.filter((a) => a.ok).length };
    });
    const out = {
      ...st,
      result: st.successRate ?? 0,
      dartsPerCheckout: ok.length ? +(ok.reduce((a, x) => a + x.darts, 0) / ok.length).toFixed(1) : null,
      buckets,
    };
    for (const b of buckets) out[`b${b.lo}`] = b.n ? `${b.ok}/${b.n}` : null;
    return out;
  }

  title() {
    return `Checkout-Trainer · ${CT_RANGE_LABEL[this.config.ctRange]} · ${this.rounds} Finishes · ${this.visits === 1 ? '3 Darts' : `${this.visits * 3} Darts`} je Finish`;
  }
  chips(i) {
    const p = this.state.players[i];
    const st = this.playerStats(i);
    return [`Finish ${p.target}`, `Versuch ${Math.min(p.round + 1, this.rounds)}/${this.rounds}`, `Geschafft ${p.successes}${st.successRate != null ? ` (${fmtPct(st.successRate)})` : ''}`, `Darts übrig ${Math.max(0, this.dartsLeft(i))}`];
  }
  turnInfo(sum) { return { value: String(sum.turn.score), label: this.visits > 1 ? `Aufnahme ${this.state.turn.attemptVisit || 1}/${this.visits}` : 'Aufnahme' }; }
  hint(sum) {
    if (sum.finished) return '';
    const i = sum.turn.player;
    const route = sum.checkout ? ` · Weg: ${sum.checkout.join(' · ')}` : '';
    return `Finish ${this.state.players[i].target} · noch ${Math.max(0, this.dartsLeft(i))} Darts${route}`;
  }
  statRows() {
    return [['Geschafft', 'successes'], ['Versuche', 'attempts'], ['Erfolgsquote', 'successRate'], ['Ø Darts je Checkout', 'dartsPerCheckout'],
      ['Höchstes Finish geschafft', 'highest'], ...CT_BUCKETS.map(([lo, hi]) => [`Finishes ${lo}–${hi}`, `b${lo}`])];
  }
  avgBox(i) {
    const st = this.playerStats(i);
    const p = this.state.players[i];
    return {
      title: 'Checkout-Trainer', big: String(p.target), bigLabel: this.playerDone(p) ? 'letztes Finish' : 'aktuelles Finish',
      cells: [
        ['Rest', String(p.score)],
        ['Darts übrig', String(Math.max(0, this.dartsLeft(i)))],
        ['Geschafft / Versuche', `${st.successes} / ${st.attempts}`],
        ['Erfolgsquote', fmtPct(st.successRate)],
        ['Ø Darts je Checkout', fmtAvg(st.dartsPerCheckout)],
        ['Höchstes geschafft', st.highest ? String(st.highest) : '–'],
      ],
    };
  }
  static describe(cfg) { return `Checkout-Trainer (${CT_RANGE_LABEL[cfg.ctRange] || CT_RANGE_LABEL.all}, ${Number(cfg.ctRounds) || 20} Finishes)`; }
}

const CLASSES = { cotrain: CheckoutTrainerGame, c121: Checkout121Game, bobs27: Bobs27Game, shanghai: ShanghaiGame, halveit: HalveItGame, highscore: HighscoreGame };

/** Spiel zu einem dieser Modi (oder null). */
export function createTrainingGame(config, actions = []) {
  const C = CLASSES[config?.mode];
  return C ? new C(config, actions) : null;
}

/** Text für Verlauf und Anzeigen. */
export function describeTraining(cfg) { return CLASSES[cfg?.mode]?.describe(cfg) || ''; }

/** Lobby-Schlüssel fürs Online-Schnellspiel (nur gleiche Regeln treffen sich). */
export function trainingLobbyKey(g) {
  switch (g.mode) {
    case 'c121': return `c121-${Number(g.coStart) || 121}-${Number(g.coRounds) || 10}-${Number(g.coVisits) || 3}-${g.coFail === 'reset' ? 'r' : 's'}`;
    case 'bobs27': return `b27${g.bobsBull === false ? '' : '-b'}${g.bobsMinus ? '-m' : ''}`;
    case 'shanghai': return `sh-${Number(g.shRounds) === 20 ? 20 : 7}${g.shWin ? '-w' : ''}`;
    case 'halveit': return 'hi';
    case 'highscore': return `hs-${Number(g.hsRounds) || 10}`;
    case 'cotrain': return `ct-${CT_RANGES[g.ctRange] ? g.ctRange : 'all'}-${Number(g.ctRounds) || 20}-${Number(g.ctVisits) || 1}`;
    default: return null;
  }
}
