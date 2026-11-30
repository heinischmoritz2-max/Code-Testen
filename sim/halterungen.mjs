#!/usr/bin/env node
// Kameras nur dort, wo man sie wirklich befestigen kann: an Holzplatte, Regal, Balken, Schrank, Türen (und Wand).
//
// Für jede Befestigungsfläche des eigenen Raums (mein-raum.mjs) werden Punkte im Raster abgetastet. Die Kamera sitzt
// mit einem Halter (direkt ≈ 5 cm, kurzer Halter 15 cm, Arm 30 cm) senkrecht vor der Fläche und schaut auf die
// Scheibenmitte. Jede Stelle wird geprüft (Werfer mit eigener Wurfbahn je Position, Raum, ganze Scheibe im Bild) und
// mit virtuellen Darts bewertet. Aus den besten Stellen werden Kombinationen für 2–6 Kameras gesucht (Strahlsuche).
//
// Aufruf: node sim/halterungen.mjs [--screen 1500] [--final 16000] [--json ergebnis.json]

import { MODEL, cameraAt, segmentBox } from './kamera-simulator.mjs';
import { ROOM, ROOM_OBSTACLES, evalCandidate, meritRoom, ceilingAt } from './mein-raum.mjs';
import { throwsWithMisses } from './fehlwurf.mjs';

export const HOLDERS = [
  { L: 50, name: 'direkt (Halter ≈ 5 cm)' },
  { L: 150, name: 'kurzer Halter 15 cm' },
  { L: 300, name: 'Arm 30 cm' },
  { L: 450, name: 'langer Arm 45 cm' },
];
// Richtung des Halters: senkrecht von der Fläche weg – oder schräg zur Scheibe hin (auf einen Punkt 45 cm vor dem Bull)
export const AIM = { x: 0, y: 0, z: 450 };

const norm = (v) => { const l = Math.hypot(v.x, v.y, v.z); return { x: v.x / l, y: v.y / l, z: v.z / l }; };
const range = (a, b, step) => { const out = []; if (step > 0) for (let v = a; v <= b + 1e-6; v += step) out.push(Math.round(v)); else for (let v = a; v >= b - 1e-6; v += step) out.push(Math.round(v)); return out; };

/**
 * Befestigungsflächen mit Abtastpunkten. kind: 'platte' (wandert mit der Platte), 'fest' (am Raum),
 * 'tuer' (Türblatt – bewegt sich beim Öffnen). n = Richtung, in die der Halter von der Fläche weg zeigt.
 */
export function surfaces() {
  const R = ROOM, P = R.panel.box, Sh = R.shelf.box, Bm = R.beam.box, C = R.cabinet?.box, wallX = R.rightWall;
  const S = [];
  const add = (id, name, kind, n, pts, holders = HOLDERS) => S.push({ id, name, kind, n: norm(n), holders, pts });
  // aus den Fotos: Holzleiste an der Wand links (auf Regalhöhe) und Alu-Schiene oben (Plattenoberkante), beide
  // zwischen Platte und Schrank
  const leftEnd = C ? C.max.x + 30 : -820;
  if (leftEnd < P.min.x - 40) {
    add('leiste-links', 'Holzleiste an der Wand links (Regalhöhe)', 'fest', { x: 0, y: 0, z: 1 }, range(P.min.x - 40, leftEnd, -80).map((x) => ({ x, y: 410, z: R.wall + 20 })));
    add('schiene-links', 'Alu-Schiene an der Wand links (oben)', 'fest', { x: 0, y: 0, z: 1 }, range(P.min.x - 40, leftEnd, -80).map((x) => ({ x, y: -415, z: R.wall + 15 })));
  }
  // Holzplatte, Vorderseite (nicht auf Auffangring / Scheibe)
  add('platte', 'Holzplatte, Vorderseite', 'platte', { x: 0, y: 0, z: 1 },
    range(-450, 450, 75).flatMap((x) => range(-450, 400, 75).map((y) => ({ x, y, z: P.max.z }))).filter((p) => Math.hypot(p.x, p.y) > R.surroundRadius + 30));
  add('platte-oben', 'Holzplatte, Oberkante', 'platte', { x: 0, y: -0.6, z: 0.8 }, range(-450, 450, 75).map((x) => ({ x, y: P.min.y, z: -65 })));
  add('platte-links', 'Holzplatte, linke Kante', 'platte', { x: -0.6, y: 0, z: 0.8 }, range(-450, 400, 75).map((y) => ({ x: P.min.x, y, z: -65 })));
  add('platte-rechts', 'Holzplatte, rechte Kante', 'platte', { x: 0.6, y: 0, z: 0.8 }, range(-450, 400, 75).map((y) => ({ x: P.max.x, y, z: -65 })));
  // Regal (hängt an der Platte): Vorderkante (Klemme), Oberseite (Handy steht)
  add('regal-kante', 'Regal, Vorderkante', 'platte', { x: 0, y: -0.5, z: 0.87 }, range(-470, 520, 75).map((x) => ({ x, y: Sh.min.y, z: Sh.max.z })));
  add('regal-oben', 'Regal, Oberseite (Handy steht)', 'platte', { x: 0, y: -1, z: 0 },
    range(-150, 520, 75).flatMap((x) => range(-20, 200, 70).map((z) => ({ x, y: Sh.min.y, z }))), [{ L: 80, name: 'steht (Mitte ≈ 8 cm über dem Regal)' }]);
  // Balken
  add('balken-unten', 'Balken, Unterseite', 'fest', { x: 0, y: 1, z: 0 }, range(Bm.min.x + 30, Bm.max.x - 30, 60).flatMap((x) => range(-50, Bm.max.z - 20, 60).map((z) => ({ x, y: Bm.max.y, z }))));
  add('balken-vorn', 'Balken, Vorderseite', 'fest', { x: 0, y: 0, z: 1 }, range(Bm.min.x + 30, Bm.max.x - 30, 90).flatMap((x) => range(-1300, Bm.max.y - 40, 90).map((y) => ({ x, y, z: Bm.max.z }))));
  // Schrank links
  if (C) {
    add('schrank-seite', 'Schrank, rechte Seite', 'fest', { x: 1, y: 0, z: 0 }, range(C.min.y, Math.min(C.max.y, 1300), 100).flatMap((y) => range(-50, C.max.z - 15, 70).map((z) => ({ x: C.max.x, y, z }))));
    add('schrank-oben', 'Schrank, Oberseite', 'fest', { x: 0, y: -1, z: 0 }, range(C.max.x - 150, C.max.x - 10, 70).flatMap((x) => range(-50, C.max.z - 15, 70).map((z) => ({ x, y: C.min.y, z }))));
    add('schrank-vorn', 'Schrank, Vorderseite', 'fest', { x: 0, y: 0, z: 1 }, range(C.max.x - 250, C.max.x - 20, 80).flatMap((x) => range(C.min.y, 1000, 100).map((y) => ({ x, y, z: C.max.z }))));
  }
  // rechte Wand mit Tür (Türblatt bewegt sich, Rahmen und Wand nicht)
  const d = R.rightDoor;
  const wallPts = range(0, 1600, 100).flatMap((z) => range(-700, 700, 100).map((y) => ({ x: wallX, y, z })));
  add('tuer-rechts', 'Tür rechts, Türblatt', 'tuer', { x: -1, y: 0, z: 0 }, wallPts.filter((p) => p.z > d.from && p.z < d.to));
  add('tuerrahmen-rechts', 'Tür rechts, Rahmen', 'fest', { x: -1, y: 0, z: 0 }, wallPts.filter((p) => (p.z >= d.from - 100 && p.z <= d.from) || (p.z >= d.to && p.z <= d.to + 100)));
  add('wand-rechts', 'rechte Wand (neben der Tür)', 'fest', { x: -1, y: 0, z: 0 }, wallPts.filter((p) => p.z < d.from - 100 || p.z > d.to + 100));
  // Tür hinter der Platte – nur unter dem Regal sichtbar
  // Decke (≈ 2,9 m, geschätzt) und Dachschräge links: direkt an der Decke oder Deckenhalter mit Stange 30 / 60 / 100 cm, die Stange hängt
  // senkrecht nach unten oder zeigt schräg zur Scheibe
  const RODS = [{ L: 80, name: 'direkt an der Decke (Handymitte ≈ 8 cm darunter)' }, { L: 300, name: 'Deckenstange 30 cm' }, { L: 600, name: 'Deckenstange 60 cm' }, { L: 1000, name: 'Deckenstange 100 cm' }];
  const ceilY = (x) => R.bullHeight - ceilingAt(x);
  add('decke', 'Decke', 'fest', { x: 0, y: 1, z: 0 }, range(-550, 800, 150).flatMap((x) => range(100, 1800, 150).map((z) => ({ x, y: ceilY(x), z }))), RODS);
  add('schraege', 'Dachschräge links', 'fest', { x: 0, y: 1, z: 0 }, range(-1400, -650, 150).flatMap((x) => range(100, 1800, 300).map((z) => ({ x, y: ceilY(x), z }))), RODS);
  add('tuer-hinten', 'Tür hinter der Platte (unter dem Regal)', 'fest', { x: 0, y: 0, z: 1 }, range(-380, 400, 130).flatMap((x) => range(500, 1300, 130).map((y) => ({ x, y, z: R.wall }))));
  return S;
}

/** Alle Kamera-Stellen: Fläche × Punkt × Halter × Richtung (senkrecht / schräg zur Scheibe). */
export function mountCandidates() {
  const out = [];
  for (const s of surfaces()) for (const p of s.pts) for (const h of s.holders) {
    const dirs = [{ id: 'n', name: 'senkrecht zur Fläche', v: s.n }];
    if (h.L >= 150 && s.id !== 'regal-oben') {
      const v = norm({ x: AIM.x - p.x, y: AIM.y - p.y, z: AIM.z - p.z });
      if (v.x * s.n.x + v.y * s.n.y + v.z * s.n.z > 0.25 && Math.abs(v.x * s.n.x + v.y * s.n.y + v.z * s.n.z) < 0.97) dirs.push({ id: 's', name: 'schräg zur Scheibe hin', v });
    }
    for (const d of dirs) {
      const pos = { x: p.x + d.v.x * h.L, y: p.y + d.v.y * h.L, z: p.z + d.v.z * h.L };
      out.push({ id: `${s.id}:${p.x}/${p.y}/${p.z}:${h.L}:${d.id}`, surface: s.id, surfaceName: s.name, kind: s.kind, holder: h.name + (d.id === 's' ? ', schräg zur Scheibe' : ''), L: h.L, dir: d.id, at: p, pos });
    }
  }
  return out;
}

/** Strategien: welche Flächen dürfen benutzt werden (must = mindestens eine Kamera dort, ab 2 Kameras). */
export const STRATEGIES = [
  { id: 'regal', name: 'Nur Regalkante', allow: ['regal-kante'] },
  { id: 'regal-platte', name: 'Regal + Holzplatte', allow: ['regal-kante', 'platte', 'platte-oben', 'platte-links', 'platte-rechts'], must: ['platte', 'platte-oben', 'platte-links', 'platte-rechts'] },
  { id: 'regal-tuer', name: 'Regal + Tür rechts', allow: ['regal-kante', 'tuer-rechts', 'tuerrahmen-rechts', 'wand-rechts'], must: ['tuer-rechts', 'tuerrahmen-rechts', 'wand-rechts'] },
  { id: 'regal-schrank', name: 'Regal + Schrank / Wand links', allow: ['regal-kante', 'schrank-seite', 'schrank-oben', 'schrank-vorn', 'leiste-links', 'schiene-links'], must: ['schrank-seite', 'schrank-oben', 'schrank-vorn', 'leiste-links', 'schiene-links'] },
  { id: 'regal-balken', name: 'Regal + Balken', allow: ['regal-kante', 'balken-unten', 'balken-vorn'], must: ['balken-unten', 'balken-vorn'] },
  { id: 'raum', name: 'Ohne Platte und Regal (nur Schrank, Türen, Balken, Wand)', allow: ['schrank-seite', 'schrank-oben', 'schrank-vorn', 'leiste-links', 'schiene-links', 'tuer-rechts', 'tuerrahmen-rechts', 'wand-rechts', 'balken-unten', 'balken-vorn', 'tuer-hinten'] },
  { id: 'schrank-decke', name: 'Schrank + Decke', allow: ['schrank-seite', 'schrank-oben', 'schrank-vorn', 'decke', 'schraege'], mustAll: [['schrank-seite', 'schrank-oben', 'schrank-vorn'], ['decke', 'schraege']] },
  { id: 'frei', name: 'Freie Wahl aller Flächen', allow: null },
];

/** Ohne Halter und Arme: Kamera steht (Regal, Schrank) oder klebt/schraubt direkt an Decke, Wand, Tür, Platte. */
const WAND = ['wand-rechts', 'tuerrahmen-rechts', 'tuer-rechts', 'leiste-links', 'schiene-links', 'tuer-hinten'];
const SCHRANK = ['schrank-seite', 'schrank-oben', 'schrank-vorn'];
const DECKE = ['decke', 'schraege'];
export const DIRECT_MAX_L = 80;
export const DIRECT_STRATEGIES = [
  { id: 'd-schrank', name: 'Nur Schrank (oben aufstellen / an die Seite)', allow: SCHRANK },
  { id: 'd-decke', name: 'Nur Decke', allow: DECKE },
  { id: 'd-wand', name: 'Nur Wände und Türen', allow: WAND },
  { id: 'd-schrank-decke', name: 'Schrank + Decke', allow: [...SCHRANK, ...DECKE], mustAll: [SCHRANK, DECKE] },
  { id: 'd-decke-wand', name: 'Decke + Wand/Tür', allow: [...DECKE, ...WAND], mustAll: [DECKE, WAND] },
  { id: 'd-raum', name: 'Schrank, Decke, Wände, Türen', allow: [...SCHRANK, ...DECKE, ...WAND] },
  { id: 'd-frei', name: 'Alles ohne Halter (auch Regal, Holzplatte)', allow: null },
].map((s) => ({ ...s, maxL: DIRECT_MAX_L }));

const PENALTY = { tuer: 2 }; // Türblatt: nach jedem Öffnen neu kalibrieren
const where = (m) => {
  const x = Math.round(m.pos.x / 10), y = Math.round(m.pos.y / 10), z = Math.round(m.pos.z / 10);
  return `${Math.abs(x) < 3 ? 'mittig' : `${Math.abs(x)} cm ${x > 0 ? 'rechts' : 'links'}`}, ${Math.abs(y) < 3 ? 'auf Bullhöhe' : `${Math.abs(y)} cm ${y > 0 ? 'unter' : 'über'} dem Bull`}, ${z} cm vor der Scheibe`;
};

/** Geht der Halter (Befestigungspunkt → Kamera) durch Regal, Platte, Ständer, Balken oder Schrank? */
export function armBlockedBy(m) {
  for (const b of [ROOM.panel, ROOM.shelf, ROOM.shelfLip, ROOM.holder, ROOM.beam, ROOM.cabinet].filter(Boolean)) {
    const t = segmentBox(m.at, m.pos, b.box.min, b.box.max);
    if (t !== null && t > 0.02) return b.name; // t ≈ 0: Halter beginnt an dieser Fläche
  }
  return null;
}

export function evalSet(ms, turns, seed, riskDarts) {
  const arms = ms.map(armBlockedBy);
  if (arms.some(Boolean)) {
    // Halter geht durch ein Hindernis: gar nicht erst bewerten
    return { valid: false, all: { autoAll: 0, wrongAll: 0, hitsPer10k: 0, board: { missed: 0 } }, byLevel: {}, cams: ms.map((m, i) => ({ t: 0, px: 0, notes: [], r: arms[i] ? [`Halter geht durch: ${arms[i]}`] : [] })), mounts: ms, penalty: 0, score: -999, hits: [] };
  }
  const c = { n: ms.length, group: 'Halterung', pattern: ms.map((m) => m.surfaceName).join(' + '), tilt: null, dist: null, name: ms.map((m) => `${m.surfaceName} (${m.holder})`).join(' + '), make: () => ms.map((m) => cameraAt(m.pos)) };
  const r = evalCandidate(c, turns, seed, riskDarts);
  const pen = ms.reduce((s, m) => s + (PENALTY[m.kind] || 0), 0);
  return { ...r, mounts: ms.map((m) => ({ id: m.id, surface: m.surface, surfaceName: m.surfaceName, kind: m.kind, holder: m.holder, L: m.L, at: m.at, pos: m.pos, where: where(m) })), penalty: pen, score: +(r.valid ? meritRoom(r.all) - pen : -999).toFixed(2) };
}

const slimSet = (r) => ({ name: r.name, valid: r.valid, score: r.score, all: r.all, byLevel: r.byLevel, cams: r.cams.map((k) => ({ t: k.t, px: k.px, notes: k.notes, r: k.r })), mounts: r.mounts, hits: r.hits });

/** Phase 1: jede Stelle einzeln bewerten. */
export function runSingles({ screen = 1200, risk = 100000, seed = 21, log = console.log } = {}) {
  MODEL.calibSigmaPx = 1.5;
  const turns = throwsWithMisses(screen, seed);
  const riskDarts = throwsWithMisses(risk, seed + 200).flat();
  const cands = mountCandidates();
  log(`${cands.length} Stellen an ${surfaces().length} Befestigungsflächen`);
  const singles = cands.map((m, i) => {
    const r = evalSet([m], turns, seed + 2, riskDarts);
    if (i % 500 === 0) log(`  … ${i} / ${cands.length}`);
    return { id: m.id, surface: m.surface, holder: m.holder, L: m.L, dir: m.dir, at: m.at, pos: m.pos, valid: r.valid, reasons: [...new Set(r.cams.flatMap((x) => x.r))], tilt: r.cams[0].t, auto: r.all.autoAll, wrong: r.all.wrongAll, hits: r.all.hitsPer10k, score: r.score };
  });
  log(`${singles.filter((x) => x.valid).length} davon möglich`);
  return { singles, screen, risk };
}

/** Phase 2: Strahlsuche je Strategie für 1–6 Kameras, die besten mit vielen Darts nachrechnen. */
export function runStrategy(strategy, singlesRes, { screen = 1200, final = 16000, risk = 100000, seed = 21, beam = 6, pool = 18, log = console.log } = {}) {
  MODEL.calibSigmaPx = 1.5;
  const turns = throwsWithMisses(screen, seed);
  const turnsFinal = throwsWithMisses(final, seed + 100);
  const riskDarts = throwsWithMisses(risk, seed + 200).flat();
  const cands = new Map(mountCandidates().map((c) => [c.id, c]));
  const ok = (sid) => !strategy.allow || strategy.allow.includes(sid);
  const short = (x) => !strategy.maxL || x.L <= strategy.maxL;
  const groups = strategy.mustAll || (strategy.must ? [strategy.must] : null);
  const isMust = (sid) => !groups || groups.some((g) => g.includes(sid));
  const valid = singlesRes.singles.filter((x) => x.valid && ok(x.surface) && short(x) && cands.has(x.id)).sort((a, b) => b.score - a.score);
  // Pool: beste Stellen, verschiedene Orte; ein Teil aus den Pflicht-Flächen, damit sie überhaupt vorkommen
  const poolMs = []; const seen = new Set();
  const take = (list, max) => { for (const x of list) { if (poolMs.length >= max) break; const key = `${x.surface}:${Math.round(x.pos.x / 100)}:${Math.round(x.pos.y / 100)}:${Math.round(x.pos.z / 100)}`; if (seen.has(key)) continue; seen.add(key); poolMs.push(cands.get(x.id)); } };
  if (groups) for (const g of groups) take(valid.filter((x) => g.includes(x.surface)), poolMs.length + Math.ceil(pool / (groups.length + 1)));
  take(valid, pool);
  const apart = (ms, m) => ms.every((o) => Math.hypot(o.pos.x - m.pos.x, o.pos.y - m.pos.y, o.pos.z - m.pos.z) > 150);
  const hasMust = (ms) => !groups || groups.every((g) => ms.some((m) => g.includes(m.surface)));
  const out = {};
  // 1 Kamera: beste Einzelstellen (bei Pflicht-Flächen: nur dort)
  const ones = groups && groups.length > 1 ? [] : valid.filter((x) => !groups || isMust(x.surface)).slice(0, 3).map((x) => [cands.get(x.id)]);
  let frontier = poolMs.map((m) => [m]);
  const combos = { 1: ones };
  for (let n = 2; n <= 6; n++) {
    const next = new Map();
    for (const base of frontier) for (const m of poolMs) {
      if (!apart(base, m)) continue;
      const ms = [...base, m].sort((a, b) => (a.id < b.id ? -1 : 1));
      next.set(ms.map((x) => x.id).join('|'), ms);
    }
    const evals = [...next.values()].map((ms) => evalSet(ms, turns, seed + 2, riskDarts)).filter((r) => r.valid);
    evals.sort((a, b) => b.score - a.score);
    // Suchfront: die besten insgesamt (auch ohne Pflicht-Fläche, sie wird später ergänzt) …
    frontier = evals.slice(0, beam).map((r) => r.mounts.map((mm) => cands.get(mm.id)));
    // … Ergebnis: nur Kombinationen mit Pflicht-Fläche
    combos[n] = evals.filter((r) => hasMust(r.mounts)).slice(0, 3).map((r) => r.mounts.map((mm) => cands.get(mm.id)));
    if (!frontier.some(hasMust)) frontier.push(...combos[n]);
    log(`  ${strategy.id} ${n}: ${next.size} geprüft, beste: ${evals.filter((r) => hasMust(r.mounts))[0]?.all.autoAll ?? '–'} %`);
  }
  for (let n = 1; n <= 6; n++) {
    out[n] = combos[n].slice(0, 2).map((ms) => slimSet(evalSet(ms, turnsFinal, seed + 5, riskDarts))).sort((a, b) => b.score - a.score);
    if (out[n][0]) log(`★ ${strategy.id} ${n}: ${out[n][0].all.autoAll} % richtig, ${out[n][0].all.wrongAll} % falsch, Treffer ${out[n][0].all.hitsPer10k}`);
  }
  return { id: strategy.id, name: strategy.name, results: out };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
  const fs = await import('node:fs');
  const phase = arg('--phase', 'singles');
  if (phase === 'singles') {
    const res = runSingles({ screen: Number(arg('--screen', 1200)), risk: Number(arg('--risk', 100000)) });
    fs.writeFileSync(arg('--out', 'halterungen-einzeln.json'), JSON.stringify(res));
  } else {
    const singles = JSON.parse(fs.readFileSync(arg('--singles', 'halterungen-einzeln.json'), 'utf8'));
    const ids = String(arg('--strategy', STRATEGIES.map((x) => x.id).join(','))).split(',');
    const all = [...STRATEGIES, ...DIRECT_STRATEGIES];
    const res = ids.map((id) => runStrategy(all.find((x) => x.id === id), singles, { screen: Number(arg('--screen', 1200)), final: Number(arg('--final', 16000)), risk: Number(arg('--risk', 100000)) }));
    fs.writeFileSync(arg('--out', 'halterungen-strategien.json'), JSON.stringify(res));
  }
}
