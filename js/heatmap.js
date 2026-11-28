// Treffer-Heatmap: Wo landen die Darts? Reine Berechnung (ohne DOM), testbar in Node.
// Koordinaten in mm auf der Scheibe (Mittelpunkt 0/0, x nach rechts, y nach unten, 20 oben).

import { scoreAt, centerOf } from './board.js';

export const HEAT_RANGE = 205; // mm vom Mittelpunkt

/**
 * Dichtekarte: Gitter mit Gauß-Glättung, Werte auf 0–1 normiert.
 * @param {{x:number,y:number}[]} points
 */
export function densityGrid(points, { cell = 5, sigma = 7 } = {}) {
  const n = Math.ceil((2 * HEAT_RANGE) / cell);
  const values = new Float32Array(n * n);
  const reach = Math.ceil((3 * sigma) / cell);
  const two = 2 * sigma * sigma;
  for (const p of points) {
    const cx = Math.floor((p.x + HEAT_RANGE) / cell);
    const cy = Math.floor((p.y + HEAT_RANGE) / cell);
    for (let dy = -reach; dy <= reach; dy++) {
      const gy = cy + dy;
      if (gy < 0 || gy >= n) continue;
      for (let dx = -reach; dx <= reach; dx++) {
        const gx = cx + dx;
        if (gx < 0 || gx >= n) continue;
        const mx = -HEAT_RANGE + (gx + 0.5) * cell - p.x;
        const my = -HEAT_RANGE + (gy + 0.5) * cell - p.y;
        values[gy * n + gx] += Math.exp(-(mx * mx + my * my) / two);
      }
    }
  }
  let max = 0;
  for (const v of values) if (v > max) max = v;
  if (max > 0) for (let i = 0; i < values.length; i++) values[i] /= max;
  return { n, cell, values, origin: -HEAT_RANGE };
}

/** Verschiebung in Worten, z. B. „4.2 mm nach links und 6.0 mm nach unten“. */
export function describeOffset(dx, dy, tolerance = 1.5) {
  const parts = [];
  if (Math.abs(dx) >= tolerance) parts.push(`${Math.abs(dx).toFixed(1)} mm nach ${dx > 0 ? 'rechts' : 'links'}`);
  if (Math.abs(dy) >= tolerance) parts.push(`${Math.abs(dy).toFixed(1)} mm nach ${dy > 0 ? 'unten' : 'oben'}`);
  return parts.length ? parts.join(' und ') : 'mittig';
}

/**
 * Gruppierung um ein Ziel: mittlere Abweichung und Streuradius der Darts im Umkreis.
 * @param {{x,y}[]} points
 * @param {{x,y}} center Zielpunkt (mm)
 * @param {number} radius nur Darts innerhalb dieses Umkreises (mm)
 */
export function grouping(points, center, radius) {
  const near = points.filter((p) => Math.hypot(p.x - center.x, p.y - center.y) <= radius);
  if (!near.length) return { count: 0 };
  const dx = near.reduce((a, p) => a + p.x - center.x, 0) / near.length;
  const dy = near.reduce((a, p) => a + p.y - center.y, 0) / near.length;
  const spread = Math.sqrt(near.reduce((a, p) => a + (p.x - center.x - dx) ** 2 + (p.y - center.y - dy) ** 2, 0) / near.length);
  return { count: near.length, dx, dy, spread, text: describeOffset(dx, dy) };
}

/** Komplette Auswertung für die Anzeige. */
export function analyzeThrows(points) {
  const counts = new Map();
  for (const p of points) {
    const name = scoreAt(p.x, p.y).name;
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([name, count]) => ({ name, count, pct: (count / points.length) * 100 }));
  const t20 = grouping(points, centerOf(20, 3), 45);
  if (t20.count) {
    const inT20 = points.filter((p) => Math.hypot(p.x - 0, p.y + 103) <= 45 && scoreAt(p.x, p.y).name === 'T20').length;
    t20.tripleRate = (inT20 / t20.count) * 100;
  }
  const bull = grouping(points, { x: 0, y: 0 }, 40);
  return { count: points.length, top, t20, bull };
}
