// Dart-Erkennung per Differenzbild. Reine Logik ohne DOM, damit sie auch in Node testbar ist.
//
// Prinzip:
//  1. Ein Referenzbild der Scheibe wird gespeichert.
//  2. Jedes neue Bild wird mit dem vorherigen verglichen (Bewegung).
//  3. Sobald das Bild wieder ruhig ist, wird es mit der Referenz verglichen.
//     Eine kleine, längliche Änderung = neuer Dart. Die Spitze ist das schmale Ende des Blobs.
//  4. Stimmt das Bild wieder mit der leeren Scheibe überein, wurden die Darts gezogen.

export const DEFAULT_OPTIONS = {
  pixelThreshold: 26,     // Grauwert-Differenz, ab der ein Pixel als verändert gilt
  minDartFraction: 0.00035, // Mindestgröße eines Darts relativ zur Maskenfläche
  maxDartFraction: 0.06,  // größer = Hand / Lichtwechsel
  stableFrames: 3,        // so viele ruhige Bilder hintereinander, bevor ausgewertet wird
  minComponent: 6,        // kleinere Pixel-Inseln werden als Rauschen verworfen
};

/** RGBA → Graustufen (Uint8Array). */
export function toGray(rgba, w, h, out = new Uint8Array(w * h)) {
  for (let i = 0, j = 0; i < w * h; i++, j += 4) {
    out[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
  }
  return out;
}

/** 3x3-Boxfilter gegen Sensorrauschen. */
export function boxBlur(src, w, h, out = new Uint8Array(w * h)) {
  for (let y = 0; y < h; y++) {
    const y0 = y > 0 ? y - 1 : y;
    const y1 = y < h - 1 ? y + 1 : y;
    for (let x = 0; x < w; x++) {
      const x0 = x > 0 ? x - 1 : x;
      const x1 = x < w - 1 ? x + 1 : x;
      let s = 0;
      let n = 0;
      for (let yy = y0; yy <= y1; yy++) {
        const row = yy * w;
        for (let xx = x0; xx <= x1; xx++) { s += src[row + xx]; n++; }
      }
      out[y * w + x] = (s / n) | 0;
    }
  }
  return out;
}

/**
 * Robuste Helligkeitsverschiebung zwischen zwei Bildern: Median von (a - b) über die Maske.
 * Gleicht automatische Belichtungsänderungen der iOS-Kamera aus (Dart/Hand betreffen nur
 * wenige Pixel, der Median wird von der unveränderten Scheibe bestimmt).
 */
export function medianOffset(a, b, mask, step = 3) {
  const hist = new Uint32Array(511);
  let n = 0;
  for (let i = 0; i < a.length; i += step) {
    if (mask && !mask[i]) continue;
    hist[a[i] - b[i] + 255]++;
    n++;
  }
  if (!n) return 0;
  let acc = 0;
  for (let k = 0; k < 511; k++) {
    acc += hist[k];
    if (acc * 2 >= n) return k - 255;
  }
  return 0;
}

/**
 * Sucht die Verschiebung (dx, dy) des aktuellen Bildes gegenüber einem Referenzbild.
 * Dient zur Erkennung einer verrutschten Kamera. Bewertet nur Pixel mit Struktur (Kanten),
 * weil gleichförmige Flächen keine Verschiebung verraten.
 * @returns {{dx:number, dy:number, score:number, zeroScore:number}}
 */
export function findShift(cur, ref, w, h, mask, maxShift = 6) {
  const pts = [];
  for (let y = maxShift + 1; y < h - maxShift - 1; y += 2) {
    for (let x = maxShift + 1; x < w - maxShift - 1; x += 2) {
      const i = y * w + x;
      if (mask && !mask[i]) continue;
      const g = Math.abs(ref[i + 1] - ref[i - 1]) + Math.abs(ref[i + w] - ref[i - w]);
      if (g > 40) pts.push(i);
    }
  }
  if (pts.length < 50) return { dx: 0, dy: 0, score: 0, zeroScore: 0, reliable: false };
  const off = medianOffset(cur, ref, mask);
  const cost = (dx, dy) => {
    let s = 0;
    const d = dy * w + dx;
    for (const i of pts) s += Math.abs(cur[i + d] - ref[i] - off);
    return s / pts.length;
  };
  let best = { dx: 0, dy: 0, score: cost(0, 0) };
  const zeroScore = best.score;
  for (let dy = -maxShift; dy <= maxShift; dy++) {
    for (let dx = -maxShift; dx <= maxShift; dx++) {
      if (!dx && !dy) continue;
      const c = cost(dx, dy);
      if (c < best.score) best = { dx, dy, score: c };
    }
  }
  return { ...best, zeroScore, reliable: true };
}

export class DartDetector {
  /**
   * @param {number} width  Breite der (verkleinerten) Analysebilder
   * @param {number} height Höhe
   * @param {Uint8Array|null} mask 1 = Pixel gehört zum Auswertebereich
   */
  constructor(width, height, mask = null, options = {}) {
    this.w = width;
    this.h = height;
    this.opt = { ...DEFAULT_OPTIONS, ...options };
    this.calibRef = null;
    this.setMask(mask);
    this.reset();
  }

  setMask(mask) {
    const n = this.w * this.h;
    this.mask = mask || new Uint8Array(n).fill(1);
    let area = 0;
    for (let i = 0; i < n; i++) area += this.mask[i];
    this.area = Math.max(area, 1);
  }

  setOptions(options) {
    this.opt = { ...this.opt, ...options };
  }

  /** Bild der leeren Scheibe zum Zeitpunkt der Kalibrierung (für die Bewegungserkennung). */
  setCalibrationReference(gray) {
    this.calibRef = gray ? gray.slice() : null;
  }

  get minPixels() { return Math.max(12, Math.round(this.area * this.opt.minDartFraction)); }
  get maxPixels() { return Math.round(this.area * this.opt.maxDartFraction); }

  /** Nächstes Bild wird als neue (leere) Referenz übernommen. */
  reset() {
    this.ref = null;
    this.empty = null;
    this.prev = null;
    this.stable = 0;
    this.pending = false;
    this.dartsSinceEmpty = 0;
  }

  /** Anzahl veränderter Pixel, Helligkeitsverschiebung bereits ausgeglichen. */
  countDiff(a, b, off = medianOffset(a, b, this.mask)) {
    const t = this.opt.pixelThreshold;
    const m = this.mask;
    let c = 0;
    for (let i = 0; i < a.length; i++) {
      if (m[i] && Math.abs(a[i] - b[i] - off) > t) c++;
    }
    return c;
  }

  /**
   * Verarbeitet ein vorverarbeitetes Graustufenbild.
   * @returns {null | {type:string, [k:string]:any}}
   */
  process(gray) {
    if (!this.ref) {
      this.ref = gray.slice();
      this.empty = gray.slice();
      this.prev = gray.slice();
      const moved = this.checkMovement(gray);
      return moved || { type: 'ready' };
    }
    const motion = this.countDiff(gray, this.prev);
    this.prev.set(gray);
    if (motion > this.minPixels * 0.5) {
      this.stable = 0;
      const wasPending = this.pending;
      this.pending = true;
      return wasPending ? null : { type: 'motion' };
    }
    this.stable++;
    if (this.stable < this.opt.stableFrames) return null;
    if (!this.pending) return null;
    this.pending = false;
    return this.evaluate(gray);
  }

  /** Vergleicht die leere Scheibe mit dem Kalibrierbild; meldet eine verrutschte Kamera. */
  checkMovement(gray) {
    if (!this.calibRef) return null;
    const s = findShift(gray, this.calibRef, this.w, this.h, this.mask);
    const dist = Math.hypot(s.dx, s.dy);
    if (s.reliable && dist >= 2 && s.score < s.zeroScore * 0.8) {
      return { type: 'moved', shift: { x: s.dx / this.w, y: s.dy / this.h }, pixels: dist };
    }
    return null;
  }

  evaluate(gray) {
    const t = this.opt.pixelThreshold;
    const { w, h, mask } = this;
    const offRef = medianOffset(gray, this.ref, mask);
    const offEmpty = medianOffset(gray, this.empty, mask);
    const changed = new Uint8Array(w * h);
    const revertedMap = new Uint8Array(w * h);
    let count = 0;
    let reverted = 0;
    for (let i = 0; i < gray.length; i++) {
      if (!mask[i]) continue;
      if (Math.abs(gray[i] - this.ref[i] - offRef) > t) {
        changed[i] = 1;
        count++;
        if (Math.abs(gray[i] - this.empty[i] - offEmpty) <= t) { reverted++; revertedMap[i] = 1; }
      }
    }
    if (count < this.minPixels) return null;

    const emptyDiff = this.countDiff(gray, this.empty, offEmpty);
    if (this.dartsSinceEmpty > 0 && emptyDiff < this.minPixels) {
      this.ref.set(gray);
      this.empty.set(gray);
      this.dartsSinceEmpty = 0;
      return this.checkMovement(gray) || { type: 'takeout' };
    }

    if (count > this.maxPixels) {
      this.ref.set(gray);
      if (this.dartsSinceEmpty === 0) {
        this.empty.set(gray);
        return this.checkMovement(gray) || { type: 'reset', reason: 'Große Bildänderung (Licht oder Verdeckung) – neue Referenz' };
      }
      return { type: 'removal', at: null };
    }

    if (this.dartsSinceEmpty > 0 && reverted / count > 0.55) {
      // Ein Dart ist verschwunden (Bild nähert sich der leeren Scheibe an): gezogen oder abgeprallt
      this.ref.set(gray);
      const blob = analyzeBlob(revertedMap, w, h, this.opt.minComponent);
      this.dartsSinceEmpty = Math.max(0, this.dartsSinceEmpty - 1);
      return {
        type: 'removal',
        at: blob ? { x: blob.tip.x / w, y: blob.tip.y / h } : null,
        tail: blob ? { x: blob.tail.x / w, y: blob.tail.y / h } : null,
      };
    }

    const blob = analyzeBlob(changed, w, h, this.opt.minComponent);
    this.ref.set(gray);
    if (!blob) return null;
    this.dartsSinceEmpty++;
    return {
      type: 'dart',
      tip: { x: blob.tip.x / w, y: blob.tip.y / h },
      tail: { x: blob.tail.x / w, y: blob.tail.y / h },
      pixels: blob.pixels,
      confidence: blob.confidence,
      elongation: blob.elongation,
    };
  }
}

/**
 * Zweite Stufe der Spitzenlokalisierung in voller Kameraauflösung.
 * Vergleicht nur einen Ausschnitt um die grob gefundene Spitze (Vorher/Nachher) und sucht entlang
 * der Dart-Achse den äußersten veränderten Punkt in Richtung Spitze.
 *
 * @param {Uint8Array} ref  Graustufenbild vor dem Wurf (volle Auflösung)
 * @param {Uint8Array} cur  Graustufenbild nach dem Wurf
 * @param {number} W Breite, @param {number} H Höhe
 * @param {{x,y}} tip  grobe Spitze in Pixeln (volle Auflösung)
 * @param {{x,y}} tail grobes Dart-Ende in Pixeln
 * @returns {{tip:{x,y}, spread:number, pixels:number}|null}
 */
export function refineTip(ref, cur, W, H, tip, tail, threshold = 22) {
  let ux = tip.x - tail.x, uy = tip.y - tail.y;
  const len = Math.hypot(ux, uy);
  if (len < 4) return null;
  ux /= len; uy /= len;
  const R = Math.max(16, Math.round(len * 0.35));
  const x0 = Math.max(1, Math.floor(tip.x - R)), x1 = Math.min(W - 2, Math.ceil(tip.x + R));
  const y0 = Math.max(1, Math.floor(tip.y - R)), y1 = Math.min(H - 2, Math.ceil(tip.y + R));
  if (x1 <= x0 || y1 <= y0) return null;
  // lokale Helligkeitsverschiebung im Ausschnitt
  const hist = new Uint32Array(511);
  let n = 0;
  for (let y = y0; y <= y1; y += 2) for (let x = x0; x <= x1; x += 2) { const i = y * W + x; hist[cur[i] - ref[i] + 255]++; n++; }
  let off = 0;
  for (let k = 0, acc = 0; k < 511; k++) { acc += hist[k]; if (acc * 2 >= n) { off = k - 255; break; } }

  const corridor = Math.max(4, len * 0.06);
  const ts = [], xs = [], ys = [];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const i = y * W + x;
      // 3x3-Mittel gegen Rauschen
      let dc = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const j = i + dy * W + dx; dc += cur[j] - ref[j] - off; }
      if (Math.abs(dc / 9) <= threshold) continue;
      const rx = x - tail.x, ry = y - tail.y;
      const t = rx * ux + ry * uy;
      const p = -rx * uy + ry * ux;
      if (Math.abs(p) > corridor || t < len * 0.6) continue;
      ts.push(t); xs.push(x); ys.push(y);
    }
  }
  if (ts.length < 4) return null;
  const order = ts.map((_, i) => i).sort((a, b) => ts[b] - ts[a]);
  const k = Math.max(3, Math.round(order.length * 0.02));
  let sx = 0, sy = 0, st = 0, st2 = 0;
  for (let j = 0; j < k; j++) { const i = order[j]; sx += xs[i]; sy += ys[i]; st += ts[i]; st2 += ts[i] * ts[i]; }
  const mt = st / k;
  const spread = Math.sqrt(Math.max(0, st2 / k - mt * mt));
  return { tip: { x: sx / k + 0.5, y: sy / k + 0.5 }, spread, pixels: ts.length };
}

/**
 * Analysiert die veränderten Pixel: Hauptachse (PCA), Spitze = schmales Ende.
 * Koordinaten in Pixeln der Analysebilder.
 */
export function analyzeBlob(changed, w, h, minComponent = 6) {
  const labels = new Int32Array(w * h);
  const xs = [];
  const ys = [];
  const stack = [];
  let label = 0;
  for (let start = 0; start < changed.length; start++) {
    if (!changed[start] || labels[start]) continue;
    label++;
    const compX = [];
    const compY = [];
    stack.push(start);
    labels[start] = label;
    while (stack.length) {
      const i = stack.pop();
      const x = i % w;
      const y = (i - x) / w;
      compX.push(x);
      compY.push(y);
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          const j = yy * w + xx;
          if (changed[j] && !labels[j]) { labels[j] = label; stack.push(j); }
        }
      }
    }
    if (compX.length >= minComponent) {
      for (let k = 0; k < compX.length; k++) { xs.push(compX[k]); ys.push(compY[k]); }
    }
  }
  const n = xs.length;
  if (n < minComponent) return null;

  let mx = 0, my = 0;
  for (let i = 0; i < n; i++) { mx += xs[i]; my += ys[i]; }
  mx /= n; my /= n;
  let sxx = 0, syy = 0, sxy = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx, dy = ys[i] - my;
    sxx += dx * dx; syy += dy * dy; sxy += dx * dy;
  }
  sxx /= n; syy /= n; sxy /= n;
  const tr = sxx + syy;
  const disc = Math.sqrt(Math.max(0, ((sxx - syy) / 2) ** 2 + sxy * sxy));
  const l1 = tr / 2 + disc;
  const l2 = Math.max(tr / 2 - disc, 1e-6);
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const ux = Math.cos(theta), uy = Math.sin(theta);

  const ts = new Float64Array(n);
  const ps = new Float64Array(n);
  let tmin = Infinity, tmax = -Infinity;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx, dy = ys[i] - my;
    ts[i] = dx * ux + dy * uy;
    ps[i] = -dx * uy + dy * ux;
    if (ts[i] < tmin) tmin = ts[i];
    if (ts[i] > tmax) tmax = ts[i];
  }
  const len = Math.max(tmax - tmin, 1);
  const endZone = len * 0.25;

  const endStats = (sign) => {
    let cnt = 0, sum = 0, sum2 = 0;
    for (let i = 0; i < n; i++) {
      const inZone = sign < 0 ? ts[i] <= tmin + endZone : ts[i] >= tmax - endZone;
      if (inZone) { cnt++; sum += ps[i]; sum2 += ps[i] * ps[i]; }
    }
    const mean = cnt ? sum / cnt : 0;
    return { cnt, spread: cnt ? Math.sqrt(Math.max(0, sum2 / cnt - mean * mean)) : 0 };
  };
  const lo = endStats(-1);
  const hi = endStats(1);
  // Spitze = Ende mit weniger Pixeln / geringerer Breite (Flights sind breit)
  const loScore = lo.cnt * (1 + lo.spread);
  const hiScore = hi.cnt * (1 + hi.spread);
  const tipSign = loScore <= hiScore ? -1 : 1;

  // Spitze verfeinern: Mittelwert der äußersten Pixel am Spitzenende
  const tipEdge = tipSign < 0 ? tmin : tmax;
  const tipZone = Math.max(1.5, len * 0.04);
  let tpx = 0, tpy = 0, tc = 0;
  for (let i = 0; i < n; i++) {
    if (Math.abs(ts[i] - tipEdge) <= tipZone) { tpx += xs[i]; tpy += ys[i]; tc++; }
  }
  const tip = { x: tpx / tc + 0.5, y: tpy / tc + 0.5 };
  const tailT = tipSign < 0 ? tmax : tmin;
  const tail = { x: mx + ux * tailT + 0.5, y: my + uy * tailT + 0.5 };

  const elongation = Math.sqrt(l1 / l2);
  const asym = Math.abs(loScore - hiScore) / Math.max(loScore + hiScore, 1);
  const confidence = Math.max(0.05, Math.min(1, ((elongation - 1) / 5) * 0.6 + asym * 0.8));
  return { tip, tail, pixels: n, confidence, elongation };
}
