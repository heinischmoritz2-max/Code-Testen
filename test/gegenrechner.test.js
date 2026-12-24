// Gegenrechner: eine zweite, unabhängig geschriebene und bewusst einfache Auswertung der Spielregeln.
// Zufällige Spiele mit Rückgängig und Korrekturen laufen durch beide – jede Abweichung ist ein Rechenfehler.
// Mehr Spiele: SPIELE=5000 node --test test/gegenrechner.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../js/atc.js';
import { parseSegment, seg } from '../js/board.js';
import { checkoutRoute } from '../js/game.js';

const SPIELE = Number(process.env.SPIELE) || 150;
const zufall = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

/** Eingaben auf Aufnahmen verteilen: Was nach dem Ende einer Aufnahme kommt, fällt weg (wie bei einer nachträglichen Korrektur). */
function werte(log, spieler, neu) {
  const R = neu(); let i = 0; // R: Regelwerk mit wurf(), ende(), leg …
  const gueltig = [];
  while (i < log.length) {
    if (R.fertig) break;
    const e = log[i++];
    if (e === 'weiter') { gueltig.push(e); if (R.legAus) R.neuesLeg(); else R.wechsel(); continue; }
    if (R.legAus || R.zu) continue;
    if (e[0] === 'Σ') { if (R.inAufnahme) continue; gueltig.push(e); R.summe(e[1]); continue; }
    gueltig.push(e); R.wurf(e[0], e[1]);
  }
  return { R, gueltig };
}

// Alle Würfe der Scheibe; daraus durch reines Ausprobieren: mögliche Summen und die kürzeste Zahl Darts für einen Checkout
const FELDER = [[0, 0], [25, 1], [25, 2], ...Array.from({ length: 20 }, (_, i) => [1, 2, 3].map((m) => [i + 1, m])).flat()];
const WERTE = [...new Set(FELDER.map(([n, m]) => n * m))];
const SUMMEN = new Set(WERTE.flatMap((a) => WERTE.flatMap((b) => WERTE.map((c) => a + b + c))));
const ausWerte = (out) => [...new Set(FELDER.filter(([, m]) => (out === 'single' ? m >= 1 : out === 'master' ? m >= 2 : m === 2)).map(([n, m]) => n * m))];
const KURZ = Object.fromEntries(['double', 'master', 'single'].map((out) => {
  const l = new Map(); const letzte = ausWerte(out); const setze = (r, d) => { if (!l.has(r) || l.get(r) > d) l.set(r, d); };
  for (const z of letzte) { setze(z, 1); for (const a of WERTE) { setze(a + z, 2); for (const b of WERTE) setze(a + b + z, 3); } }
  return [out, l];
}));

/** Gemeinsames: wer ist dran, Legs, Sätze, Darts. */
class Runde {
  constructor(n, legs, saetze) {
    Object.assign(this, { n, zielLegs: legs, zielSaetze: saetze, dran: 0, anwurf: 0, satzAnwurf: 0, legAus: false, zu: false, fertig: false, sieger: null, inAufnahme: 0, darts: Array(n).fill(0), vorLeg: Array(n).fill(0), legs: Array(n).fill(0), satzLegs: Array(n).fill(0), saetze: Array(n).fill(0), satzAus: false });
    this.start();
  }
  start() { this.inAufnahme = 0; this.zu = false; this.beginn?.(); }
  zaehl() { this.darts[this.dran]++; if (++this.inAufnahme === 3) this.zu = true; }
  wechsel() {
    if (!this.zu) this.darts[this.dran] += 3 - this.inAufnahme; // nicht geworfene Darts zählen als daneben
    this.dran = (this.dran + 1) % this.n; this.start();
  }
  legFuer(i) {
    this.legs[i]++; this.satzLegs[i]++; this.legAus = true; this.zu = true;
    if (this.satzLegs[i] === this.zielLegs) { this.saetze[i]++; this.satzAus = true; if (this.saetze[i] === this.zielSaetze) { this.fertig = true; this.sieger = i; } }
  }
  neuesLeg() {
    this.legAus = false; this.vorLeg = [...this.darts];
    if (this.satzAus) { this.satzAus = false; this.satzLegs.fill(0); this.satzAnwurf = (this.satzAnwurf + 1) % this.n; this.anwurf = this.satzAnwurf; } else this.anwurf = (this.anwurf + 1) % this.n;
    this.dran = this.anwurf; this.leeren(); this.start();
  }
}

class RegelX01 extends Runde {
  constructor(c) { super(c.players.length, c.legsToWin, c.setsToWin); this.c = c; this.geworfen = Array(this.n).fill(0); this.checkouts = this.geworfen.map(() => []); this.hoechste = this.geworfen.map(() => 0); this.zahl180 = this.geworfen.map(() => 0); this.leeren(); this.start(); }
  leeren() { this.rest = Array(this.n).fill(this.c.startScore); this.drin = Array(this.n).fill(this.c.inMode !== 'double'); }
  beginn() { if (!this.rest) return; this.vorher = this.rest[this.dran]; this.drinVorher = this.drin[this.dran]; this.verbucht = false; }
  buche(punkte) { if (this.verbucht) return; this.verbucht = true; this.geworfen[this.dran] += punkte; this.hoechste[this.dran] = Math.max(this.hoechste[this.dran], punkte); if (punkte === 180) this.zahl180[this.dran]++; }
  wechsel() { this.buche(this.vorher - this.rest[this.dran]); super.wechsel(); }
  wurf(n, m) {
    const i = this.dran; this.zaehl();
    if (!this.drin[i]) { if (m !== 2) return; this.drin[i] = true; }
    const neu = this.rest[i] - n * m, out = this.c.outMode;
    const letzterGut = out === 'single' ? n * m > 0 : out === 'master' ? m >= 2 : m === 2;
    if (neu < 0 || (neu === 0 && !letzterGut) || (neu === 1 && out !== 'single')) { this.rest[i] = this.vorher; this.drin[i] = this.drinVorher; this.zu = true; this.ueberworfen = true; return; }
    this.rest[i] = neu;
    if (neu === 0) { this.buche(this.vorher); this.checkouts[i].push(this.vorher); this.legFuer(i); }
  }
}

RegelX01.prototype.summe = function summe(s) { // Aufnahme als Summe: 3 Darts, beim Checkout so viele wie mindestens nötig
  const i = this.dran, rest = this.rest[i] - s, out = this.c.outMode;
  if (rest === 0 && KURZ[out].has(s)) { this.darts[i] += KURZ[out].get(s); this.drin[i] = true; this.rest[i] = 0; this.buche(this.vorher); this.checkouts[i].push(this.vorher); this.legFuer(i); return; }
  this.darts[i] += 3; this.zu = true;
  if (rest <= 0 || (rest === 1 && out !== 'single')) return; // überworfen
  if (s > 0) this.drin[i] = true;
  this.rest[i] = rest;
};

class RegelCricket extends Runde {
  constructor(c) { super(c.players.length, c.legsToWin, 1); this.c = c; this.leeren(); }
  leeren() { this.treffer = Array.from({ length: this.n }, () => ({ 15: 0, 16: 0, 17: 0, 18: 0, 19: 0, 20: 0, 25: 0 })); this.punkte = Array(this.n).fill(0); }
  wurf(n, m) {
    const i = this.dran; this.zaehl();
    if (!(n in this.treffer[i]) || !m) return;
    for (let k = 0; k < m; k++) { // jeder Strich einzeln
      if (this.treffer[i][n] < 3) { this.treffer[i][n]++; continue; }
      const offen = this.treffer.map((t, j) => j).filter((j) => j !== i && this.treffer[j][n] < 3);
      if (this.c.cricketVariant === 'cutthroat') for (const j of offen) this.punkte[j] += n; else if (offen.length) this.punkte[i] += n;
    }
    for (let k = 0; k < this.n; k++) {
      const j = (i + k) % this.n;
      if (Object.values(this.treffer[j]).some((x) => x < 3)) continue;
      const besser = this.c.cricketVariant === 'cutthroat' ? (x) => x < this.punkte[j] : (x) => x > this.punkte[j];
      if (!this.punkte.some((x, a) => a !== j && besser(x))) { this.legFuer(j); return; }
    }
  }
}

class RegelAtc extends Runde {
  constructor(c) { super(c.players.length, c.legsToWin, 1); this.c = c; this.leeren(); }
  leeren() { this.ziel = Array(this.n).fill(1); } // 1–20, 21 = Bull, 22 = durch
  wurf(n, m) {
    const i = this.dran, z = this.ziel[i], { atcHit: art, atcBull, atcJump } = this.c; this.zaehl();
    if (n !== (z === 21 ? 25 : z) || !m) return;
    if (z === 21 ? art !== 'any' && m !== 2 : (art === 'double' && m !== 2) || (art === 'triple' && m !== 3)) return;
    this.ziel[i] = z === 21 ? 22 : Math.min(21, z + (atcJump ? m : 1)); // Springen endet spätestens hinter der 20
    if (this.ziel[i] === (atcBull ? 22 : 21)) this.legFuer(i);
  }
}

/** Rundenspiele: jede Aufnahme eine Runde. punkte(runde, n, m) → Punkte oder null (kein Treffer); strafe(i, runde) ohne Treffer. */
class RegelRunden extends Runde {
  constructor(c, runden, start = 0) { super(c.players.length, 1, 1); this.c = c; this.runden = runden; this.stand = Array(this.n).fill(start); this.runde = Array(this.n).fill(0); this.volltreffer = Array(this.n).fill(0); this.raus = Array(this.n).fill(false); }
  beginn() { this.getroffen = 0; this.arten = new Set(); }
  wurf(n, m) {
    const i = this.dran; this.zaehl(); const p = n && m ? this.punkte(this.runde[i], n, m) : null;
    if (p === null) return;
    this.getroffen++; this.volltreffer[i]++; this.stand[i] += p; this.arten.add(m);
    if (this.shanghai && this.arten.size === 3) { this.runde[i]++; this.ende(i); }
  }
  strafe() {}
  ende(i) { this.fertig = true; this.zu = true; this.sieger = i; this.legs[i] = 1; }
  wechsel() {
    const i = this.dran; if (!this.zu) this.darts[i] += 3 - this.inAufnahme;
    if (!this.getroffen) this.strafe(i, this.runde[i]);
    this.runde[i]++;
    const kann = (j) => !this.raus[j] && this.runde[j] < this.runden;
    for (let k = 1; k <= this.n; k++) { const j = (i + k) % this.n; if (kann(j)) { this.dran = j; this.start(); return; } }
    let best = 0; const vor = (a, b) => this.stand[a] !== this.stand[b] ? this.stand[a] > this.stand[b] : this.volltreffer[a] !== this.volltreffer[b] ? this.volltreffer[a] > this.volltreffer[b] : this.darts[a] < this.darts[b];
    for (let j = 1; j < this.n; j++) if (vor(j, best)) best = j;
    this.ende(best);
  }
}
class RegelHighscore extends RegelRunden { constructor(c) { super(c, c.hsRounds); } punkte(r, n, m) { return n * m; } }
class RegelShanghai extends RegelRunden { constructor(c) { super(c, c.shRounds); this.shanghai = c.shWin; } punkte(r, n, m) { return n === r + 1 ? n * m : null; } }
class RegelHalveIt extends RegelRunden {
  constructor(c) { super(c, 12); }
  punkte(r, n, m) { const z = ['12', '13', '14', 'Doppel', '15', '16', '17', 'Triple', '18', '19', '20', '25'][r]; return (z === 'Doppel' ? m === 2 : z === 'Triple' ? m === 3 : String(n) === z) ? n * m : null; }
  strafe(i) { this.stand[i] = Math.floor(this.stand[i] / 2); }
}
class RegelBob extends RegelRunden {
  constructor(c) { super(c, c.bobsBull ? 21 : 20, 27); }
  feld(r) { return r === 20 ? 25 : r + 1; }
  punkte(r, n, m) { return n === this.feld(r) && m === 2 ? 2 * n : null; }
  strafe(i, r) { this.stand[i] -= 2 * this.feld(r); if (this.stand[i] < 0 && !this.c.bobsMinus) this.raus[i] = true; }
}
class Regel121 extends Runde {
  constructor(c) { super(c.players.length, 1, 1); Object.assign(this, { c, ziel: Array(this.n).fill(c.coStart), versuche: Array(this.n).fill(0), aufnahmen: Array(this.n).fill(0), geschafft: this.darts.map(() => []) }); this.rest = [...this.ziel]; this.start(); }
  beginn() { if (this.rest) { this.vorher = this.rest[this.dran]; this.aus = false; } }
  wurf(n, m) {
    const i = this.dran; this.zaehl(); const neu = this.rest[i] - n * m;
    if (neu < 0 || neu === 1 || (neu === 0 && m !== 2)) { this.rest[i] = this.vorher; this.zu = true; this.vorbei = true; return; }
    this.rest[i] = neu; if (neu === 0) { this.aus = true; this.zu = true; this.geschafft[i].push(this.ziel[i]); }
  }
  wechsel() {
    const i = this.dran; if (!this.zu) this.darts[i] += 3 - this.inAufnahme;
    this.aufnahmen[i]++;
    if (this.aus || this.aufnahmen[i] === this.c.coVisits) {
      this.versuche[i]++;
      if (this.versuche[i] < this.c.coRounds) { this.ziel[i] = this.aus ? Math.min(170, this.ziel[i] + 1) : this.c.coFail === 'reset' ? this.c.coStart : this.ziel[i]; this.rest[i] = this.ziel[i]; this.aufnahmen[i] = 0; }
    }
    for (let k = 1; k <= this.n; k++) { const j = (i + k) % this.n; if (this.versuche[j] < this.c.coRounds) { this.dran = j; this.start(); return; } }
    const hoch = (j) => Math.max(0, ...this.geschafft[j]); let best = 0;
    const vor = (a, b) => this.geschafft[a].length !== this.geschafft[b].length ? this.geschafft[a].length > this.geschafft[b].length : hoch(a) !== hoch(b) ? hoch(a) > hoch(b) : this.darts[a] < this.darts[b];
    for (let j = 1; j < this.n; j++) if (vor(j, best)) best = j;
    this.fertig = true; this.zu = true; this.sieger = best; this.legs[best] = 1;
  }
}

const runden = (g, R) => { const p = g.state.players; assert.deepEqual(p.map((x) => x.score), R.stand, 'Punkte'); assert.deepEqual(p.map((x) => x.round), R.runde, 'Runde'); assert.deepEqual(p.map((x) => x.hits), R.volltreffer, 'Treffer'); assert.deepEqual(p.map((x) => x.out), R.raus, 'ausgeschieden'); };
const vergleich = {
  highscore: runden, shanghai: runden, halveit: runden, bobs27: runden,
  c121: (g, R) => { const p = g.state.players; assert.deepEqual(p.map((x) => x.score), R.rest, 'Rest'); assert.deepEqual(p.map((x) => x.target), R.ziel, 'Ziel'); assert.deepEqual(p.map((x) => x.round), R.versuche, 'Versuche'); assert.deepEqual(p.map((x) => x.checkouts), R.geschafft, 'geschafft'); },
  x01: (g, R) => { const s = g.state; assert.deepEqual(s.players.map((p) => p.score), R.rest, 'Rest'); assert.deepEqual(s.players.map((p) => p.sets || 0), R.saetze, 'Sätze'); assert.deepEqual(s.players.map((p) => p.checkouts), R.checkouts, 'Checkouts'); assert.deepEqual(s.players.map((p) => p.points), R.geworfen, 'Punkte'); assert.deepEqual(s.players.map((p) => p.best), R.hoechste, 'beste Aufnahme'); assert.deepEqual(s.players.map((_, i) => g.playerStats(i).s180), R.zahl180, '180er'); },
  cricket: (g, R) => { assert.deepEqual(g.state.players.map((p) => p.score), R.punkte, 'Punkte'); assert.deepEqual(g.state.players.map((p) => ({ ...p.marks })), R.treffer, 'Treffer'); },
  atc: (g, R) => { assert.deepEqual(g.state.players.map((p) => p.idx + 1), R.ziel, 'Ziel'); },
};

function spielen(mode, neu, regel, seedStart) {
  let beendet = 0, eingaben = 0;
  for (let nr = 0; nr < SPIELE; nr++) {
    const z = zufall(seedStart + nr); const w = (a) => a[Math.floor(z() * a.length)];
    const c = { mode, players: ['A', 'B', 'C', 'D'].slice(0, w([1, 2, 2, 3, 4])), legsToWin: w([1, 1, 2, 3]), setsToWin: 1, ...neu(w) };
    const g = createGame(c); let log = [];
    const pruefe = () => {
      const { R, gueltig } = werte(log, c.players.length, () => new regel(c)); log = gueltig;
      const s = g.state, wo = `${mode} Spiel ${seedStart + nr}, Eingabe ${log.length}: ${JSON.stringify(c)}`;
      try {
        assert.equal(s.finished, R.fertig, 'fertig'); assert.equal(s.winner, R.sieger, 'Sieger'); assert.equal(s.legOver, R.legAus, 'Leg zu Ende'); assert.equal(g.canThrow(), !R.zu && !R.legAus && !R.fertig, 'darf werfen');
        assert.equal(R.fertig || s.current === R.dran, true, 'dran'); assert.deepEqual(s.players.map((p) => p.legs), R.legs, 'Legs'); assert.deepEqual(s.players.map((p) => p.darts), R.darts, 'Darts');
        if (['x01', 'cricket', 'atc'].includes(mode)) assert.deepEqual(s.players.map((p) => p.legDarts), R.darts.map((d, i) => d - R.vorLeg[i]), 'Darts im Leg');
        vergleich[mode](g, R);
      } catch (e) { e.message = `${e.message}\n${wo}\n${log.slice(-12).join(' ')}`; throw e; }
      return R;
    };
    for (let k = 0; k < 400 && !g.state.finished; k++) {
      eingaben++; const r = z();
      if (r < 0.03 && log.length) { g.undo(); log.pop(); } else if (r < 0.06 && g.state.turn.darts.length && !g.state.legOver) {
        const i = Math.floor(z() * g.state.turn.darts.length), d = wurf(z, g, mode); if (g.correct(i, seg(...d))) log[log.length - g.state.turn.actionIndices.length + i < 0 ? 0 : stelle(log, i)] = d;
      } else if (mode === 'x01' && g.canThrow() && !g.state.turn.darts.length && r < 0.3) {
        const rest = g.state.players[g.state.current].score; const n = z() < 0.5 && rest <= 180 ? rest : z() < 0.5 ? 100 : Math.floor(z() * 185) - 2;
        const ja = g.total(n); assert.equal(ja, SUMMEN.has(n), `Summe ${n} möglich?`); if (ja) log.push(['Σ', n]);
      } else if (g.canThrow() && r < 0.97) { const d = wurf(z, g, mode); g.dart(seg(...d)); log.push(d); } else { g.next(); log.push('weiter'); }
      pruefe();
    }
    if (g.state.finished) beendet++;
    const h = createGame(JSON.parse(JSON.stringify(g.config)), JSON.parse(JSON.stringify(g.actions))); assert.deepEqual(h.state.players, g.state.players, 'gespeichert und neu geladen');
  }
  return { beendet, eingaben };
}
/** Stelle des i-ten Darts der laufenden Aufnahme im Protokoll. */
const stelle = (log, i) => log.lastIndexOf('weiter') + 1 + i;

/** Meist sinnvolle Würfe, damit Spiele auch enden, dazwischen beliebige. */
function wurf(z, g, mode) {
  const beliebig = () => { const n = Math.floor(z() * 22); return n === 0 ? [0, 0] : n === 21 ? [25, 1 + Math.floor(z() * 2)] : [n, 1 + Math.floor(z() * 3)]; };
  if (z() < 0.35) return beliebig();
  if (mode === 'atc') { const t = g.targetOf() ?? 1; return [t, t === 25 ? 2 : g.config.atcHit === 'double' ? 2 : g.config.atcHit === 'triple' ? 3 : 1 + Math.floor(z() * 3)]; }
  if (mode === 'cricket') { const o = g.openNumbers(); const t = o[0] ?? 20; return [t, t === 25 ? 2 : 1 + Math.floor(z() * 3)]; }
  if (mode === 'highscore') return [20, 1 + Math.floor(z() * 3)];
  if (['shanghai', 'halveit', 'bobs27'].includes(mode)) { const t = g.targetOf(); const n = t?.n ?? (t?.kind === 'bull' ? 25 : 16); return [n, t?.kind === 'double' ? 2 : t?.kind === 'triple' ? 3 : n === 25 ? 1 : 1 + Math.floor(z() * 3)]; }
  const rest = g.state.players[g.state.current].score;
  if (rest <= 40 && rest % 2 === 0) return [rest / 2, 2];
  return rest === 50 ? [25, 2] : rest < 62 ? [rest % 2 ? 1 : 2, 1] : [20, 3];
}

test('Gegenrechner X01: Rest, Bust, Checkout, Legs, Sätze, Darts, Punkte', () => {
  const r = spielen('x01', (w) => ({ startScore: w([101, 170, 301, 501]), outMode: w(['double', 'single', 'master']), inMode: w(['single', 'single', 'double']), setsToWin: w([1, 1, 2]) }), RegelX01, 1);
  assert.ok(r.beendet > SPIELE * 0.6, `zu wenige beendete Spiele: ${r.beendet}`);
});
test('Gegenrechner Cricket (Standard und Cut-Throat): Treffer, Punkte, Sieger', () => {
  const r = spielen('cricket', (w) => ({ cricketVariant: w(['standard', 'cutthroat']) }), RegelCricket, 10001);
  assert.ok(r.beendet > SPIELE * 0.6, `zu wenige beendete Spiele: ${r.beendet}`);
});
test('Gegenrechner Around the Clock: Ziel, Springen, Bull, Sieger', () => {
  const r = spielen('atc', (w) => ({ atcHit: w(['any', 'double', 'triple']), atcBull: w([true, false]), atcJump: w([true, false]) }), RegelAtc, 20001);
  assert.ok(r.beendet > SPIELE * 0.6, `zu wenige beendete Spiele: ${r.beendet}`);
});
test('Gegenrechner Highscore, Shanghai, Halve-It, Bob’s 27: Punkte, Runden, Ausscheiden, Sieger', () => {
  for (const [mode, neu, regel, seed] of [
    ['highscore', (w) => ({ hsRounds: w([1, 5, 10]) }), RegelHighscore, 30001],
    ['shanghai', (w) => ({ shRounds: w([7, 7, 20]), shWin: w([true, false]) }), RegelShanghai, 40001],
    ['halveit', () => ({}), RegelHalveIt, 50001],
    ['bobs27', (w) => ({ bobsBull: w([true, false]), bobsMinus: w([true, false]) }), RegelBob, 60001],
  ]) { const r = spielen(mode, neu, regel, seed); assert.ok(r.beendet > SPIELE * 0.6, `${mode}: zu wenige beendete Spiele: ${r.beendet}`); }
});
test('Gegenrechner 121: Ziel, Versuche, Rückfall, Rangfolge', () => {
  const r = spielen('c121', (w) => ({ coStart: w([60, 121, 170]), coRounds: w([1, 3, 6]), coVisits: w([1, 2, 3]), coFail: w(['stay', 'reset']) }), Regel121, 70001);
  assert.ok(r.beendet > SPIELE * 0.6, `zu wenige beendete Spiele: ${r.beendet}`);
});
test('Gegenrechner Checkout-Wege: für jeden Rest stimmt die kürzeste Zahl Darts, jeder vorgeschlagene Weg geht auf', () => {
  for (const out of ['double', 'master', 'single']) for (let rest = 1; rest <= 185; rest++) {
    const g = createGame({ mode: 'x01', startScore: Math.max(rest, 2), outMode: out, players: ['A'] });
    assert.equal(g.minCheckoutDarts(rest), KURZ[out].get(rest) ?? null, `${rest} ${out}`);
    for (const d of [1, 2, 3]) {
      const weg = checkoutRoute(rest, d, out); assert.equal(!!weg, (KURZ[out].get(rest) ?? 9) <= d, `${rest} mit ${d} Darts, ${out}`);
      if (weg) { const w = weg.map((x) => parseSegment(x.name ?? x)); assert.equal(w.reduce((a, x) => a + x.score, 0), rest, `${rest}: ${weg}`); assert.ok(w.length <= d && ausWerte(out).includes(w.at(-1).score)); }
    }
  }
});
