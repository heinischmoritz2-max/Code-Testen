// Automatischer Feinabgleich der Kalibrierung an den Ringen und Drähten der Scheibe.
//
// Die vier von Hand gesetzten Punkte (Doppel 20/6/3/11) liegen meist 1–3 Bildpunkte daneben. Der
// Feinabgleich sucht entlang der Ringe (Doppel, Triple) und der 20 Segmentgrenzen nach der Kante im
// Standbild – Hunderte Messpunkte statt vier – und passt die Homographie per kleinster Quadrate an.
// Ausreißer (Darts, Spiegelungen, verdeckte Stellen) fallen heraus. Übernommen wird das Ergebnis nur,
// wenn genug Kanten sauber passen; sonst bleiben die Punkte von Hand.

import { RADII, CALIBRATION_TARGETS } from './board.js';
import { computeHomography, applyHomography, invertHomography } from './homography.js';

/** Gleichungssystem lösen (Gauß mit Pivotsuche); null bei Singularität. */
function solve(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-14) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

/** Verschiebung/Skalierung auf Mittelwert 0 und mittleren Abstand √2 (Hartley) – macht die Ausgleichsrechnung stabil. */
function normalizer(pts) {
  const mx = pts.reduce((s, p) => s + p.x, 0) / pts.length, my = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  const d = pts.reduce((s, p) => s + Math.hypot(p.x - mx, p.y - my), 0) / pts.length || 1;
  const k = Math.SQRT2 / d;
  return { T: [k, 0, -k * mx, 0, k, -k * my, 0, 0, 1], apply: (p) => ({ x: (p.x - mx) * k, y: (p.y - my) * k }) };
}
const mul3 = (A, B) => {
  const C = new Array(9).fill(0);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) for (let k = 0; k < 3; k++) C[r * 3 + c] += A[r * 3 + k] * B[k * 3 + c];
  return C;
};
const inv3 = (M) => invertHomography(M);

/**
 * Homographie aus beliebig vielen Punktpaaren (≥ 4) nach kleinsten Quadraten: dst ≈ H·src.
 * @returns {number[]|null} 9 Werte, H[8] = 1
 */
export function fitHomography(src, dst) {
  if (src.length < 4 || src.length !== dst.length) return null;
  const ns = normalizer(src), nd = normalizer(dst);
  const S = src.map(ns.apply), D = dst.map(nd.apply);
  const AtA = Array.from({ length: 8 }, () => new Array(8).fill(0));
  const Atb = new Array(8).fill(0);
  const addRow = (row, b) => { for (let i = 0; i < 8; i++) { Atb[i] += row[i] * b; for (let j = 0; j < 8; j++) AtA[i][j] += row[i] * row[j]; } };
  for (let i = 0; i < S.length; i++) {
    const { x, y } = S[i], { x: u, y: v } = D[i];
    addRow([x, y, 1, 0, 0, 0, -u * x, -u * y], u);
    addRow([0, 0, 0, x, y, 1, -v * x, -v * y], v);
  }
  const h = solve(AtA, Atb);
  if (!h) return null;
  const Hn = [...h, 1];
  // zurück in die ursprünglichen Koordinaten: H = Td⁻¹ · Hn · Ts
  const H = mul3(mul3(inv3(nd.T), Hn), ns.T);
  return H.map((v) => v / H[8]);
}

/**
 * Messstellen auf der Scheibe (mm): Punkte auf den Ringkanten (Normale radial) und auf den
 * Segmentgrenzen (Normale quer dazu). Nahe an Ecken (Ring trifft Grenze) wird nicht gemessen.
 */
export function boardFeatures() {
  const out = [];
  const rad = (deg) => (deg * Math.PI) / 180;
  const at = (a, r) => ({ x: Math.sin(a) * r, y: -Math.cos(a) * r });
  for (const r of [RADII.doubleOut, RADII.doubleIn, RADII.tripleOut, RADII.tripleIn]) {
    for (let deg = 0; deg < 360; deg += 3) {
      const off = ((deg - 9) % 18 + 18) % 18; // Abstand zur nächsten Segmentgrenze (9° + k·18°)
      if (off < 2 || off > 16) continue;
      const a = rad(deg);
      out.push({ p: at(a, r), n: { x: Math.sin(a), y: -Math.cos(a) }, kind: 'ring' });
    }
  }
  for (let k = 0; k < 20; k++) {
    const a = rad(9 + k * 18);
    const n = { x: Math.cos(a), y: Math.sin(a) }; // senkrecht zur Grenze
    for (const [r0, r1] of [[24, RADII.tripleIn - 4], [RADII.tripleOut + 4, RADII.doubleIn - 4]]) {
      for (let r = r0; r <= r1; r += 6) out.push({ p: at(a, r), n, kind: 'line' });
    }
  }
  return out;
}

function sampler(gray, w, h) {
  // Bildpunkt i deckt [i, i+1) ab, seine Mitte liegt bei i + 0,5 (wie normierte Koordinaten × Breite)
  return (x, y) => {
    x -= 0.5; y -= 0.5;
    if (x < 0 || y < 0 || x > w - 2 || y > h - 2) return NaN;
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0, i = y0 * w + x0;
    return gray[i] * (1 - fx) * (1 - fy) + gray[i + 1] * fx * (1 - fy) + gray[i + w] * (1 - fx) * fy + gray[i + w + 1] * fx * fy;
  };
}

/**
 * Sucht die Kante einer Messstelle entlang ihrer Normalen im Bild.
 * @returns {{x,y}|null} Bildpunkt (px) oder null, wenn keine klare Kante da ist
 */
function findEdge(at, q, d, pxPerMm, searchMm) {
  const R = Math.max(3, searchMm * pxPerMm), step = 0.5;
  const sigma = Math.max(0.6, 0.4 * pxPerMm); // Glättung ≈ 0,4 mm (Drahtbreite) gegen Rauschen und Draht-Glanz
  const prof = [];
  for (let s = -R - 3 * sigma; s <= R + 3 * sigma + 1e-9; s += step) prof.push(at(q.x + d.x * s, q.y + d.y * s));
  if (prof.some((v) => Number.isNaN(v))) return null;
  // Gauß-geglättete Ableitung
  const kr = Math.ceil((3 * sigma) / step), ker = [];
  for (let i = -kr; i <= kr; i++) { const t = i * step; ker.push(-t * Math.exp(-(t * t) / (2 * sigma * sigma))); }
  const kn = ker.reduce((s, v, i) => s + Math.abs(v) * Math.abs(i - kr), 0) * step || 1;
  const der = [];
  for (let i = kr; i < prof.length - kr; i++) {
    let v = 0;
    for (let j = -kr; j <= kr; j++) v += prof[i + j] * ker[j + kr];
    der.push(v / kn);
  }
  let best = -1, bv = 0;
  for (let i = 1; i < der.length - 1; i++) if (Math.abs(der[i]) > bv) { bv = Math.abs(der[i]); best = i; }
  if (best < 1 || best >= der.length - 1) return null;
  // klare Kante: deutlich stärker als der Rest des Profils (die Flanke um die Kante selbst zählt nicht mit)
  const rest = der.filter((_, i) => Math.abs(i - best) * step > 3 * sigma).map(Math.abs).sort((x, y) => x - y);
  const med = rest.length >= 4 ? rest[rest.length >> 1] : 0;
  if (bv < 4 || bv < 2.5 * med) return null;
  // Unterpixel: Parabel durch das Maximum
  const a = Math.abs(der[best - 1]), b = bv, c = Math.abs(der[best + 1]);
  const den = a - 2 * b + c, sub = den ? (0.5 * (a - c)) / den : 0;
  const s = (best + sub) * step - R;
  return { x: q.x + d.x * s, y: q.y + d.y * s };
}

/** Box-Weichzeichner (Radius r) – für die Grobsuche. */
function boxBlur(gray, w, h, r) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h), n = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    let acc = 0;
    for (let x = -r; x <= r; x++) acc += gray[y * w + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = acc / n;
      acc += gray[y * w + Math.min(w - 1, x + r + 1)] - gray[y * w + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc / n;
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}

/**
 * Grobsuche: verschiebt die 4 Punkte so, dass möglichst viel Kante genau unter den Ringen und
 * Segmentgrenzen liegt (Bergsteigen über die 8 Koordinaten, erst grob, dann fein). Vermeidet,
 * dass die Kantensuche bei einigen Pixeln Startfehler am Nachbarring hängen bleibt.
 */
function climb(gray, w, h, points, feats) {
  const ppm = Math.hypot((points[0].x - points[2].x) * w, (points[0].y - points[2].y) * h) / (2 * 166);
  const r = Math.max(1, Math.round(ppm * 0.8));
  const at = sampler(boxBlur(gray, w, h, r), w, h);
  const score = (pts) => {
    let Hinv;
    try { Hinv = invertHomography(computeHomography(pts, CALIBRATION_TARGETS)); } catch { return -Infinity; }
    let s = 0;
    for (const f of feats) {
      const q = applyHomography(Hinv, f.p), q2 = applyHomography(Hinv, { x: f.p.x + f.n.x, y: f.p.y + f.n.y });
      const x = q.x * w, y = q.y * h, dx = (q2.x - q.x) * w, dy = (q2.y - q.y) * h, l = Math.hypot(dx, dy) || 1;
      const k = r / l; // ± r Bildpunkte quer zur Kante
      const v = at(x + dx * k, y + dy * k) - at(x - dx * k, y - dy * k);
      if (!Number.isNaN(v)) s += Math.abs(v);
    }
    return s;
  };
  let pts = points.map((p) => ({ ...p })), best = score(pts);
  for (const stepPx of [4, 2, 1, 0.5]) {
    for (let round = 0; round < 25; round++) {
      let improved = false;
      for (let i = 0; i < 4; i++) for (const k of ['x', 'y']) for (const sgn of [1, -1]) {
        const cand = pts.map((p) => ({ ...p }));
        cand[i][k] += (sgn * stepPx) / (k === 'x' ? w : h);
        const sc = score(cand);
        if (sc > best) { best = sc; pts = cand; improved = true; }
      }
      if (!improved) break;
    }
  }
  return pts;
}

/** Bild auf halbe Größe (2×2-Mittel). */
function halve(gray, w, h) {
  const W = w >> 1, H = h >> 1, g = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = 2 * y * w + 2 * x;
    g[y * W + x] = (gray[i] + gray[i + 1] + gray[i + w] + gray[i + w + 1]) >> 2;
  }
  return { g, w: W, h: H };
}

/** Median */
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : NaN; };

/**
 * Feinabgleich einer Kalibrierung.
 * @param {Uint8Array|number[]} gray Graustufenbild (w × h)
 * @param {{x,y}[]} points 4 normierte Bildpunkte (Doppel 20, 6, 3, 11)
 * @returns {{ok:boolean, points:{x,y}[], used:number, total:number, residualPx:number, shiftPx:number, reason?:string}}
 */
export function refineCalibration(gray, w, h, points, { minFeatures = 60 } = {}) {
  const at = sampler(gray, w, h);
  const feats = boardFeatures();
  // Grobsuche bei großen Bildern (4K) auf halber Auflösung – spart Speicher und Zeit, die Feinsuche läuft voll
  const half = w > 2000 ? halve(gray, w, h) : null;
  const start = half ? climb(half.g, half.w, half.h, points, feats) : climb(gray, w, h, points, feats);
  let Hinv;
  try { Hinv = invertHomography(computeHomography(start, CALIBRATION_TARGETS)); } catch { return { ok: false, points, used: 0, total: feats.length, residualPx: NaN, shiftPx: 0, reason: 'Punkte ungültig' }; }
  const toPx = (H, p) => { const q = applyHomography(H, p); return { x: q.x * w, y: q.y * h }; };
  let pairs = [];
  for (const searchMm of [2, 1.2, 0.8]) {
    pairs = [];
    for (const f of feats) {
      const q = toPx(Hinv, f.p), q2 = toPx(Hinv, { x: f.p.x + f.n.x, y: f.p.y + f.n.y });
      const len = Math.hypot(q2.x - q.x, q2.y - q.y);
      if (!Number.isFinite(len) || len < 0.3) continue;
      const d = { x: (q2.x - q.x) / len, y: (q2.y - q.y) / len };
      const m = findEdge(at, q, d, len, searchMm);
      if (m) pairs.push({ mm: f.p, px: m, n: d, pxPerMm: len });
    }
    if (pairs.length < minFeatures) break;
    // robust anpassen: zweimal Ausreißer (> 3 × MAD, mind. 1,5 px) entfernen
    for (let pass = 0; pass < 3; pass++) {
      const H = fitHomography(pairs.map((p) => p.mm), pairs.map((p) => ({ x: p.px.x / w, y: p.px.y / h })));
      if (!H) return { ok: false, points, used: 0, total: feats.length, residualPx: NaN, shiftPx: 0, reason: 'Ausgleichsrechnung fehlgeschlagen' };
      Hinv = H;
      // Abstand quer zur Kante zählt (entlang der Kante ist die Lage frei)
      const res = pairs.map((p) => { const q = toPx(Hinv, p.mm); return Math.abs((p.px.x - q.x) * p.n.x + (p.px.y - q.y) * p.n.y); });
      const mad = median(res);
      const lim = Math.max(1.5, 3 * 1.4826 * mad);
      const keep = pairs.filter((_, i) => res[i] <= lim);
      if (keep.length === pairs.length || keep.length < minFeatures) { pairs.res = res; break; }
      pairs = keep;
    }
  }
  if (pairs.length < minFeatures) return { ok: false, points, used: pairs.length, total: feats.length, residualPx: NaN, shiftPx: 0, reason: `zu wenige klare Kanten (${pairs.length})` };
  const res = pairs.map((p) => { const q = toPx(Hinv, p.mm); return Math.abs((p.px.x - q.x) * p.n.x + (p.px.y - q.y) * p.n.y); });
  const residualPx = median(res);
  const newPts = CALIBRATION_TARGETS.map((t) => applyHomography(Hinv, t));
  const shiftPx = Math.max(...newPts.map((p, i) => Math.hypot((p.x - points[i].x) * w, (p.y - points[i].y) * h)));
  // Weiter als ein halber Doppelring (4 mm) darf kein Punkt wandern – sonst ist der Abgleich womöglich
  // auf den Nachbarring gerutscht. Dann lieber von Hand genauer setzen.
  const ppm = Math.hypot((points[0].x - points[2].x) * w, (points[0].y - points[2].y) * h) / (2 * 166);
  if (residualPx > 1.5) return { ok: false, points, used: pairs.length, total: feats.length, residualPx, shiftPx, reason: 'Kanten passen nicht sauber zusammen' };
  if (shiftPx / ppm > 4) return { ok: false, points, used: pairs.length, total: feats.length, residualPx, shiftPx, reason: 'Punkte würden zu weit wandern – bitte von Hand genauer auf die Doppelfelder setzen' };
  return { ok: true, points: newPts.map((p) => ({ x: +p.x.toFixed(5), y: +p.y.toFixed(5) })), used: pairs.length, total: feats.length, residualPx: +residualPx.toFixed(2), shiftPx: +shiftPx.toFixed(1) };
}
