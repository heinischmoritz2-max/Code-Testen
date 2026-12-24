// Geometrie einer Standard-Steeldartscheibe (Maße in mm vom Mittelpunkt).
// Koordinatensystem: x nach rechts, y nach unten (wie Bildkoordinaten), 20 liegt oben.

export const SEGMENTS = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];

export const RADII = {
  bull: 6.35,        // Bullseye (50)
  outerBull: 15.9,   // Single Bull (25)
  tripleIn: 99,
  tripleOut: 107,
  doubleIn: 162,
  doubleOut: 170,
};

// Kalibrierpunkte: Mitte des Doppelrings in den Feldern 20 (oben), 6 (rechts), 3 (unten), 11 (links)
export const CALIBRATION_RADIUS = (RADII.doubleIn + RADII.doubleOut) / 2; // 166 mm
export const CALIBRATION_TARGETS = [
  { label: '20', hint: 'Doppel 20 (oben)', x: 0, y: -CALIBRATION_RADIUS },
  { label: '6', hint: 'Doppel 6 (rechts)', x: CALIBRATION_RADIUS, y: 0 },
  { label: '3', hint: 'Doppel 3 (unten)', x: 0, y: CALIBRATION_RADIUS },
  { label: '11', hint: 'Doppel 11 (links)', x: -CALIBRATION_RADIUS, y: 0 },
];

/** Winkel in Grad, 0 = oben, im Uhrzeigersinn. */
export function angleOf(x, y) {
  let a = (Math.atan2(x, -y) * 180) / Math.PI;
  if (a < 0) a += 360;
  return a;
}

/** Feldnummer (1–20) an Winkel. */
export function numberAt(x, y) {
  const idx = Math.floor(((angleOf(x, y) + 9) % 360) / 18);
  return SEGMENTS[idx];
}

/**
 * Ermittelt das getroffene Feld aus Brettkoordinaten (mm).
 * @returns {{number:number, multiplier:number, score:number, name:string, ring:string}}
 */
export function scoreAt(x, y) {
  const r = Math.hypot(x, y);
  if (r <= RADII.bull) return seg(25, 2, 'bull');
  if (r <= RADII.outerBull) return seg(25, 1, 'outerBull');
  if (r > RADII.doubleOut) return seg(0, 0, 'miss');
  const n = numberAt(x, y);
  if (r >= RADII.doubleIn) return seg(n, 2, 'double');
  if (r >= RADII.tripleIn && r <= RADII.tripleOut) return seg(n, 3, 'triple');
  return seg(n, 1, r < RADII.tripleIn ? 'singleInner' : 'singleOuter');
}

export function seg(number, multiplier, ring) {
  if (!ring) {
    if (multiplier === 0 || number === 0) ring = 'miss';
    else if (number === 25) ring = multiplier === 2 ? 'bull' : 'outerBull';
    else ring = multiplier === 3 ? 'triple' : multiplier === 2 ? 'double' : 'singleOuter';
  }
  const score = number * multiplier;
  return { number, multiplier, score, name: segmentName(number, multiplier), ring };
}

export function segmentName(number, multiplier) {
  if (multiplier === 0 || number === 0) return 'Miss';
  if (number === 25) return multiplier === 2 ? 'Bull' : '25';
  return (multiplier === 3 ? 'T' : multiplier === 2 ? 'D' : 'S') + number;
}

/** Wandelt "T20", "D16", "S5", "25", "Bull", "Miss" in ein Segment um. */
export function parseSegment(text) {
  if (typeof text !== 'string' && typeof text !== 'number') return null;
  const t = String(text).trim().toUpperCase();
  if (t === 'MISS' || t === '0' || t === 'M') return seg(0, 0);
  if (t === 'BULL' || t === 'DB' || t === '50' || t === 'D25') return seg(25, 2);
  if (t === '25' || t === 'SB' || t === 'S25') return seg(25, 1);
  const m = /^([SDT]?)(\d{1,2})$/.exec(t);
  if (!m) return null;
  const n = Number(m[2]);
  if (n < 1 || n > 20) return null;
  const mult = m[1] === 'T' ? 3 : m[1] === 'D' ? 2 : 1;
  return seg(n, mult);
}

/** Repräsentativer Punkt (mm) in der Mitte eines Feldes – z. B. für manuelle Eingaben. */
export function centerOf(number, multiplier) {
  if (number === 0 || multiplier === 0) return { x: 0, y: -195 };
  if (number === 25) return { x: 0, y: multiplier === 2 ? 0 : -11 };
  const idx = SEGMENTS.indexOf(number);
  const ang = (idx * 18 * Math.PI) / 180;
  const r = multiplier === 3 ? 103 : multiplier === 2 ? 166 : 135;
  return { x: Math.sin(ang) * r, y: -Math.cos(ang) * r };
}

const RING_RADII = [RADII.bull, RADII.outerBull, RADII.tripleIn, RADII.tripleOut, RADII.doubleIn, RADII.doubleOut];

/**
 * Abstand (mm) eines Punktes zum nächsten Draht (Ring oder Segmentgrenze).
 * Liegt die Spitze näher am Draht als die Messunsicherheit, ist das Feld nicht sicher bestimmbar.
 */
export function wireDistance(x, y) {
  const r = Math.hypot(x, y);
  let d = Infinity;
  for (const R of RING_RADII) d = Math.min(d, Math.abs(r - R));
  if (r > RADII.outerBull && r < RADII.doubleOut + 10) {
    const a = angleOf(x, y);
    const toEdge = Math.abs((((a + 9) % 18) + 18) % 18 - 9); // Grad bis zur Mitte … Rand
    const deg = 9 - toEdge;                                 // Grad bis zur nächsten Grenzlinie
    d = Math.min(d, r * Math.sin((deg * Math.PI) / 180));
  }
  return d;
}
