#!/usr/bin/env node
// Kamera-Simulator: Wie viele Kameras, wo aufstellen?
//
// Simuliert virtuelle Spiele (Bot-Würfe mit realistischer Streuung, Darts bleiben bis zum Ziehen stecken)
// und für jede Kamera, was sie sehen würde:
//   • 3D-Modell: Scheibe in der Ebene z = 0 (x rechts, y unten, mm), Kameras vor der Scheibe (z > 0).
//   • Darts als Zylinder (Spitze, Barrel, Schaft, Flight) mit zufälligem Steckwinkel.
//   • Lochkamera mit 1920 × 1080 px und iPhone-ähnlichem Bildwinkel, auf die Mitte gerichtet,
//     so nah wie möglich, solange die ganze Scheibe im Bild ist (wie in der App verlangt).
//   • Sichtbarkeit: Ist die Spitze verdeckt (vom eigenen Barrel/Flight oder von Darts, die schon stecken)?
//     Dann sieht die Erkennung nur das sichtbare Ende – genau das wird gemessen.
//   • Messfehler: Pixelrauschen an der Spitze, zurückprojiziert auf die Scheibe (echte, schräge Geometrie).
//     Die gemeldete Unsicherheit (errMm) wird wie in der App berechnet.
// Gewertet wird mit der ECHTEN Logik der App (js/fusion.js: Mehrheit, Achsenschnitt, Draht-Abstand).
//
// Grenzen (ehrlich): kein Licht, keine Schatten, keine Bildverarbeitung – die Erkennung selbst wird nur über
// ein Fehlermodell nachgebildet. Die Zahlen zeigen, welche Aufstellung GEOMETRISCH besser ist; die echte
// Erkennungsrate muss an der Scheibe mit dem Messmodus gemessen werden.
//
// Aufruf: node sim/kamera-simulator.mjs [--darts 6000] [--seed 1] [--json ergebnis.json]

import { fuseDetections } from '../js/fusion.js';
import { scoreAt, CALIBRATION_TARGETS } from '../js/board.js';
import { computeHomography, applyHomography } from '../js/homography.js';
import { X01Game } from '../js/game.js';
import { botDart, mulberry32 } from '../js/bot.js';

// ------------------------------------------------------------------ Parameter

export const CAMERA = { width: 1920, height: 1080, hfovDeg: 62 }; // iPhone/iPad 1×, 16:9-Video
export const MODEL = {
  boardFitRadius: 190,   // mm – Scheibe (170) plus Rand muss ins Bild passen
  frameMargin: 0.06,     // Rand im Bild
  minLateral: 280,       // mm – Kamera seitlich außerhalb der Wurfbahn (Scheibe + Surround)
  pixelSigma: 0.8,       // px – Messrauschen der Spitze (Bild)
  calibSigmaPx: 1.5,     // px – Fehler beim Setzen jedes Kalibrierpunkts (von Hand, mit Lupe)
  calibEvery: 120,       // nach so vielen Darts neue Kalibrierung (= viele verschiedene Aufbauten)
  reportedErrPx: 1.5,    // px – wie in der App (Mindestunsicherheit der Feinstufe)
  hiddenDetectRate: 0.8, // Anteil verdeckter Spitzen, die die Erkennung auch als verdeckt meldet
  pitchDeg: [10, 6],     // Steckwinkel: Flight höher als die Spitze (Mittel, Streuung)
  yawDeg: [0, 7],
  // feste Hindernisse (z. B. der Werfer an der Abwurflinie): Kapseln {a, b, r} und Kugeln {c, r}
  obstacles: [],
  // Auswertebereich der App (camera.js MASK_RADIUS_MM = 240): Bildpunkte, die auf der Scheibenebene weiter
  // außen liegen, wertet die App nicht aus. null = aus (Standard der älteren Läufe).
  maskRadius: null,
};
// Dart von der Spitze aus (mm entlang der Achse) – Radius des jeweiligen Abschnitts
const DART_PARTS = [
  { from: 0, to: 30, r: 1.1, part: 'Spitze' },
  { from: 30, to: 78, r: 3.6, part: 'Barrel' },
  { from: 78, to: 112, r: 2.3, part: 'Schaft' },
  { from: 112, to: 150, r: 11, part: 'Flight' },
];

// ------------------------------------------------------------------ Vektoren

const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const mul = (a, s) => ({ x: a.x * s, y: a.y * s, z: a.z * s });
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const len = (a) => Math.sqrt(dot(a, a));
const norm = (a) => mul(a, 1 / len(a));

// ------------------------------------------------------------------ Kamera

/**
 * Kamera aus Richtung: azDeg = Winkel um die Scheibe (0 = rechts, 90 = unten, 180 = links, 270 = oben),
 * tiltDeg = Winkel zur Senkrechten der Scheibe (0 = frontal, 90 = in der Scheibenebene).
 * Abstand: so nah wie möglich, ganze Scheibe im Bild, seitlich außerhalb der Wurfbahn.
 */
export function makeCamera(azDeg, tiltDeg, opts = {}) {
  const az = (azDeg * Math.PI) / 180, tilt = (tiltDeg * Math.PI) / 180;
  const dir = { x: Math.sin(tilt) * Math.cos(az), y: Math.sin(tilt) * Math.sin(az), z: Math.cos(tilt) }; // Mitte → Kamera
  const fpx = CAMERA.width / 2 / Math.tan((CAMERA.hfovDeg * Math.PI) / 360);
  const at = (d) => basis({ x: 0, y: 0, z: 0 }, add({ x: 0, y: 0, z: 0 }, mul(dir, d)), fpx);
  const fits = (cam) => {
    for (let k = 0; k < 72; k++) {
      const a = (k * Math.PI) / 36;
      const p = project(cam, { x: Math.cos(a) * MODEL.boardFitRadius, y: Math.sin(a) * MODEL.boardFitRadius, z: 0 });
      const mx = CAMERA.width * MODEL.frameMargin, my = CAMERA.height * MODEL.frameMargin;
      if (!p || p.u < mx || p.u > CAMERA.width - mx || p.v < my || p.v > CAMERA.height - my) return false;
    }
    return true;
  };
  let lo = 150, hi = 4000;
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (fits(at(mid))) hi = mid; else lo = mid; }
  let d = Math.max(hi, opts.minDistance || 0);
  const lateral = d * Math.sin(tilt);
  if (lateral < MODEL.minLateral) d = MODEL.minLateral / Math.max(Math.sin(tilt), 1e-3);
  const cam = at(d);
  cam.azDeg = azDeg; cam.tiltDeg = tiltDeg; cam.distance = d;
  return cam;
}

/** Bildgröße dieser Kamera (eigenes Objektiv / Hochformat) oder die gemeinsame. */
const camW = (cam) => cam.w ?? CAMERA.width;
const camH = (cam) => cam.h ?? CAMERA.height;

/**
 * Kamera an fester Position (mm), auf die Scheibenmitte gerichtet.
 * lens (optional): eigenes Bild für diese Kamera, z. B. Hochformat oder Weitwinkel { width, height, hfovDeg }.
 */
export function cameraAt(pos, lens = null) {
  const L = lens || CAMERA;
  const fpx = L.width / 2 / Math.tan((L.hfovDeg * Math.PI) / 360);
  const cam = basis({ x: 0, y: 0, z: 0 }, pos, fpx);
  if (lens) { cam.w = lens.width; cam.h = lens.height; }
  const d = len(pos);
  cam.distance = d;
  cam.tiltDeg = +((Math.acos(Math.max(-1, Math.min(1, pos.z / d))) * 180) / Math.PI).toFixed(1);
  cam.azDeg = Math.round(((Math.atan2(pos.y, pos.x) * 180) / Math.PI + 360) % 360);
  return cam;
}

/** Ist die ganze Scheibe (inkl. Rand) im Bild? */
export function boardInFrame(cam, radius = MODEL.boardFitRadius) {
  for (let k = 0; k < 72; k++) {
    const a = (k * Math.PI) / 36;
    const p = project(cam, { x: Math.cos(a) * radius, y: Math.sin(a) * radius, z: 0 });
    if (!p || p.u < 0 || p.u > camW(cam) || p.v < 0 || p.v > camH(cam)) return false;
  }
  return true;
}

function basis(target, pos, fpx) {
  const f = norm(sub(target, pos));
  let worldUp = { x: 0, y: -1, z: 0 }; // y zeigt nach unten → „oben“ ist −y
  if (Math.abs(dot(f, worldUp)) > 0.99) worldUp = { x: 1, y: 0, z: 0 };
  const r = norm(cross(f, worldUp));
  const u = cross(r, f);
  return { pos, f, r, u, fpx };
}

/** 3D-Punkt → Bildpunkt (px); null, wenn hinter der Kamera. */
export function project(cam, p) {
  const d = sub(p, cam.pos);
  const z = dot(d, cam.f);
  if (z <= 1) return null;
  return { u: camW(cam) / 2 + (cam.fpx * dot(d, cam.r)) / z, v: camH(cam) / 2 - (cam.fpx * dot(d, cam.u)) / z };
}

/** Bildpunkt → Punkt auf der Scheibe (z = 0) – das macht die Homographie der App. */
export function backProject(cam, px) {
  const x = (px.u - camW(cam) / 2) / cam.fpx, y = (camH(cam) / 2 - px.v) / cam.fpx;
  const dir = add(add(cam.f, mul(cam.r, x)), mul(cam.u, y));
  const s = -cam.pos.z / dir.z;
  return { x: cam.pos.x + dir.x * s, y: cam.pos.y + dir.y * s };
}

/** mm pro Pixel an einem Scheibenpunkt – wie camera.mmPerPixel() der App (Mittel aus x- und y-Richtung). */
export function mmPerPixel(cam, b) {
  const p = project(cam, { x: b.x, y: b.y, z: 0 });
  const a = backProject(cam, p), bx = backProject(cam, { u: p.u + 1, v: p.v }), by = backProject(cam, { u: p.u, v: p.v + 1 });
  const dx = Math.hypot(bx.x - a.x, bx.y - a.y), dy = Math.hypot(by.x - a.x, by.y - a.y);
  return { mean: (dx + dy) / 2, max: Math.max(dx, dy), min: Math.min(dx, dy) };
}

/**
 * Kalibrierung wie in der App: 4 Punkte (Doppel 20/6/3/11) von Hand gesetzt – mit Fehler.
 * Ergebnis: Homographie normiertes Bild → Scheibe (mm), so wie camera.js sie nutzt.
 */
export function calibrate(cam, rng, sigmaPx = MODEL.calibSigmaPx) {
  const pts = CALIBRATION_TARGETS.map((t) => {
    const p = project(cam, { x: t.x, y: t.y, z: 0 });
    return { x: (p.u + gauss(rng) * sigmaPx) / CAMERA.width, y: (p.v + gauss(rng) * sigmaPx) / CAMERA.height };
  });
  return computeHomography(pts, CALIBRATION_TARGETS);
}

/** Bildpunkt → Scheibe über die (fehlerbehaftete) Kalibrierung der App. */
function appMap(H, px) { return applyHomography(H, { x: px.u / CAMERA.width, y: px.v / CAMERA.height }); }

/** wie camera.mmPerPixel(): Mittel der mm pro Pixel in x- und y-Richtung, über die App-Kalibrierung */
function appMmPerPx(H, px) {
  const a = appMap(H, px), bx = appMap(H, { u: px.u + 1, v: px.v }), by = appMap(H, { u: px.u, v: px.v + 1 });
  const dx = Math.hypot(bx.x - a.x, bx.y - a.y), dy = Math.hypot(by.x - a.x, by.y - a.y);
  return { mean: (dx + dy) / 2, max: Math.max(dx, dy) };
}

// ------------------------------------------------------------------ Darts und Verdeckung

function gauss(rng) { let u = 0; while (!u) u = rng(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng()); }

/** Steckender Dart: Spitze auf der Scheibe, Achse zeigt (leicht nach oben, zufällig) zum Werfer. */
export function makeDart(tip, rng) {
  const pitch = ((MODEL.pitchDeg[0] + gauss(rng) * MODEL.pitchDeg[1]) * Math.PI) / 180;
  const yaw = ((MODEL.yawDeg[0] + gauss(rng) * MODEL.yawDeg[1]) * Math.PI) / 180;
  const axis = norm({ x: Math.tan(yaw), y: -Math.tan(pitch), z: 1 });
  return { tip: { x: tip.x, y: tip.y, z: 0 }, axis };
}
const along = (dart, t) => add(dart.tip, mul(dart.axis, t));

/** Kürzester Abstand zwischen Strecken P0P1 und Q0Q1, dazu die Parameter s (auf P) und t (auf Q). */
function segDist(P0, P1, Q0, Q1) {
  const u = sub(P1, P0), v = sub(Q1, Q0), w = sub(P0, Q0);
  const a = dot(u, u), b = dot(u, v), c = dot(v, v), d = dot(u, w), e = dot(v, w);
  const D = a * c - b * b;
  let sN, sD = D, tN, tD = D;
  if (D < 1e-9) { sN = 0; sD = 1; tN = e; tD = c; } else {
    sN = b * e - c * d; tN = a * e - b * d;
    if (sN < 0) { sN = 0; tN = e; tD = c; } else if (sN > sD) { sN = sD; tN = e + b; tD = c; }
  }
  if (tN < 0) { tN = 0; if (-d < 0) sN = 0; else if (-d > a) sN = sD; else { sN = -d; sD = a; } } else if (tN > tD) {
    tN = tD; if (-d + b < 0) sN = 0; else if (-d + b > a) sN = sD; else { sN = -d + b; sD = a; }
  }
  const s = Math.abs(sN) < 1e-9 ? 0 : sN / sD, t = Math.abs(tN) < 1e-9 ? 0 : tN / tD;
  return { dist: len(sub(add(w, mul(u, s)), mul(v, t))), s, t };
}

/** Ist der 3D-Punkt p (auf Dart self bei Position tSelf) von der Kamera aus verdeckt? */
/** Verdeckt ein festes Hindernis (Werfer) die Sichtlinie Kamera → p? */
/** Schneidet die Strecke a → b einen Quader {min, max}? Liefert den ersten Parameter t (0 … 1) oder null. */
export function segmentBox(a, b, min, max) {
  let t0 = 0, t1 = 1;
  for (const k of ['x', 'y', 'z']) {
    const d = b[k] - a[k];
    if (Math.abs(d) < 1e-9) { if (a[k] < min[k] || a[k] > max[k]) return null; continue; }
    let ta = (min[k] - a[k]) / d, tb = (max[k] - a[k]) / d;
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
    if (t0 > t1) return null;
  }
  return t0;
}

export function blockedByObstacles(cam, p, obstacles = MODEL.obstacles) {
  for (const o of obstacles) {
    if (o.box) {
      // Quader (Regal, Balken, Dart-Ständer …): Sichtlinie schneidet ihn vor dem Punkt
      const t = segmentBox(cam.pos, p, o.box.min, o.box.max);
      if (t !== null && t < 0.995) return true;
    } else if (o.c) {
      // Kugel: Abstand Mittelpunkt → Sichtlinie (segDist kann keine Strecke der Länge 0)
      const u = sub(p, cam.pos), a = dot(u, u);
      const s = Math.max(0, Math.min(1, dot(sub(o.c, cam.pos), u) / a));
      if (len(sub(add(cam.pos, mul(u, s)), o.c)) < o.r && s < 0.995) return true;
    } else {
      const r = segDist(cam.pos, p, o.a, o.b);
      if (r.dist < o.r && r.s < 0.995) return true;
    }
  }
  return false;
}

function occluded(cam, p, darts, self, tSelf) {
  if (MODEL.obstacles.length && blockedByObstacles(cam, p)) return true;
  for (const d of darts) {
    for (const part of DART_PARTS) {
      // eigener Dart: nur Abschnitte deutlich hinter dem Punkt können ihn verdecken
      if (d === self && part.to <= tSelf + 8) continue;
      const from = d === self ? Math.max(part.from, tSelf + 8) : part.from;
      const r = segDist(cam.pos, p, along(d, from), along(d, part.to));
      // s < 0.995: Verdecker liegt zwischen Kamera und Punkt (nicht dahinter)
      if (r.dist < part.r && r.s < 0.995) return true;
    }
  }
  return false;
}

/**
 * Was meldet eine Kamera für einen Dart? (wie camera.js → Ereignis 'dart')
 * @returns {null | {camId, tip, tail, confidence, errMm, tipHidden, trueHidden}}
 */
export function observe(cam, camId, dart, darts, rng, H = null) {
  // Sichtbarkeit entlang des Darts (alle 3 mm)
  const vis = [];
  for (let t = 0; t <= 150; t += 3) {
    const p = along(dart, t);
    const px = project(cam, p);
    const inFrame = px && px.u >= 0 && px.u <= camW(cam) && px.v >= 0 && px.v <= camH(cam);
    const inMask = !inFrame || !MODEL.maskRadius || (() => { const q = backProject(cam, px); return Math.hypot(q.x, q.y) < MODEL.maskRadius; })();
    vis.push({ t, ok: !!inFrame && inMask && !occluded(cam, p, darts, dart, t) });
  }
  const shown = vis.filter((v) => v.ok).length / vis.length;
  if (shown < 0.25) return null; // kaum etwas zu sehen → diese Kamera meldet nichts
  const tipVisible = vis[0].ok;
  const firstVisible = vis.find((v) => v.ok).t;
  // Erkennung sieht die Spitze – oder nur das sichtbare Ende (dann landet der Punkt weiter hinten)
  const seenEnd = tipVisible ? 0 : firstVisible;
  const pTip = project(cam, along(dart, seenEnd));
  const noisy = { u: pTip.u + gauss(rng) * MODEL.pixelSigma, v: pTip.v + gauss(rng) * MODEL.pixelSigma };
  const tailPx = project(cam, along(dart, 150));
  // ohne Kalibrierfehler: exakte Rückprojektion; mit: über die Homographie der App
  const tip = H ? appMap(H, noisy) : backProject(cam, noisy);
  const tail = H ? appMap(H, tailPx) : backProject(cam, tailPx);
  const mm = H ? appMmPerPx(H, noisy) : mmPerPixel(cam, tip);
  const flaggedHidden = !tipVisible && rng() < MODEL.hiddenDetectRate;
  // App: errPx ≥ 1,5; bei verdeckter Spitze + max(6, 12 % der Dartlänge im Bild)
  const lenPx = Math.hypot(project(cam, along(dart, 150)).u - pTip.u, project(cam, along(dart, 150)).v - pTip.v);
  const errPx = MODEL.reportedErrPx + (flaggedHidden ? Math.max(6, lenPx * 0.12) : 0);
  return {
    camId, tip, tail, confidence: shown > 0.7 ? 0.8 : 0.5, errMm: errPx * (opts.errMode === 'max' ? mm.max : mm.mean),
    tipHidden: flaggedHidden, trueHidden: !tipVisible,
  };
}
const opts = { errMode: 'mean' };
export function setErrMode(m) { opts.errMode = m; }

// ------------------------------------------------------------------ Virtuelle Spiele

/** Würfe aus virtuellen Spielen (501, Bot-Stufen gemischt): pro Aufnahme bis zu 3 Darts gleichzeitig in der Scheibe. */
export function virtualThrows(nDarts, seed = 1) {
  const rng = mulberry32(seed);
  const turns = [];
  let count = 0;
  const levels = [2, 4, 6]; // Hobby, Vereinsspieler, Profi
  while (count < nDarts) {
    const lvl = levels[turns.length % levels.length];
    const g = new X01Game({ players: ['A'], startScore: 501 });
    while (!g.state.finished && count < nDarts) {
      const turn = [];
      while (g.canThrow() && turn.length < 3) {
        const t = botDart(g, lvl, rng);
        g.dart(t.segment, { point: t.point });
        turn.push(t.point);
      }
      // nur Darts in der Scheibe (Fehlwürfe ins Leere sieht keine Kamera als „steckend“)
      turns.push(turn.filter((p) => Math.hypot(p.x, p.y) <= 170));
      count += turn.length;
      if (!g.state.finished) g.next();
    }
  }
  return turns;
}

/**
 * Bewertet eine Aufstellung mit der echten Wertungslogik der App.
 * @returns {{auto:number, asked:number, wrong:number, missed:number, n:number}} Anteile in %
 */
export function evaluate(cams, turns, seed = 7) {
  const rng = mulberry32(seed);
  const calRng = mulberry32(seed * 977 + 13); // eigener Zufall: alle Aufstellungen bekommen vergleichbare Kalibrierfehler
  let auto = 0, asked = 0, wrong = 0, missed = 0, n = 0;
  let Hs = null;
  for (const turn of turns) {
    const inBoard = [];
    for (const p of turn) {
      if (MODEL.calibSigmaPx > 0 && (!Hs || n % MODEL.calibEvery === 0)) Hs = cams.map((c) => calibrate(c, calRng));
      const dart = makeDart(p, rng);
      inBoard.push(dart);
      const dets = cams.map((c, i) => observe(c, 'k' + i, dart, inBoard, rng, Hs?.[i])).filter(Boolean);
      n++;
      if (!dets.length) { missed++; continue; }
      const res = fuseDetections(dets);
      if (res.uncertain) { asked++; continue; }
      if (scoreAt(res.point.x, res.point.y).name === scoreAt(p.x, p.y).name) auto++;
      else wrong++;
    }
  }
  const pct = (v) => +((v / n) * 100).toFixed(2);
  return { auto: pct(auto), asked: pct(asked), wrong: pct(wrong), missed: pct(missed), n };
}

/** Bewertungszahl: Fehlwertungen wiegen 25-mal so schwer wie eine Rückfrage. */
export const merit = (r) => r.auto - 25 * r.wrong - 0.5 * r.missed;

/** Aufstellung als lesbare Beschreibung (Positionen relativ zur Scheibenmitte in cm). */
export function describe(cam) {
  const p = cam.pos;
  const side = Math.abs(p.x) < 30 ? 'mittig' : p.x > 0 ? `${(p.x / 10).toFixed(0)} cm rechts` : `${(-p.x / 10).toFixed(0)} cm links`;
  const height = Math.abs(p.y) < 30 ? 'auf Bullhöhe' : p.y < 0 ? `${(-p.y / 10).toFixed(0)} cm über dem Bull` : `${(p.y / 10).toFixed(0)} cm unter dem Bull`;
  const mm = mmPerPixel(cam, { x: 0, y: 0 });
  return { side, height, front: `${(p.z / 10).toFixed(0)} cm vor der Scheibe`, distanceCm: +(cam.distance / 10).toFixed(0), az: cam.azDeg, tilt: cam.tiltDeg, pxPerMm: +(1 / mm.mean).toFixed(2), anisotropy: +(mm.max / mm.min).toFixed(2) };
}

// ------------------------------------------------------------------ Suche

function ringLayout(n, offsetDeg, tilt) {
  return Array.from({ length: n }, (_, i) => makeCamera(offsetDeg + (360 / n) * i, tilt));
}

export function search({ darts = 6000, seed = 1, log = console.log } = {}) {
  const quick = virtualThrows(Math.round(darts / 3), seed + 100);
  const full = virtualThrows(darts, seed);
  const out = {};
  for (let n = 1; n <= 6; n++) {
    const cands = [];
    const tilts = [30, 40, 50, 60, 70];
    // gleichmäßig verteilt (Ring), verschiedene Drehungen und Neigungen
    for (const tilt of tilts) for (let off = 0; off < 360 / n; off += 15) cands.push({ kind: 'Ring', cams: ringLayout(n, off, tilt) });
    // zufällige Aufstellungen (Richtung und Neigung je Kamera frei)
    const rng = mulberry32(seed * 31 + n);
    for (let k = 0; k < 60; k++) {
      cands.push({ kind: 'frei', cams: Array.from({ length: n }, () => makeCamera(Math.round(rng() * 24) * 15, tilts[Math.floor(rng() * tilts.length)])) });
    }
    for (const c of cands) c.quick = evaluate(c.cams, quick, seed + 5);
    cands.sort((a, b) => merit(b.quick) - merit(a.quick));
    const top = cands.slice(0, 5);
    for (const c of top) c.full = evaluate(c.cams, full, seed + 9);
    top.sort((a, b) => merit(b.full) - merit(a.full));
    const best = top[0];
    out[n] = { best: { kind: best.kind, result: best.full, cams: best.cams.map(describe) }, candidates: cands.length };
    log(`${n} Kamera${n > 1 ? 's' : ''}: automatisch richtig ${best.full.auto} %, Rückfrage ${best.full.asked} %, FALSCH ${best.full.wrong} %, nicht gesehen ${best.full.missed} %  (${best.kind}, ${cands.length} Aufstellungen geprüft)`);
    for (const c of best.cams.map(describe)) log(`   Richtung ${c.az}°, Neigung ${c.tilt}° → ${c.side}, ${c.height}, ${c.front} (Abstand ${c.distanceCm} cm, ${c.pxPerMm} px/mm)`);
  }
  return out;
}

/**
 * Übersicht: gleichmäßig verteilte Kameras (1–6) bei verschiedenen Neigungen, gemittelt über mehrere
 * Drehungen um die Scheibe – robuster als ein einzelnes „Optimum“ (Unterschiede < 2 % sind Zufall).
 */
export function table({ darts = 6000, seed = 1, tilts = [25, 35, 45, 55, 65, 75], log = console.log } = {}) {
  const turns = virtualThrows(darts, seed);
  const rows = [];
  for (let n = 1; n <= 6; n++) {
    for (const tilt of tilts) {
      const offs = [0, 22.5, 45, 67.5].map((o) => (o * 4) / Math.max(n, 1));
      const acc = { auto: 0, asked: 0, wrong: 0, missed: 0 };
      for (const off of offs) {
        const r = evaluate(ringLayout(n, off, tilt), turns, seed + 3);
        for (const k of Object.keys(acc)) acc[k] += r[k] / offs.length;
      }
      const row = { n, tilt, ...Object.fromEntries(Object.entries(acc).map(([k, v]) => [k, +v.toFixed(2)])) };
      rows.push(row);
      log(`${n} Kam. Neigung ${tilt}°: richtig ${row.auto} %, Rückfrage ${row.asked} %, FALSCH ${row.wrong} %, nicht gesehen ${row.missed} %`);
    }
  }
  return rows;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
  const darts = Number(arg('--darts', 6000)), seed = Number(arg('--seed', 1));
  if (arg('--err', 'mean') === 'max') setErrMode('max');
  MODEL.calibSigmaPx = Number(arg('--calib', MODEL.calibSigmaPx));
  const res = process.argv.includes('--table') ? table({ darts, seed }) : search({ darts, seed });
  const file = arg('--json', null);
  if (file) { const fs = await import('node:fs'); fs.writeFileSync(file, JSON.stringify({ model: MODEL, camera: CAMERA, darts, seed, res }, null, 1)); }
}
