#!/usr/bin/env node
// 2 und 4 Kameras mit Werfer UND Fehlwürfen: Der Spieler trifft nicht immer die Scheibe.
//
// Zusätzlich zur Szene in spieler-szene.mjs:
//   • Würfe von 4 Spielstärken (Anfänger, Hobby, Verein, Profi) inkl. „Ausrutscher“ (weit daneben)
//   • Darts außerhalb des Doppelrings stecken im Zahlenring, im Auffangring (Surround) oder im Schrank –
//     sie müssen als 0 gewertet werden, dürfen keine anderen Darts falsch machen
//   • Auswertebereich der App (240 mm um das Bull) wie in camera.js
//   • Flugbahn (Bogen) jedes Darts: Wie oft würde ein Fehlwurf eine Kamera treffen?
//
// Aufruf: node sim/fehlwurf.mjs [--darts 4000] [--final 16000] [--json ergebnis.json]

import { MODEL, makeCamera, calibrate, makeDart, observe, mmPerPixel } from './kamera-simulator.mjs';
import { SCENE, STANCES, thrower, checkCamera } from './spieler-szene.mjs';
import { fuseDetections } from '../js/fusion.js';
import { scoreAt } from '../js/board.js';
import { X01Game } from '../js/game.js';
import { BOT_LEVELS, aimPoint, chooseTarget, mulberry32 } from '../js/bot.js';

export const MISS = {
  boardEdge: 225,      // mm – Rand der Scheibe (Zahlenring), steckt im Sisal
  surround: 360,       // mm – Auffangring (Ø 72 cm), Dart steckt meist
  stickLimit: 600,     // mm – bis hier (Schrank/Türen) steckt der Dart und ist evtl. im Bild
  arcHeight: 120,      // mm – Flugbahn liegt in der Mitte so viel über der Geraden Hand → Ziel
  cameraRadius: 100,   // mm – Kamera + Halter (Telefon 15 × 7,5 cm) + Flight-Radius
  // Spielstärken: Streuung aus bot.js; Ausrutscher-Anteil und -Streuung sind Annahmen (nicht gemessen)
  levels: [
    { id: 1, name: 'Anfänger', wild: 0.04, wildSigma: 200 },
    { id: 2, name: 'Hobby', wild: 0.015, wildSigma: 200 },
    { id: 4, name: 'Verein', wild: 0.005, wildSigma: 200 },
    { id: 6, name: 'Profi', wild: 0.001, wildSigma: 200 },
  ],
};

function gauss(rng) { let u = 0; while (!u) u = rng(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng()); }

/** Würfe aus virtuellen 501-Spielen, je Spielstärke gleich viele Darts – ALLE Darts, auch Fehlwürfe. */
export function throwsWithMisses(nDarts, seed = 1) {
  const rng = mulberry32(seed);
  const turns = [];
  const per = Math.ceil(nDarts / MISS.levels.length);
  for (const L of MISS.levels) {
    const sigma = BOT_LEVELS.find((b) => b.id === L.id).sigma;
    let count = 0;
    while (count < per) {
      const g = new X01Game({ players: ['A'], startScore: 501 });
      while (!g.state.finished && count < per) {
        const turn = [];
        while (g.canThrow() && turn.length < 3) {
          const p = g.state.players[g.state.current];
          const target = chooseTarget(p.score, 3 - g.state.turn.darts.length, { outMode: g.config.outMode, needsDouble: !p.opened });
          const a = aimPoint(target);
          const wild = rng() < L.wild;
          const s = wild ? L.wildSigma : sigma;
          const pt = { x: a.x + gauss(rng) * s, y: a.y + gauss(rng) * s };
          const seg = scoreAt(pt.x, pt.y);
          g.dart(seg, { point: pt });
          turn.push({ p: pt, lvl: L.id, wild, r: Math.hypot(pt.x, pt.y) });
        }
        turns.push(turn);
        count += turn.length;
        if (!g.state.finished) g.next();
      }
    }
  }
  return turns;
}

/** Kürzester Abstand der Flugbahn (Bogen Hand → Landepunkt) zu einem Punkt. */
export function trajectoryDistance(hand, land, q) {
  let best = Infinity;
  for (let k = 0; k <= 60; k++) {
    const f = k / 60; // 0 = Hand, 1 = Scheibe
    const x = hand.x + (land.x - hand.x) * f;
    const y = hand.y + (land.y - hand.y) * f - 4 * MISS.arcHeight * f * (1 - f); // −y = höher
    const z = hand.z * (1 - f);
    const d = Math.hypot(x - q.x, y - q.y, z - q.z);
    if (d < best) best = d;
  }
  return best;
}

/**
 * Trefferrisiko einer Aufstellung aus sehr vielen Würfen (nur Flugbahn, keine Erkennung):
 * zuerst grob in der Ebene der Kamera, nur Kandidaten exakt entlang des Bogens.
 * @returns {{per10k: Object<number, number>, all: number, samples: object[]}}
 */
export function hitRisk(cams, darts) {
  const hits = {}, tot = {};
  const samples = [];
  darts.forEach((d, i) => {
    const st = STANCES[i % STANCES.length];
    const hand = { x: st.dx + SCENE.release.x, y: SCENE.release.y, z: SCENE.release.z };
    tot[d.lvl] = (tot[d.lvl] || 0) + 1;
    for (let c = 0; c < cams.length; c++) {
      const q = cams[c].pos;
      const f = 1 - q.z / hand.z;
      if (f <= 0 || f >= 1) continue;
      const x = hand.x + (d.p.x - hand.x) * f, y = hand.y + (d.p.y - hand.y) * f - 4 * MISS.arcHeight * f * (1 - f);
      if (Math.hypot(x - q.x, y - q.y) > MISS.cameraRadius * 1.6) continue;
      if (trajectoryDistance(hand, d.p, q) < MISS.cameraRadius) {
        hits[d.lvl] = (hits[d.lvl] || 0) + 1;
        if (samples.length < 14) samples.push({ land: [Math.round(d.p.x), Math.round(d.p.y)], hand: [hand.x, hand.y, hand.z], lvl: d.lvl, cam: c });
        break;
      }
    }
  });
  const per10k = Object.fromEntries(MISS.levels.map((L) => [L.id, tot[L.id] ? +(((hits[L.id] || 0) / tot[L.id]) * 10000).toFixed(2) : 0]));
  const n = Object.values(tot).reduce((a, b) => a + b, 0), h = Object.values(hits).reduce((a, b) => a + b, 0);
  return { per10k, all: +((h / n) * 10000).toFixed(2), samples };
}

const blank = () => ({ n: 0, board: { n: 0, auto: 0, asked: 0, wrong: 0, missed: 0 }, off: { n: 0, zero: 0, asked: 0, wrong: 0 }, hits: 0 });

/** Bewertet eine Aufstellung: Scheibe, Fehlwürfe, Kamera-Treffer – je Spielstärke. */
export function evaluateMisses(cams, turns, seed = 7, extraObstacles = []) {
  const rng = mulberry32(seed);
  const calRng = mulberry32(seed * 977 + 13);
  const per = Object.fromEntries(MISS.levels.map((L) => [L.id, blank()]));
  const hitSamples = [];
  let Hs = null, n = 0;
  const prevMask = MODEL.maskRadius;
  MODEL.maskRadius = 240;
  turns.forEach((turn, ti) => {
    const st = STANCES[ti % STANCES.length];
    MODEL.obstacles = [...extraObstacles, ...thrower(st.dx, st.hand)];
    const hand = { x: st.dx + SCENE.release.x, y: SCENE.release.y, z: SCENE.release.z };
    const sticking = [];
    for (const d of turn) {
      const S = per[d.lvl];
      S.n++;
      if (MODEL.calibSigmaPx > 0 && (!Hs || n % MODEL.calibEvery === 0)) Hs = cams.map((c) => calibrate(c, calRng));
      n++;
      // trifft der Dart unterwegs eine Kamera?
      const hitCam = cams.findIndex((c) => trajectoryDistance(hand, d.p, c.pos) < MISS.cameraRadius);
      if (hitCam >= 0) {
        S.hits++;
        if (hitSamples.length < 12) hitSamples.push({ land: [Math.round(d.p.x), Math.round(d.p.y)], hand: [hand.x, hand.y, hand.z], lvl: d.lvl, cam: hitCam });
        continue; // Dart prallt an der Kamera ab – keine Wertung
      }
      if (d.r > MISS.stickLimit) { S.off.n++; S.off.zero++; continue; } // Wand: weit außerhalb, keine Kamera wertet ihn
      const dart = makeDart(d.p, rng);
      sticking.push(dart);
      const dets = cams.map((c, i) => observe(c, 'k' + i, dart, sticking, rng, Hs?.[i])).filter(Boolean);
      const res = dets.length ? fuseDetections(dets) : null;
      const truth = scoreAt(d.p.x, d.p.y).name;
      if (d.r <= 170) {
        S.board.n++;
        if (!res) S.board.missed++;
        else if (res.uncertain) S.board.asked++;
        else if (scoreAt(res.point.x, res.point.y).name === truth) S.board.auto++;
        else S.board.wrong++;
      } else {
        S.off.n++;
        if (!res) S.off.zero++; // nicht gesehen → zählt als 0 (richtig)
        else if (res.uncertain) S.off.asked++;
        else if (scoreAt(res.point.x, res.point.y).name === 'Miss') S.off.zero++;
        else S.off.wrong++;
      }
    }
  });
  MODEL.obstacles = [];
  MODEL.maskRadius = prevMask;
  return { per, hitSamples };
}

/** Kennzahlen (Prozent) aus den Zählern – für eine Spielstärke oder alle zusammen. */
export function summarize(per, ids = MISS.levels.map((L) => L.id)) {
  const t = blank();
  for (const id of ids) {
    const s = per[id];
    t.n += s.n; t.hits += s.hits;
    for (const k of Object.keys(t.board)) t.board[k] += s.board[k];
    for (const k of Object.keys(t.off)) t.off[k] += s.off[k];
  }
  const p = (v, d) => (d ? +((v / d) * 100).toFixed(2) : 0);
  const wrongAll = t.board.wrong + t.off.wrong;
  return {
    darts: t.n,
    offShare: p(t.off.n, t.n),
    board: { auto: p(t.board.auto, t.board.n), asked: p(t.board.asked, t.board.n), wrong: p(t.board.wrong, t.board.n), missed: p(t.board.missed, t.board.n) },
    off: { zero: p(t.off.zero, t.off.n), asked: p(t.off.asked, t.off.n), wrong: p(t.off.wrong, t.off.n) },
    wrongAll: p(wrongAll, t.n),
    autoAll: p(t.board.auto + t.off.zero, t.n),
    hitsPer10k: t.n ? +((t.hits / t.n) * 10000).toFixed(1) : 0,
  };
}

/** Rangfolge: richtig gezählt − 25 × falsch − 0,5 × nicht gesehen − 0,5 × Kamera-Treffer je 10.000 Darts. */
export const meritMiss = (s) => s.autoAll - 25 * s.wrongAll - 0.5 * s.board.missed - 0.5 * s.hitsPer10k;

export const PATTERNS = {
  1: [
    { name: 'rechts', az: [0] },
    { name: 'links', az: [180] },
    { name: 'unten', az: [90] },
    { name: 'unten rechts', az: [45] },
    { name: 'oben', az: [270] },
  ],
  2: [
    { name: 'links + rechts', az: [180, 0] },
    { name: 'oben + unten', az: [270, 90] },
    { name: 'oben links + oben rechts', az: [225, 315] },
    { name: 'unten links + unten rechts', az: [135, 45] },
    { name: 'diagonal (oben rechts + unten links)', az: [315, 135] },
    { name: 'rechts + oben (90° versetzt)', az: [0, 270] },
    { name: 'links + oben (90° versetzt)', az: [180, 270] },
    { name: 'beide rechts (40° auseinander)', az: [340, 20] },
  ],
  3: [
    { name: 'oben, unten links, unten rechts (alle 120°)', az: [270, 150, 30] },
    { name: 'unten, oben links, oben rechts (alle 120°)', az: [90, 210, 330] },
    { name: 'links, rechts, unten', az: [180, 0, 90] },
    { name: 'links, rechts, oben', az: [180, 0, 270] },
    { name: 'unterer Halbkreis (unten links, unten, unten rechts)', az: [150, 90, 30] },
    { name: 'links, rechts, unten rechts', az: [180, 0, 45] },
  ],
  4: [
    { name: 'Kreuz (rechts, unten, links, oben)', az: [0, 90, 180, 270] },
    { name: 'X (alle diagonal)', az: [45, 135, 225, 315] },
    { name: 'oberer Halbkreis', az: [200, 250, 290, 340] },
    { name: 'je 2 links und rechts', az: [160, 200, 340, 20] },
    { name: 'unterer Halbkreis', az: [160, 110, 70, 20] },
    { name: 'links, rechts, unten links, unten rechts', az: [180, 0, 135, 45] },
  ],
  5: [
    { name: 'unterer Halbkreis (links bis rechts)', az: [180, 135, 90, 45, 0] },
    { name: 'unterer Halbkreis, alle unter Bullhöhe', az: [160, 125, 90, 55, 20] },
    { name: 'je 2 links und rechts + 1 unten', az: [160, 200, 340, 20, 90] },
    { name: 'gleichmäßig (alle 72°, eine oben)', az: [270, 342, 54, 126, 198] },
    { name: 'gleichmäßig (alle 72°, eine unten)', az: [90, 162, 234, 306, 18] },
  ],
  6: [
    { name: 'unterer Halbkreis (links bis rechts)', az: [180, 144, 108, 72, 36, 0] },
    { name: 'je 2 links und rechts + 2 unten', az: [160, 200, 340, 20, 110, 70] },
    { name: 'je 3 links und rechts', az: [150, 180, 210, 330, 0, 30] },
    { name: 'gleichmäßig (alle 60°, eine oben)', az: [270, 330, 30, 90, 150, 210] },
    { name: 'gleichmäßig (alle 60°, links und rechts)', az: [0, 60, 120, 180, 240, 300] },
  ],
};
export const TILTS = [25, 35, 45, 55, 65];
export const DISTANCES = [0, 800, 1000, 1500]; // 0 = so nah wie möglich (ganze Scheibe im Bild)
const distName = (d) => (d ? `${(d / 1000).toLocaleString('de-DE')} m` : 'nah');

export function candidates(count) {
  const out = [];
  for (const pat of PATTERNS[count]) for (const tilt of TILTS) for (const dist of DISTANCES) {
    out.push({ n: count, pattern: pat.name, tilt, dist, name: `${pat.name}, ${tilt}°, ${distName(dist)}`, cams: pat.az.map((az) => makeCamera(az, tilt, { minDistance: dist })) });
  }
  return out;
}

function evalCandidate(c, turns, seed, riskDarts) {
  const cams = c.cams.map((cam) => {
    const k = checkCamera(cam);
    return { ...k, px: +(1 / mmPerPixel(cam, { x: 0, y: 0 }).mean).toFixed(2), p: [k.pos.x, k.pos.y, k.pos.z] };
  });
  const valid = cams.every((k) => k.valid);
  const { per, hitSamples } = evaluateMisses(c.cams, turns, seed);
  const all = summarize(per);
  const byLevel = Object.fromEntries(MISS.levels.map((L) => [L.id, summarize(per, [L.id])]));
  // Trefferrisiko aus vielen Würfen ersetzt die (wenigen) Treffer der Erkennungs-Runde
  const risk = hitRisk(c.cams, riskDarts);
  all.hitsPer10k = risk.all;
  for (const L of MISS.levels) byLevel[L.id].hitsPer10k = risk.per10k[L.id];
  return { n: c.n, pattern: c.pattern, tilt: c.tilt, dist: c.dist, name: c.name, valid, cams, all, byLevel, hitSamples: risk.samples.length ? risk.samples : hitSamples, score: +(valid ? meritMiss(all) : -999).toFixed(2) };
}

export function run({ darts = 4000, final = 16000, risk = 400000, seed = 21, counts = [2, 3, 4], log = console.log } = {}) {
  MODEL.calibSigmaPx = 1.5;
  const turns = throwsWithMisses(darts, seed);
  const turnsFinal = throwsWithMisses(final, seed + 100);
  const riskDarts = throwsWithMisses(risk, seed + 200).flat();
  const result = { counts: {} };
  for (const count of counts) {
    const rows = candidates(count).map((c) => {
      const r = evalCandidate(c, turns, seed + 2, riskDarts);
      log(`${r.valid ? '✓' : '✗'} ${count} Kam. ${r.name.padEnd(52)} richtig ${String(r.all.autoAll).padStart(5)} %  falsch ${String(r.all.wrongAll).padStart(4)} %  Rückfrage(Scheibe) ${String(r.all.board.asked).padStart(5)} %  Treffer/10k ${r.all.hitsPer10k}${r.valid ? '' : '  ← ' + [...new Set(r.cams.flatMap((k) => k.reasons))].join('; ')}`);
      return r;
    });
    // die besten 8 gültigen mit deutlich mehr Darts nachrechnen (eigene Würfe, damit die Auswahl nicht schönt)
    const top = rows.filter((r) => r.valid).sort((a, b) => b.score - a.score).slice(0, 8);
    const cands = candidates(count);
    const finals = top.map((r) => {
      const f = evalCandidate(cands.find((c) => c.name === r.name), turnsFinal, seed + 5, riskDarts);
      log(`  ★ ${f.name}: richtig ${f.all.autoAll} %, falsch ${f.all.wrongAll} %, Treffer/10k ${f.all.hitsPer10k} (${final} Darts)`);
      return f;
    }).sort((a, b) => b.score - a.score);
    result.counts[count] = { rows, finals };
  }
  // Streubild der Fehlwürfe (Stichprobe) für die Grafik
  const misses = turnsFinal.flat().filter((d) => d.r > 170);
  const sample = misses.filter((_, i) => i % Math.max(1, Math.floor(misses.length / 1500)) === 0).slice(0, 1500).map((d) => [Math.round(d.p.x), Math.round(d.p.y), d.lvl, d.wild ? 1 : 0]);
  const lv = MISS.levels.map((L) => {
    const ds = riskDarts.filter((d) => d.lvl === L.id);
    const share = (f) => +((ds.filter(f).length / ds.length) * 100).toFixed(2);
    return { ...L, offBoard: share((d) => d.r > 170), surround: share((d) => d.r > MISS.boardEdge && d.r <= MISS.surround), beyond: share((d) => d.r > MISS.surround) };
  });
  return { ...result, misses: sample, levels: lv, miss: MISS, darts, final, risk, model: { calibSigmaPx: MODEL.calibSigmaPx, pixelSigma: MODEL.pixelSigma, hiddenDetectRate: MODEL.hiddenDetectRate } };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
  const counts = String(arg('--counts', '2,3,4')).split(',').map(Number).filter((n) => PATTERNS[n]);
  const res = run({ darts: Number(arg('--darts', 4000)), final: Number(arg('--final', 16000)), counts });
  for (const c of counts) console.log(`Beste mit ${c} Kameras:`, res.counts[c].finals.slice(0, 3).map((f) => `${f.name} (${f.all.autoAll} % richtig, ${f.all.wrongAll} % falsch, ${f.all.hitsPer10k} Treffer/10k)`));
  console.log('Fehlwürfe je Stärke:', res.levels.map((l) => `${l.name}: neben dem Doppel ${l.offBoard} %, im Surround ${l.surround} %, darüber hinaus ${l.beyond} %`).join(' | '));
  const file = arg('--json', null);
  if (file) { const fs = await import('node:fs'); fs.writeFileSync(file, JSON.stringify(res)); }
}
