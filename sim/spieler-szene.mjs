#!/usr/bin/env node
// Kamera-Aufstellung mit Werfer: Wo darf eine Kamera stehen, wenn vor der Scheibe immer jemand wirft?
//
// Szene (mm, Ursprung = Bull, x rechts, y nach UNTEN, z zum Werfer hin):
//   • Scheibe an der Wand, Bull 1730 mm über dem Boden (Boden: y = +1730)
//   • Abwurflinie (Oche) 2370 mm vor der Scheibe; Werfer (Rechtshänder) steht dort, Arm beim Abwurf vorn
//   • Wurfbahn: Kegel von der Hand zur Scheibe (Rand inkl. Fehlwürfe) – dort darf keine Kamera stehen
// Bewertung je Aufstellung: gültig? (Wurfbahn, Sicht durch den Werfer verdeckt, Höhe, ganze Scheibe im Bild)
// und die Erkennungsquote aus virtuellen Spielen (sim/kamera-simulator.mjs, echte Wertungslogik).
//
// Aufruf: node sim/spieler-szene.mjs [--darts 3000] [--json ergebnis.json]

import {
  MODEL, makeCamera, cameraAt, boardInFrame, blockedByObstacles, evaluate, virtualThrows, mmPerPixel, merit,
} from './kamera-simulator.mjs';

export const SCENE = {
  bullHeight: 1730,          // mm über dem Boden
  oche: 2370,                // mm vor der Scheibe
  ceiling: 2500,             // Raumhöhe (Kamera höchstens hier)
  release: { x: 0, y: 60, z: 1950 }, // Hand beim Loslassen (≈ 1,67 m hoch, 42 cm vor der Oche)
  corridorRadius: 240,       // Kegel an der Scheibe (Scheibe 225 mm inkl. Zahlenring + Fehlwürfe)
  handRadius: 80,
  clearance: 80,             // Mindestabstand einer Kamera zur Wurfbahn
};

/**
 * Werfer an der Oche: Körper (inkl. Beine), Kopf, Wurfarm beim Abwurf. y nach unten, also negative y = höher.
 * dx = wo er an der Linie steht (mm), hand = 'R'/'L'. Der Wurfarm zeigt immer zur Hand an der Abwurfstelle.
 */
export function thrower(dx = 0, hand = 'R') {
  const H = SCENE.bullHeight; // y = H ist der Boden
  const side = hand === 'L' ? 1 : -1; // Rechtshänder: Körper links vom Wurfarm
  return [
    { a: { x: dx + side * 180, y: H - 1450, z: 2470 }, b: { x: dx + side * 180, y: H, z: 2560 }, r: 200, name: 'Körper' },
    { c: { x: dx + side * 140, y: H - 1640, z: 2430 }, r: 120, name: 'Kopf' },
    { a: { x: dx, y: H - 1450, z: 2420 }, b: { x: dx + SCENE.release.x, y: SCENE.release.y, z: SCENE.release.z }, r: 60, name: 'Wurfarm' },
  ];
}

/** Verschiedene Werfer: mittig, links/rechts an der Linie, Linkshänder (jede Aufstellung muss für alle passen). */
export const STANCES = [
  { name: 'Rechtshänder, mittig', dx: 0, hand: 'R' },
  { name: 'Rechtshänder, 25 cm links', dx: -250, hand: 'R' },
  { name: 'Rechtshänder, 25 cm rechts', dx: 250, hand: 'R' },
  { name: 'Linkshänder, mittig', dx: 0, hand: 'L' },
];

/** Hand beim Abwurf für eine Werfer-Position: der Wurfarm steht dort, wo der Werfer an der Linie steht. */
export const releaseFor = (st = { dx: 0 }) => ({ x: st.dx + SCENE.release.x, y: SCENE.release.y, z: SCENE.release.z });

/**
 * Abstand eines Punkts zur Wurfbahn (Kegel von der Hand zur Scheibe); < 0 = mitten drin.
 * Jede Werfer-Position hat ihre eigene Wurfbahn (release = Hand dieser Position).
 */
export function corridorDistance(p, R = SCENE.release) {
  if (p.z <= 0 || p.z >= R.z) {
    // vor der Scheibe bzw. hinter der Hand: Abstand zur Hand oder zur Scheibenfläche
    if (p.z >= R.z) return Math.hypot(p.x - R.x, p.y - R.y, p.z - R.z) - SCENE.handRadius;
    return Math.hypot(p.x, p.y) - SCENE.corridorRadius;
  }
  const f = p.z / R.z; // 0 an der Scheibe, 1 an der Hand
  const cx = R.x * f, cy = R.y * f;
  const rad = SCENE.corridorRadius * (1 - f) + SCENE.handRadius * f;
  return Math.hypot(p.x - cx, p.y - cy) - rad;
}

/** Anteil der Scheibe, den der Werfer für diese Kamera verdeckt (Raster über die Scheibe). */
export function boardBlockedShare(cam, obstacles) {
  let blocked = 0, n = 0;
  for (let y = -170; y <= 170; y += 20) for (let x = -170; x <= 170; x += 20) {
    if (Math.hypot(x, y) > 170) continue;
    n++;
    if (blockedByObstacles(cam, { x, y, z: 0 }, obstacles)) blocked++;
  }
  return blocked / n;
}

/** Prüft eine Kamera in der Szene. */
export function checkCamera(cam, stances = STANCES) {
  const reasons = [];
  // eigene Wurfbahn je Werfer-Position – die Kamera muss allen ausweichen (schlechtester Fall zählt)
  const perStanceClear = stances.map((st) => corridorDistance(cam.pos, releaseFor(st)));
  const clear = Math.min(...perStanceClear);
  const worst = stances[perStanceClear.indexOf(clear)];
  if (clear < SCENE.clearance) reasons.push(clear < 0 ? 'steht in der Wurfbahn' : 'zu nah an der Wurfbahn');
  // Platz des Werfers an der Linie (inkl. Ausholen, Schritt zur Seite): bis 70 cm seitlich seines Wurfarms, unter 2,1 m Höhe
  const h = SCENE.bullHeight - cam.pos.y;
  if (clear >= SCENE.clearance && cam.pos.z > SCENE.release.z - 300 && cam.pos.z < SCENE.oche + 450 && stances.some((st) => Math.abs(cam.pos.x - st.dx) < 700) && h < 2100) reasons.push('steht dem Werfer im Weg');
  // schlechtester Fall über alle Werfer-Positionen
  const perStance = stances.map((st) => boardBlockedShare(cam, thrower(st.dx, st.hand)));
  const blocked = Math.max(...perStance);
  if (blocked > 0.02) reasons.push(`Werfer verdeckt bis zu ${Math.round(blocked * 100)} % der Scheibe`);
  const heightAboveFloor = SCENE.bullHeight - cam.pos.y;
  if (heightAboveFloor > SCENE.ceiling) reasons.push('höher als die Raumdecke');
  if (heightAboveFloor < 100) reasons.push('unter dem Boden');
  if (!boardInFrame(cam)) reasons.push('Scheibe nicht ganz im Bild');
  const mm = mmPerPixel(cam, { x: 0, y: 0 });
  return {
    valid: reasons.length === 0, reasons, corridorMm: Math.round(clear), corridorStance: clear < SCENE.clearance ? worst.name : null, corridorByStance: perStanceClear.map((v) => Math.round(v)), blockedPct: Math.round(blocked * 100), blockedByStance: perStance.map((v) => Math.round(v * 100)),
    pos: { x: Math.round(cam.pos.x), y: Math.round(cam.pos.y), z: Math.round(cam.pos.z) },
    heightCm: Math.round(heightAboveFloor / 10), distanceCm: Math.round(cam.distance / 10),
    tilt: Math.round(cam.tiltDeg), az: Math.round(cam.azDeg), pxPerMm: +(1 / mm.mean).toFixed(2),
  };
}

const ring = (n, off, tilt, minDistance) => Array.from({ length: n }, (_, i) => makeCamera(off + (360 / n) * i, tilt, { minDistance }));
const at = (x, heightCm, zCm) => cameraAt({ x: x * 10, y: SCENE.bullHeight - heightCm * 10, z: zCm * 10 });

/** Alle getesteten Aufstellungen (Gruppe, Name, Kameras). */
export function candidates() {
  const list = [];
  const add = (group, name, cams, note = '') => list.push({ group, name, cams, note });
  // A) nah, seitlich/schräg rund um die Scheibe (so nah, dass die Scheibe gerade ins Bild passt)
  for (let n = 1; n <= 6; n++) {
    for (const tilt of [35, 45, 55]) {
      for (const off of [0, 180 / n]) add('Nah um die Scheibe', `${n} × nah, ${tilt}° schräg${off ? ', gedreht' : ''}`, ring(n, off, tilt));
    }
  }
  // B) weiter weg (geringere Auflösung)
  for (const n of [1, 2, 3, 4]) for (const d of [1000, 1500]) add('Weiter weg', `${n} × ${d / 1000} m entfernt, 45° schräg`, ring(n, 0, 45, d));
  // C) frontal – hier steht der Werfer
  add('Frontal', 'Frontal hinter dem Werfer, Augenhöhe (3 m)', [at(0, 173, 300)], 'klassische „Fernseh“-Position');
  add('Frontal', 'Frontal hinter dem Werfer, 40 cm seitlich', [at(40, 173, 300)]);
  add('Frontal', 'Frontal über dem Kopf (2,3 m hoch, 2,7 m)', [at(0, 230, 270)]);
  add('Frontal', 'Frontal zwischen Werfer und Scheibe (1,2 m)', [at(0, 173, 120)], 'steht im Flug der Darts');
  add('Frontal', 'Frontal knapp über der Wurfbahn (1 m, 2,1 m hoch)', [at(0, 210, 100)]);
  add('Frontal', 'Frontal an der Decke (2,5 m hoch, 1,5 m)', [at(0, 250, 150)]);
  // C2) schräg von vorn, seitlich neben der Wurfbahn (Stativ neben dem Werfer)
  for (const [x, h, z, nm] of [[100, 173, 150, '1 m seitlich, 1,5 m vor der Scheibe'], [100, 173, 230, '1 m seitlich, auf Höhe der Oche'], [-100, 173, 230, '1 m links, auf Höhe der Oche (Körperseite)'], [60, 200, 100, '60 cm seitlich, 1 m vor der Scheibe, 2 m hoch'], [150, 173, 300, '1,5 m seitlich hinter der Oche']]) add('Neben dem Werfer', `1 × ${nm}`, [at(x, h, z)]);
  // D) flach von oben/unten/seitlich an der Wand
  for (const [az, tilt, nm] of [[270, 70, 'oben, sehr flach'], [90, 70, 'unten, sehr flach'], [0, 80, 'rechts an der Wand, fast in der Scheibenebene']]) add('Flach an der Wand', `1 × ${nm}`, [makeCamera(az, tilt)]);
  // E) Kombinationen mit einer frontalen Kamera
  add('Mit Frontalkamera', '2 seitlich + 1 über dem Kopf', [...ring(2, 0, 45), at(0, 230, 270)]);
  add('Mit Frontalkamera', '2 seitlich + 1 hinter dem Werfer', [...ring(2, 0, 45), at(0, 173, 300)]);
  add('Mit Frontalkamera', '3 nah + 1 Decke', [...ring(3, 270, 35), at(0, 250, 150)]);
  return list;
}

/** Bewertet alle Aufstellungen; gibt kompakte Ergebnisse für die Grafik zurück. */
/** Virtuelle Spiele: jeder Werfer (STANCES) wirft ein Viertel der Darts; Ergebnis gemittelt. */
export function evaluateWithThrowers(cams, turns, seed) {
  const acc = { auto: 0, asked: 0, wrong: 0, missed: 0, n: 0 };
  STANCES.forEach((st, k) => {
    MODEL.obstacles = thrower(st.dx, st.hand);
    const part = turns.filter((_, i) => i % STANCES.length === k);
    const r = evaluate(cams, part, seed + k);
    for (const key of ['auto', 'asked', 'wrong', 'missed']) acc[key] += r[key] * r.n;
    acc.n += r.n;
  });
  MODEL.obstacles = [];
  for (const key of ['auto', 'asked', 'wrong', 'missed']) acc[key] = +(acc[key] / acc.n).toFixed(2);
  return acc;
}

/** Karte: eine einzelne Kamera an jedem Rasterpunkt (Draufsicht auf Bull-Höhe bzw. Seitenansicht in der Mitte). */
export function positionMap({ darts = 600, seed = 11, plane = 'top' } = {}) {
  const turns = virtualThrows(darts, seed);
  const cells = [];
  const xs = [], ys = [];
  if (plane === 'top') { for (let x = -150; x <= 150; x += 15) xs.push(x); for (let z = 15; z <= 330; z += 15) ys.push(z); }
  else { for (let h = 30; h <= 250; h += 11) xs.push(h); for (let z = 15; z <= 330; z += 15) ys.push(z); }
  for (const a of xs) for (const z of ys) {
    const cam = plane === 'top' ? at(a, 173, z) : at(0, a, z);
    const chk = checkCamera(cam);
    let r = null;
    if (chk.valid) r = evaluateWithThrowers([cam], turns, seed);
    cells.push({ a, z, valid: chk.valid, reason: chk.reasons[0] || '', auto: r ? r.auto : null, wrong: r ? r.wrong : null, missed: r ? r.missed : null, pxPerMm: chk.pxPerMm });
  }
  return { plane, a: xs, z: ys, cells };
}

export function run({ darts = 3000, seed = 5, mapDarts = 600, log = console.log } = {}) {
  MODEL.calibSigmaPx = 1.5;
  const turns = virtualThrows(darts, seed);
  const out = [];
  for (const c of candidates()) {
    const cams = c.cams.map((cam) => checkCamera(cam));
    const valid = cams.every((k) => k.valid);
    const r = evaluateWithThrowers(c.cams, turns, seed + 2);
    out.push({ group: c.group, name: c.name, note: c.note, n: c.cams.length, valid, cams, result: { auto: r.auto, asked: r.asked, wrong: r.wrong, missed: r.missed }, score: +(valid ? merit(r) : -999).toFixed(2) });
    log(`${valid ? '✓' : '✗'} ${c.name.padEnd(46)} richtig ${String(r.auto).padStart(5)} %  Rückfrage ${String(r.asked).padStart(5)} %  falsch ${String(r.wrong).padStart(4)} %  nicht gesehen ${String(r.missed).padStart(5)} %${valid ? '' : '  ← ' + cams.flatMap((k) => k.reasons).filter((x, i, a) => a.indexOf(x) === i).join('; ')}`);
  }
  const best = {};
  for (let n = 1; n <= 6; n++) {
    const pool = out.filter((x) => x.n === n && x.valid).sort((a, b) => b.score - a.score);
    if (pool[0]) best[n] = pool[0].name;
  }
  const maps = mapDarts ? { top: positionMap({ darts: mapDarts, plane: 'top' }), side: positionMap({ darts: mapDarts, plane: 'side' }) } : null;
  return { scene: { ...SCENE, stances: STANCES.map((st) => ({ ...st, parts: thrower(st.dx, st.hand) })) }, maps, model: { pixelSigma: MODEL.pixelSigma, calibSigmaPx: MODEL.calibSigmaPx, hiddenDetectRate: MODEL.hiddenDetectRate, camera: '1920×1080, 62°' }, darts, seed, configs: out, best };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
  const res = run({ darts: Number(arg('--darts', 3000)), seed: Number(arg('--seed', 5)), mapDarts: Number(arg('--map', 600)) });
  console.log('Beste gültige Aufstellung je Anzahl:', JSON.stringify(res.best, null, 1));
  const file = arg('--json', null);
  if (file) { const fs = await import('node:fs'); fs.writeFileSync(file, JSON.stringify(res)); }
}
