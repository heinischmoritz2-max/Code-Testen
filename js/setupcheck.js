// Aufstellungs-Check: Was verrät die Kalibrierung über die Position einer Kamera?
// Reine Rechnung (ohne DOM), in Node testbar.
//
//  • checkCalibration: Punkte gespiegelt/vertauscht gesetzt? Viereck verdreht? Scheibe winzig?
//  • assessView: Blickwinkel zur Scheibe, Auflösung (px/mm) und ob die ganze Scheibe im Bild ist.
//    Grundlage: Eine Lochkamera staucht die Scheibe in Blickrichtung um cos(Neigung) – das Verhältnis
//    größte/kleinste Millimeter pro Pixel in der Bildmitte der Scheibe ergibt die Neigung.
// Die Richtwerte stammen aus dem Kamera-Simulator (sim/kamera-simulator.mjs, docs/KAMERA-PLATZIERUNG.md).

import { computeHomography } from './homography.js';
import { makeMapping } from './lens.js';
import { CALIBRATION_TARGETS, RADII } from './board.js';

/** Richtwerte (siehe docs/KAMERA-PLATZIERUNG.md) */
export const VIEW_LIMITS = {
  // Simulator (1,5 px Kalibrierfehler): bestes Ergebnis bei 35–45°, deutlich schlechter ab ≈ 65°;
  // frontal (< 25°) sieht eine einzelne Kamera jeden 4. Dart nicht, weil er sich selbst verdeckt.
  tiltTooFrontal: 20,  // Grad: darunter verdecken Darts ihre Spitze oft selbst
  tiltGood: [28, 55],  // Grad: guter Bereich
  tiltTooFlat: 70,     // Grad: darüber ist die Scheibe zu stark gestaucht
  pxPerMmGood: 1.5,    // Auflösung in der ungünstigsten Richtung (volle Kamera-Auflösung)
  pxPerMmMin: 0.9,
};

const signedArea = (p) => {
  let s = 0;
  for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a.x * b.y - b.x * a.y; }
  return s / 2;
};

/**
 * Prüft die vier Kalibrierpunkte (normierte Bildkoordinaten, Reihenfolge 20, 6, 3, 11).
 * @returns {{ok:boolean, problems:string[]}}
 */
export function checkCalibration(points) {
  const problems = [];
  if (!Array.isArray(points) || points.length !== 4 || !points.every((p) => Number.isFinite(p?.x) && Number.isFinite(p?.y))) {
    return { ok: false, problems: ['Es werden genau 4 Punkte benötigt'] };
  }
  // Konvex und gleich orientiert wie die Scheibe (20 → 6 → 3 → 11 im Uhrzeigersinn)
  const crosses = points.map((a, i) => {
    const b = points[(i + 1) % 4], c = points[(i + 2) % 4];
    return (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
  });
  const area = signedArea(points);
  if (crosses.some((c) => c > 0) && crosses.some((c) => c < 0)) {
    problems.push('Die Punkte bilden kein sauberes Viereck – zwei Punkte sind wohl vertauscht');
  } else if (area < 0) {
    problems.push('Die Punkte sind spiegelverkehrt gesetzt (z. B. 6 und 11 vertauscht) – die Zahlen auf der Scheibe stimmen dann nicht');
  }
  if (Math.abs(area) < 0.02) problems.push('Die Scheibe ist im Bild sehr klein – Kamera näher heranstellen');
  try { computeHomography(points, CALIBRATION_TARGETS); } catch { problems.push('Die Punkte liegen ungünstig – bitte neu setzen'); }
  return { ok: problems.length === 0, problems };
}

/**
 * Blickwinkel und Auflösung aus der Kalibrierung.
 * @param {{x,y}[]} points Kalibrierpunkte (normiert)
 * @param {{w:number,h:number}} size Videogröße in Pixeln (volle Auflösung, max. 1920 breit wie die Feinstufe)
 * @param {object|null} [lens] Verzeichnung (Weitwinkel/Fischauge), siehe js/lens.js
 * @returns {{tiltDeg:number, pxPerMm:number, pxPerMmBest:number, inFrame:boolean, rating:'gut'|'ok'|'schlecht', notes:string[], text:string}|null}
 */
export function assessView(points, size = { w: 1920, h: 1080 }, lens = null) {
  let m;
  try { m = makeMapping(points, lens); } catch { return null; }
  const w = Math.min(size.w || 1920, 1920);
  const h = (size.h || 1080) * (w / (size.w || 1920));
  const c = m.toImage({ x: 0, y: 0 }); // Bull im Bild
  const b0 = m.toBoard(c);
  let maxMm = 0, minMm = Infinity;
  for (let a = 0; a < 180; a += 7.5) {
    const r = (a * Math.PI) / 180;
    const b = m.toBoard({ x: c.x + Math.cos(r) / w, y: c.y + Math.sin(r) / h });
    const d = Math.hypot(b.x - b0.x, b.y - b0.y);
    maxMm = Math.max(maxMm, d); minMm = Math.min(minMm, d);
  }
  if (!Number.isFinite(maxMm) || !(maxMm > 0)) return null;
  const tiltDeg = (Math.acos(Math.min(1, minMm / maxMm)) * 180) / Math.PI;
  // ganze Scheibe (Doppelring) im Bild?
  let inFrame = true;
  for (let k = 0; k < 36; k++) {
    const a = (k * Math.PI) / 18;
    const p = m.toImage({ x: Math.cos(a) * RADII.doubleOut, y: Math.sin(a) * RADII.doubleOut });
    if (!(p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1)) { inFrame = false; break; }
  }
  const L = VIEW_LIMITS;
  const notes = [];
  let rating = 'gut';
  const worse = (r) => { if (r === 'schlecht' || (r === 'ok' && rating === 'gut')) rating = r; };
  if (!inFrame) { notes.push('Scheibe nicht ganz im Bild'); worse('schlecht'); }
  if (tiltDeg < L.tiltTooFrontal) { notes.push('fast frontal – Darts verdecken ihre Spitze oft selbst, seitlicher aufstellen'); worse('schlecht'); }
  else if (tiltDeg > L.tiltTooFlat) { notes.push('sehr flach – Scheibe stark gestaucht, weiter nach vorne stellen'); worse('schlecht'); }
  else if (tiltDeg < L.tiltGood[0] || tiltDeg > L.tiltGood[1]) { notes.push(`Blickwinkel ${tiltDeg < L.tiltGood[0] ? 'eher frontal' : 'eher flach'} – ${L.tiltGood[0]}–${L.tiltGood[1]}° ist besser`); worse('ok'); }
  const pxPerMm = 1 / maxMm;
  if (pxPerMm < L.pxPerMmMin) { notes.push('zu weit weg – Kamera näher an die Scheibe'); worse('schlecht'); }
  else if (pxPerMm < L.pxPerMmGood) { notes.push('etwas weit weg – näher heran erhöht die Genauigkeit'); worse('ok'); }
  const text = `Blickwinkel ≈ ${Math.round(tiltDeg)}° · ${pxPerMm.toFixed(1)} px/mm · ${inFrame ? 'ganze Scheibe ✓' : 'Scheibe abgeschnitten'}`;
  return { tiltDeg: +tiltDeg.toFixed(1), pxPerMm: +pxPerMm.toFixed(2), pxPerMmBest: +(1 / minMm).toFixed(2), inFrame, rating, notes, text };
}
