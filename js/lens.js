// Objektiv-Verzeichnung (Weitwinkel/Fischauge, z. B. günstige Actioncams).
//
// Die Kalibrierung bildet die Scheibe per Homographie ins Bild ab – das stimmt nur für ein „gerades“
// Objektiv. Ein Fischauge biegt Linien nach außen (tonnenförmig). Vor der Homographie wird das Bild
// deshalb entzerrt (Divisionsmodell mit zwei Werten k1, k2):
//
//     u = c + (d − c) / (1 + k1·r² + k2·r⁴),   r = |d − c| / halbe Bilddiagonale
//
// d = Punkt im Kamerabild, u = entzerrter Punkt, c = Bildmitte. Bei einem 150°-Fischauge liegen die Werte
// etwa bei k1 ≈ −0,55, k2 ≈ −0,1. Gemessen werden sie im Feinabgleich an den Ringen und Drähten der
// Scheibe (js/calibrefine.js) – keine Angaben zur Kamera nötig.
//
// Koordinaten sind normiert (0…1 über Breite und Höhe). „aspect“ (Breite/Höhe des Bildes, auf dem
// kalibriert wurde) macht die Rechnung rund statt oval.

import { CALIBRATION_TARGETS } from './board.js';
import { computeHomography, applyHomography, invertHomography } from './homography.js';

export const LENS_LIMITS = { k1: [-0.9, 0.4], k2: [-0.5, 0.5] };

/** Hat die Kalibrierung eine (nennenswerte) Verzeichnung? */
export function hasLens(lens) {
  return !!lens && Number.isFinite(lens.k1) && Number.isFinite(lens.k2) && Number.isFinite(lens.aspect) && (Math.abs(lens.k1) > 1e-4 || Math.abs(lens.k2) > 1e-4);
}

const den = (lens, r2) => 1 + lens.k1 * r2 + lens.k2 * r2 * r2;

/**
 * Darf das Modell so verwendet werden? Bis in die Bildecken (r = 1) muss der Nenner positiv bleiben und
 * die Abbildung umkehrbar sein (weiter außen im Bild = weiter außen entzerrt).
 */
export function validLens(lens) {
  if (!lens) return true;
  if (!hasLens(lens)) return Number.isFinite(lens.k1 ?? 0) && Number.isFinite(lens.k2 ?? 0);
  const { k1, k2 } = lens;
  if (k1 < LENS_LIMITS.k1[0] || k1 > LENS_LIMITS.k1[1] || k2 < LENS_LIMITS.k2[0] || k2 > LENS_LIMITS.k2[1]) return false;
  for (let r = 0; r <= 1.0001; r += 0.02) {
    const r2 = r * r;
    if (den(lens, r2) < 0.1) return false;
    if (1 - k1 * r2 - 3 * k2 * r2 * r2 <= 0.02) return false; // Ableitung von r/Nenner > 0
  }
  return true;
}

function center(lens) {
  const a = lens.aspect;
  return { a, s: 0.5 * Math.hypot(a, 1) };
}

/** Kamerabild → entzerrtes Bild (normiert). */
export function undistort(p, lens) {
  if (!hasLens(lens)) return p;
  const { a, s } = center(lens);
  const X = (p.x - 0.5) * a, Y = p.y - 0.5;
  const r2 = (X * X + Y * Y) / (s * s);
  const f = 1 / den(lens, r2);
  return { x: (X * f) / a + 0.5, y: Y * f + 0.5 };
}

/** Entzerrtes Bild → Kamerabild (normiert); Umkehrung per Newton-Verfahren. */
export function distort(p, lens) {
  if (!hasLens(lens)) return p;
  const { a, s } = center(lens);
  const X = (p.x - 0.5) * a, Y = p.y - 0.5;
  const ru = Math.hypot(X, Y) / s;
  if (ru < 1e-12) return { x: p.x, y: p.y };
  const g = (r) => r / den(lens, r * r);
  const dg = (r) => { const r2 = r * r, D = den(lens, r2); return (1 - lens.k1 * r2 - 3 * lens.k2 * r2 * r2) / (D * D); };
  let rd;
  const g1 = g(1);
  if (ru >= g1) {
    rd = 1 + (ru - g1) / dg(1); // außerhalb der Bildecken: gerade weiterführen
  } else {
    rd = Math.min(ru, 1);
    for (let i = 0; i < 12; i++) {
      const step = (g(rd) - ru) / dg(rd);
      rd = Math.min(1, Math.max(0, rd - step));
      if (Math.abs(step) < 1e-10) break;
    }
  }
  const k = rd / ru;
  return { x: (X * k) / a + 0.5, y: Y * k + 0.5 };
}

/**
 * Abbildung Kamerabild ↔ Scheibe (mm) aus den vier Kalibrierpunkten (im Kamerabild) und der Verzeichnung.
 * @param {{x,y}[]} points Doppel 20, 6, 3, 11 im Kamerabild (normiert)
 * @param {object|null} lens {k1, k2, aspect} oder null
 * @returns {{H:number[], Hinv:number[], lens:object|null, toBoard:(p)=>{x,y}, toImage:(q)=>{x,y}}}
 * @throws bei ungültigen Punkten
 */
export function makeMapping(points, lens = null) {
  const L = hasLens(lens) ? lens : null;
  const H = computeHomography(points.map((p) => undistort(p, L)), CALIBRATION_TARGETS);
  const Hinv = invertHomography(H);
  return {
    H, Hinv, lens: L,
    toBoard: (p) => applyHomography(H, undistort(p, L)),
    toImage: (q) => distort(applyHomography(Hinv, q), L),
  };
}

/** Kurzer Text für die Anzeige, z. B. „Fischauge-Korrektur (stark)“. */
export function lensText(lens) {
  if (!hasLens(lens)) return '';
  // Vergrößerung in halber Höhe vom Bildmittelpunkt – Maß dafür, wie stark das Bild gebogen ist
  const { s } = center(lens);
  const r = 0.5 / s;
  const m = 1 / den(lens, r * r);
  const level = m > 1.25 ? 'stark' : m > 1.08 ? 'mittel' : m < 0.97 ? 'kissenförmig' : 'leicht';
  return `Fischauge-Korrektur (${level})`;
}

/** Für die Speicherung: gerundet, ohne nichtssagende Werte. */
export function packLens(lens) {
  if (!hasLens(lens)) return null;
  return { k1: +lens.k1.toFixed(5), k2: +lens.k2.toFixed(5), aspect: +lens.aspect.toFixed(5) };
}
