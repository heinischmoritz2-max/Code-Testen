#!/usr/bin/env node
// Virtueller Nachbau des eigenen Dart-Aufbaus (aus Fotos geschätzt) + alle Kamera-Tests darin.
//
// Aufbau (Koordinaten wie im Simulator: mm, Ursprung = Bull, x rechts, y nach UNTEN, z zum Werfer hin):
//   • Scheibe One80 Gladiator III, Auffangring Ø ≈ 70 cm, Bull 1,73 m über dem Boden
//   • Holzplatte ≈ 97 × 91 cm hinter der Scheibe (Scheibenfläche ≈ 5 cm vor der Platte); die Platte hängt an
//     einer Schiene VOR EINER TÜR und lässt sich vermutlich zur Seite schieben
//   • Regal unter der Scheibe (Oberkante ≈ 43 cm unter dem Bull, ≈ 28 cm tief, ≈ 103 cm breit) mit
//     Dart-Ständer links (Flights reichen bis ≈ 26 cm unter das Bull)
//   • rechte Wand ≈ 88 cm rechts vom Bull (mit Tür nahe der Ecke)
//   • Holzbalken über der Scheibe (Unterkante ≈ 2,45 m), Dachschräge fällt nach links ab
//   • großer Schrank links an der Scheibenwand (Angabe: rechte Seite 70–100 cm vom Bull, ≈ 40 cm tief, ≈ 1,5 m hoch)
// Alle Maße sind aus den Fotos geschätzt (Maßstab: Scheibe 451 mm) – ±5 cm, bei Tiefe/Abständen eher ±10 cm.
//
// Getestet je Kameraanzahl 1–6: alle Anordnungen rund um die Scheibe (fehlwurf.mjs) × 5 Winkel × 4 Abstände
// plus Plätze, die es nur in diesem Raum gibt (auf dem Regal, an der rechten Wand, am Balken, an der Platte).
// Gewertet wie in fehlwurf.mjs (Werfer, Fehlwürfe, Trefferrisiko) – zusätzlich verdecken Regal, Ständer und
// Balken die Sicht, und jede Kamera braucht einen Platz im Raum und eine Befestigung.
//
// Aufruf: node sim/mein-raum.mjs [--counts 1,2,3,4,5,6] [--darts 4000] [--final 16000] [--json ergebnis.json]

import { MODEL, makeCamera, cameraAt, mmPerPixel, blockedByObstacles } from './kamera-simulator.mjs';
import { checkCamera } from './spieler-szene.mjs';
import { MISS, PATTERNS, TILTS, DISTANCES, throwsWithMisses, evaluateMisses, summarize, hitRisk, meritMiss } from './fehlwurf.mjs';

const B = (x0, x1, y0, y1, z0, z1, name, kind) => ({ box: { min: { x: x0, y: y0, z: z0 }, max: { x: x1, y: y1, z: z1 } }, name, kind });

export const ROOM = {
  bullHeight: 1730,
  rightWall: 880,                 // x der rechten Wand
  wall: -85,                      // z der Wand hinter der Platte
  panel: B(-485, 485, -480, 430, -85, -50, 'Holzplatte', 'unit'),
  shelf: B(-490, 540, 430, 455, -85, 230, 'Regal', 'unit'),
  shelfLip: B(-490, 540, 405, 455, 212, 230, 'Regalkante', 'unit'),
  holder: B(-460, -195, 265, 430, -50, 60, 'Dart-Ständer', 'obstacle'),
  beam: B(-360, -120, -1400, -720, -85, 160, 'Balken', 'obstacle'),
  surroundRadius: 350,
  ceiling: 2900,                  // Raumhöhe über der Scheibe (geschätzt)
  slope: { startX: -600, perMm: 1 }, // links davon fällt die Dachschräge mit 45° ab
  rightDoor: { from: 100, to: 900, hingeZ: 900 }, // Tür in der rechten Wand (Klinke zur Ecke hin)
  cabinet: null, // großer Schrank links – setCabinet()
};
/**
 * Großer Schrank links an der Scheibenwand. Lage nicht vermessen: rechte Seite rightX mm links vom Bull (negativ),
 * Tiefe depth mm von der Wand, Höhe height mm über dem Boden.
 */
export function setCabinet(rightX = -1300, depth = 600, height = 2000, width = 1200) {
  ROOM.cabinet = B(rightX - width, rightX, ROOM.bullHeight - height, ROOM.bullHeight, ROOM.wall, ROOM.wall + depth, 'Schrank', 'obstacle');
  ROOM_OBSTACLES.splice(0, ROOM_OBSTACLES.length, ...roomBoxes());
  return ROOM.cabinet;
}
const roomBoxes = () => [ROOM.shelf, ROOM.shelfLip, ROOM.holder, ROOM.beam, ...(ROOM.cabinet ? [ROOM.cabinet] : [])];
export const ROOM_OBSTACLES = roomBoxes();
setCabinet(-850, 400, 1500); // Mitte der Angabe 70–100 cm; 70 und 100 cm geprüft: gleiche Empfehlungen

/** Raumhöhe an der Stelle x (mm über dem Boden). */
export function ceilingAt(x) {
  return x < ROOM.slope.startX ? ROOM.ceiling - (ROOM.slope.startX - x) * ROOM.slope.perMm : ROOM.ceiling;
}

const inBox = (p, b, m = 0) => p.x > b.min.x - m && p.x < b.max.x + m && p.y > b.min.y - m && p.y < b.max.y + m && p.z > b.min.z - m && p.z < b.max.z + m;
const boxDist = (p, b) => Math.hypot(Math.max(b.min.x - p.x, 0, p.x - b.max.x), Math.max(b.min.y - p.y, 0, p.y - b.max.y), Math.max(b.min.z - p.z, 0, p.z - b.max.z));

/** Anteil der Scheibe, den Regal, Ständer oder Balken für diese Kamera verdecken. */
export function roomBlockedShare(cam) {
  let blocked = 0, n = 0;
  for (let y = -170; y <= 170; y += 20) for (let x = -170; x <= 170; x += 20) {
    if (Math.hypot(x, y) > 170) continue;
    n++;
    if (blockedByObstacles(cam, { x, y, z: 0 }, ROOM_OBSTACLES)) blocked++;
  }
  return blocked / n;
}

/** Wo und wie wird die Kamera befestigt? */
export function mountFor(p) {
  const unit = Math.min(boxDist(p, ROOM.panel.box), boxDist(p, ROOM.shelf.box));
  const onShelf = p.y > ROOM.shelf.box.min.y - 160 && p.y < ROOM.shelf.box.min.y && p.z < ROOM.shelf.box.max.z && Math.abs(p.x) < 500;
  if (onShelf) return { kind: 'regal', text: 'steht auf dem Regal', arm: 0 };
  const cab = ROOM.cabinet?.box;
  if (cab && p.y < cab.min.y && cab.min.y - p.y <= 400 && p.x > cab.min.x - 50 && p.x < cab.max.x + 50 && p.z < cab.max.z + 350) return { kind: 'schrank', text: p.z > cab.max.z ? `auf dem Schrank, Arm ≈ ${Math.round((p.z - cab.max.z) / 10)} cm nach vorn` : (cab.min.y - p.y > 150 ? 'auf dem Schrank (kleines Stativ)' : 'steht auf dem Schrank'), arm: Math.max(0, p.z - cab.max.z) };
  if (ROOM.cabinet && boxDist(p, ROOM.cabinet.box) <= 200 && boxDist(p, ROOM.cabinet.box) < unit) return { kind: 'schrank', text: `am Schrank links (Arm ≈ ${Math.round(boxDist(p, ROOM.cabinet.box) / 10)} cm)`, arm: boxDist(p, ROOM.cabinet.box) };
  if (p.x > ROOM.rightWall - 200) return { kind: 'wand', text: `an der rechten Wand (Arm ≈ ${Math.round((ROOM.rightWall - p.x) / 10)} cm)`, arm: ROOM.rightWall - p.x };
  if (inBox({ ...p, y: p.y }, { min: { x: ROOM.beam.box.min.x - 150, y: -2000, z: -100 }, max: { x: ROOM.beam.box.max.x + 150, y: ROOM.beam.box.max.y + 150, z: ROOM.beam.box.max.z + 250 } })) return { kind: 'balken', text: 'am Balken über der Scheibe', arm: boxDist(p, ROOM.beam.box) };
  if (unit <= 650) {
    const where = boxDist(p, ROOM.shelf.box) < boxDist(p, ROOM.panel.box) ? 'Regalkante' : 'Holzplatte';
    return { kind: 'platte', text: `Arm an der ${where} (≈ ${Math.round(unit / 10)} cm)`, arm: unit };
  }
  return { kind: 'stativ', text: 'Stativ auf dem Boden', arm: unit };
}

/** Passt die Kamera in den Raum? Gründe (ungültig) und Hinweise. */
export function checkRoom(cam) {
  const p = cam.pos;
  const reasons = [], notes = [];
  const height = ROOM.bullHeight - p.y;
  if (p.x > ROOM.rightWall - 40) reasons.push('steckt in der rechten Wand');
  if (height > ceilingAt(p.x) - 60) reasons.push('über der Decke / in der Dachschräge');
  if (p.z < ROOM.panel.box.max.z + 30 && Math.abs(p.x) < 520) reasons.push('hinter / in der Holzplatte');
  for (const b of roomBoxes()) if (inBox(p, b.box, 40)) reasons.push(`steckt in: ${b.name}`);
  const blocked = roomBlockedShare(cam);
  if (blocked > 0.02) reasons.push(`Regal, Balken oder Schrank verdecken ${Math.round(blocked * 100)} % der Scheibe`);
  const mount = mountFor(p);
  if (mount.kind === 'stativ') notes.push('braucht ein Stativ im Raum');
  // Tür in der rechten Wand: falls sie in den Dartraum aufgeht, schwenkt sie bis ≈ 80 cm in den Raum
  const d = ROOM.rightDoor;
  if (Math.hypot(ROOM.rightWall - p.x, d.hingeZ - p.z) < d.to - d.from + 60 && p.z > d.from - 100 && p.z < d.hingeZ + 100 && height < 2100) notes.push('im Schwenkbereich der rechten Tür, falls sie zum Dartraum aufgeht (laut Fotos eher nicht)');
  return { reasons, notes, mount, roomBlockedPct: Math.round(blocked * 100) };
}

// ---------------------------------------------------------------- Plätze, die es nur hier gibt
const Y = (heightCm) => ROOM.bullHeight - heightCm * 10;
export const SPOTS = {
  'Regal Mitte': () => cameraAt({ x: 0, y: 350, z: 150 }),
  'Regal rechts': () => cameraAt({ x: 320, y: 350, z: 150 }),
  'Regal links (neben dem Ständer)': () => cameraAt({ x: -110, y: 350, z: 150 }),
  'rechte Wand, Bullhöhe': () => cameraAt({ x: 820, y: 0, z: 450 }),
  'rechte Wand, 25 cm höher': () => cameraAt({ x: 820, y: -250, z: 450 }),
  'rechte Wand, weiter vorn': () => cameraAt({ x: 820, y: 0, z: 750 }),
  'am Balken': () => cameraAt({ x: -240, y: Y(242), z: 220 }),
  'Plattenoberkante Mitte': () => cameraAt({ x: 0, y: -560, z: 220 }),
  'Plattenoberkante rechts': () => cameraAt({ x: 380, y: -560, z: 220 }),
  'Plattenrand links': () => cameraAt({ x: -560, y: 0, z: 300 }),
  'Plattenrand rechts': () => cameraAt({ x: 560, y: 0, z: 300 }),
  'Arm links 35°': () => makeCamera(180, 35),
  'Arm rechts 35°': () => makeCamera(0, 35),
  'Arm unten links 35°': () => makeCamera(135, 35),
  'Arm unten rechts 35°': () => makeCamera(45, 35),
  'Arm unten 35°': () => makeCamera(90, 35),
  'Arm links 45°': () => makeCamera(180, 45),
  // auf dem Schrank links (Oberkante 1,5 m, Vorderkante 40 cm vor der Wand) – Lage hängt am Schrank
  'Schrank oben, Handy steht': () => cameraAt({ x: ROOM.cabinet.box.max.x - 50, y: ROOM.cabinet.box.min.y - 80, z: ROOM.cabinet.box.max.z - 40 }),
  'Schrank oben, Mini-Stativ 25 cm': () => cameraAt({ x: ROOM.cabinet.box.max.x - 50, y: ROOM.cabinet.box.min.y - 330, z: ROOM.cabinet.box.max.z - 40 }),
  'Schrank oben, Arm 30 cm nach vorn': () => cameraAt({ x: ROOM.cabinet.box.max.x - 50, y: ROOM.cabinet.box.min.y - 200, z: ROOM.cabinet.box.max.z + 260 }),
  'Schrank Seite, Arm nach rechts': () => cameraAt({ x: -560, y: 0, z: 300 }),
  'Arm rechts 45°': () => makeCamera(0, 45),
};
export const ROOM_SETS = {
  1: [['Regal Mitte'], ['Regal rechts'], ['rechte Wand, Bullhöhe'], ['rechte Wand, weiter vorn'], ['am Balken'], ['Plattenoberkante Mitte'], ['Plattenrand rechts'], ['Plattenrand links']],
  2: [['Plattenrand links', 'Plattenrand rechts'], ['Regal links (neben dem Ständer)', 'Regal rechts'], ['Arm links 35°', 'rechte Wand, Bullhöhe'], ['Regal Mitte', 'rechte Wand, Bullhöhe'], ['Plattenoberkante Mitte', 'Regal Mitte'], ['Arm links 35°', 'Regal rechts'], ['Plattenrand links', 'rechte Wand, weiter vorn']],
  3: [['Plattenrand links', 'Plattenrand rechts', 'Regal Mitte'], ['Arm links 35°', 'rechte Wand, Bullhöhe', 'Arm unten 35°'], ['Arm links 35°', 'Arm rechts 35°', 'Regal Mitte'], ['Arm unten links 35°', 'Arm unten rechts 35°', 'rechte Wand, 25 cm höher'], ['Arm links 45°', 'Arm rechts 45°', 'Plattenoberkante Mitte']],
  4: [['Plattenrand links', 'Plattenrand rechts', 'Regal links (neben dem Ständer)', 'Regal rechts'], ['Arm links 35°', 'Arm rechts 35°', 'Arm unten links 35°', 'rechte Wand, Bullhöhe'], ['Arm links 35°', 'Arm unten links 35°', 'Arm unten rechts 35°', 'rechte Wand, 25 cm höher'], ['Arm links 45°', 'Arm rechts 45°', 'Arm unten 35°', 'Plattenoberkante Mitte']],
  5: [['Arm links 35°', 'Arm rechts 35°', 'Arm unten links 35°', 'Arm unten rechts 35°', 'rechte Wand, 25 cm höher'], ['Plattenrand links', 'Plattenrand rechts', 'Arm unten links 35°', 'Arm unten rechts 35°', 'Arm unten 35°'], ['Arm links 35°', 'Arm unten links 35°', 'Arm unten 35°', 'Arm unten rechts 35°', 'rechte Wand, Bullhöhe']],
  6: [['Arm links 35°', 'Arm rechts 35°', 'Arm unten links 35°', 'Arm unten rechts 35°', 'Arm unten 35°', 'rechte Wand, 25 cm höher'], ['Plattenrand links', 'Plattenrand rechts', 'Arm unten links 35°', 'Arm unten rechts 35°', 'Arm links 45°', 'Arm rechts 45°'], ['Arm links 35°', 'Arm unten links 35°', 'Arm unten 35°', 'Arm unten rechts 35°', 'rechte Wand, Bullhöhe', 'Plattenoberkante Mitte']],
};

const distName = (d) => (d ? `${(d / 1000).toLocaleString('de-DE')} m` : 'nah');
/** Bewertet beliebige Sätze benannter Plätze (z. B. neue Plätze) mit denselben Würfen wie run(). */
export function evaluateSets(sets, { darts = 4000, final = 16000, risk = 400000, seed = 21, log = console.log } = {}) {
  MODEL.calibSigmaPx = 1.5;
  const turnsFinal = throwsWithMisses(final, seed + 100);
  const riskDarts = throwsWithMisses(risk, seed + 200).flat();
  return sets.map((set) => {
    const c = { n: set.length, group: 'Plätze in diesem Raum', pattern: set.join(' + '), tilt: null, dist: null, name: set.join(' + '), make: () => set.map((s) => SPOTS[s]()), spots: set };
    const r = evalCandidate(c, turnsFinal, seed + 5, riskDarts);
    log(`${r.valid ? '✓' : '✗'} ${r.name.padEnd(70)} richtig ${r.all.autoAll} %  falsch ${r.all.wrongAll} %  Treffer/10k ${r.all.hitsPer10k}  ${r.cams.map((k) => `${k.t}° ${k.mount}`).join(' | ')}${r.valid ? '' : '  ← ' + [...new Set(r.cams.flatMap((k) => k.r))].join('; ')}`);
    return r;
  });
}

/** Alle Aufstellungen für n Kameras: Anordnungen rund um die Scheibe × Winkel × Abstand + Plätze im Raum. */
export function candidates(n) {
  const out = [];
  for (const pat of PATTERNS[n] || []) for (const tilt of TILTS) for (const dist of DISTANCES) {
    out.push({ n, group: 'rund um die Scheibe', pattern: pat.name, tilt, dist, name: `${pat.name}, ${tilt}°, ${distName(dist)}`, make: () => pat.az.map((az) => makeCamera(az, tilt, { minDistance: dist })) });
  }
  for (const set of ROOM_SETS[n] || []) {
    out.push({ n, group: 'Plätze in diesem Raum', pattern: set.join(' + '), tilt: null, dist: null, name: set.join(' + '), make: () => set.map((s) => SPOTS[s]()), spots: set });
  }
  return out;
}

/** Rangfolge in diesem Raum: Kamera-Treffer zählen doppelt so stark wie in fehlwurf.mjs (getroffenes Handy = Schaden). */
export const meritRoom = (s) => meritMiss(s) - 0.5 * s.hitsPer10k;
/** Strafpunkte für die Rangfolge: Stativ im Raum, mögliche Tür-Kollision (Zahl je Kamera). */
const PENALTY = { stativ: 1.5, door: 0 }; // Tür rechts geht nach den Fotos vermutlich vom Dartraum weg auf → nur Hinweis
export function evalCandidate(c, turns, seed, riskDarts) {
  const camsObj = c.make();
  const cams = camsObj.map((cam, i) => {
    const k = checkCamera(cam);
    const r = checkRoom(cam);
    const reasons = [...k.reasons.filter((x) => x !== 'höher als die Raumdecke'), ...r.reasons];
    return { p: [k.pos.x, k.pos.y, k.pos.z], h: k.heightCm, d: k.distanceCm, t: k.tilt, px: +(1 / mmPerPixel(cam, { x: 0, y: 0 }).mean).toFixed(2), r: [...new Set(reasons)], notes: r.notes, mount: r.mount.text, mountKind: r.mount.kind, spot: c.spots?.[i] || null };
  });
  const valid = cams.every((k) => k.r.length === 0);
  const { per } = evaluateMisses(camsObj, turns, seed, ROOM_OBSTACLES);
  const all = summarize(per);
  const byLevel = Object.fromEntries(MISS.levels.map((L) => [L.id, summarize(per, [L.id])]));
  const risk = hitRisk(camsObj, riskDarts);
  all.hitsPer10k = risk.all;
  for (const L of MISS.levels) byLevel[L.id].hitsPer10k = risk.per10k[L.id];
  const penalty = cams.reduce((s, k) => s + (k.mountKind === 'stativ' ? PENALTY.stativ : 0) + (k.notes.some((x) => /Tür/.test(x)) ? PENALTY.door : 0), 0);
  return { n: c.n, group: c.group, pattern: c.pattern, tilt: c.tilt, dist: c.dist, name: c.name, valid, cams, all, byLevel, hits: risk.samples, penalty, score: +(valid ? meritRoom(all) - penalty : -999).toFixed(2) };
}

export function run({ counts = [1, 2, 3, 4, 5, 6], darts = 4000, final = 16000, risk = 400000, seed = 21, log = console.log } = {}) {
  MODEL.calibSigmaPx = 1.5;
  const turns = throwsWithMisses(darts, seed);
  const turnsFinal = throwsWithMisses(final, seed + 100);
  const riskDarts = throwsWithMisses(risk, seed + 200).flat();
  const result = {};
  for (const n of counts) {
    const cands = candidates(n);
    const rows = cands.map((c) => {
      const r = evalCandidate(c, turns, seed + 2, riskDarts);
      log(`${r.valid ? '✓' : '✗'} ${n} Kam. ${r.name.padEnd(60)} richtig ${String(r.all.autoAll).padStart(5)} %  falsch ${String(r.all.wrongAll).padStart(4)} %  Treffer/10k ${String(r.all.hitsPer10k).padStart(6)}  Strafe ${r.penalty}${r.valid ? '' : '  ← ' + [...new Set(r.cams.flatMap((k) => k.r))].join('; ')}`);
      return r;
    });
    // je Anordnung die beste gültige Einstellung + die besten 8 insgesamt mit eigenen, 4× so vielen Würfen nachrechnen
    const byPattern = new Map();
    for (const r of rows.filter((x) => x.valid)) if (!byPattern.has(r.pattern) || byPattern.get(r.pattern).score < r.score) byPattern.set(r.pattern, r);
    const top = [...new Set([...rows.filter((x) => x.valid).sort((a, b) => b.score - a.score).slice(0, 8), ...byPattern.values()])];
    const finals = top.map((r) => {
      const f = evalCandidate(cands.find((c) => c.name === r.name), turnsFinal, seed + 5, riskDarts);
      log(`  ★ ${f.name}: richtig ${f.all.autoAll} %, falsch ${f.all.wrongAll} %, Treffer/10k ${f.all.hitsPer10k}, Strafe ${f.penalty} (${final} Darts)`);
      return f;
    }).sort((a, b) => b.score - a.score);
    result[n] = { rows, finals };
  }
  const misses = turnsFinal.flat().filter((d) => d.r > 170);
  const sample = misses.filter((_, i) => i % Math.max(1, Math.floor(misses.length / 1500)) === 0).slice(0, 1500).map((d) => [Math.round(d.p.x), Math.round(d.p.y), d.lvl, d.wild ? 1 : 0]);
  return { counts: result, room: ROOM, misses: sample, miss: MISS, darts, final, risk };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
  const counts = String(arg('--counts', '1,2,3,4,5,6')).split(',').map(Number);
  const res = run({ counts, darts: Number(arg('--darts', 4000)), final: Number(arg('--final', 16000)), risk: Number(arg('--risk', 400000)) });
  for (const n of counts) console.log(`Beste mit ${n} Kamera(s):`, res.counts[n].finals.slice(0, 3).map((f) => `${f.name} (${f.all.autoAll} % richtig, ${f.all.wrongAll} % falsch, ${f.all.hitsPer10k} Treffer/10k, ${f.cams.map((k) => k.mount).join(' | ')})`));
  const file = arg('--json', null);
  if (file) { const fs = await import('node:fs'); fs.writeFileSync(file, JSON.stringify(res)); }
}
