// Ausbullen: Wer beginnt? Jeder wirft einen Dart auf die Mitte, der Nähere beginnt.
//
// Regeln:
//  • Landen die besten Darts im selben Bull-Feld (beide 50 oder beide 25), wird neu geworfen –
//    in umgekehrter Reihenfolge (übliche Turnierregel).
//  • Ist der Abstandsunterschied kleiner als die Messunsicherheit beider Würfe, wird ebenfalls
//    neu geworfen. Das System entscheidet nie „auf gut Glück“.
//  • Ein unsicher erkannter Wurf wird nicht gewertet: neu werfen oder Stelle von Hand antippen.

import { RADII } from './board.js';

export const TIE_EXTRA_MM = 0.5;

function bullZone(dist) {
  if (dist <= RADII.bull) return 50;
  if (dist <= RADII.outerBull) return 25;
  return 0;
}

export class BullOff {
  /** @param {{name:string}[]} players */
  constructor(players) {
    this.players = players;
    this.round = 1;
    this.order = players.map((_, i) => i);
    this.throws = new Map(); // Spielerindex → {dist, point, errMm, source}
    this.rounds = [];
    this.result = null;
  }

  /** Wer wirft als Nächstes? null = Runde vollständig. */
  get current() {
    if (this.result?.decided) return null;
    return this.order.find((i) => !this.throws.has(i)) ?? null;
  }

  /**
   * Wurf eintragen.
   * @param {{point:{x,y}|null, errMm?:number, source?:string, uncertain?:boolean}} t point = null → Scheibe verfehlt
   * @returns {{ok:boolean, reason?:string, result?:object}}
   */
  record(t) {
    const i = this.current;
    if (i === null) return { ok: false, reason: 'Runde bereits vollständig' };
    if (t.uncertain) return { ok: false, reason: 'Wurf nicht sicher erkannt – neu werfen oder Stelle antippen' };
    const dist = t.point ? Math.hypot(t.point.x, t.point.y) : Infinity;
    this.throws.set(i, { dist, point: t.point || null, errMm: Number.isFinite(t.errMm) ? t.errMm : 0, source: t.source || 'manual' });
    if (this.current === null) this.result = this.evaluate();
    return { ok: true, result: this.result };
  }

  /** Letzten Wurf der Runde zurücknehmen. */
  undo() {
    const thrown = this.order.filter((i) => this.throws.has(i));
    if (!thrown.length) return false;
    this.throws.delete(thrown[thrown.length - 1]);
    if (this.result) this.rounds.pop(); // die Auswertung dieser Runde gilt nicht mehr
    this.result = null;
    return true;
  }

  evaluate() {
    const list = this.order.map((i) => ({ i, ...this.throws.get(i) })).sort((a, b) => a.dist - b.dist);
    const best = list[0];
    let tied;
    let reason;
    if (!Number.isFinite(best.dist)) {
      tied = list.map((t) => t.i);
      reason = 'Alle haben die Scheibe verfehlt';
    } else if (bullZone(best.dist) && list.filter((t) => bullZone(t.dist) === bullZone(best.dist)).length > 1) {
      tied = list.filter((t) => bullZone(t.dist) === bullZone(best.dist)).map((t) => t.i);
      reason = `Gleiches Bull-Feld (${bullZone(best.dist)})`;
    } else {
      tied = list.filter((t) => t.dist - best.dist <= best.errMm + t.errMm + TIE_EXTRA_MM).map((t) => t.i);
      reason = tied.length > 1 ? 'Zu knapp für eine sichere Entscheidung' : null;
    }
    this.rounds.push({ round: this.round, throws: list.map((t) => ({ player: t.i, dist: t.dist, errMm: t.errMm, source: t.source })) });
    if (tied.length > 1) {
      return { decided: false, tie: tied, reason, ranking: list };
    }
    return { decided: true, winner: best.i, ranking: list, margin: list[1] ? list[1].dist - best.dist : null };
  }

  /** Nach einem Gleichstand: nur die Beteiligten werfen neu, in umgekehrter Reihenfolge. */
  rethrow() {
    if (!this.result || this.result.decided) return false;
    this.order = this.order.filter((i) => this.result.tie.includes(i)).reverse();
    this.throws.clear();
    this.result = null;
    this.round++;
    return true;
  }
}
