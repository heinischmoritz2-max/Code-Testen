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

  countDiff(a, b) {
    const t = this.opt.pixelThreshold;
    const m = this.mask;
    let c = 0;
    for (let i = 0; i < a.length; i++) {
      if (m[i] && Math.abs(a[i] - b[i]) > t) c++;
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
      return { type: 'ready' };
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

  evaluate(gray) {
    const t = this.opt.pixelThreshold;
    const { w, h, mask } = this;
    const changed = new Uint8Array(w * h);
    let count = 0;
    let reverted = 0;
    for (let i = 0; i < gray.length; i++) {
      if (!mask[i]) continue;
      if (Math.abs(gray[i] - this.ref[i]) > t) {
        changed[i] = 1;
        count++;
        if (Math.abs(gray[i] - this.empty[i]) <= t) reverted++;
      }
    }
    if (count < this.minPixels) return null;

    const emptyDiff = this.countDiff(gray, this.empty);
    if (this.dartsSinceEmpty > 0 && emptyDiff < this.minPixels) {
      this.ref.set(gray);
      this.empty.set(gray);
      this.dartsSinceEmpty = 0;
      return { type: 'takeout' };
    }

    if (count > this.maxPixels) {
      this.ref.set(gray);
      if (this.dartsSinceEmpty === 0) {
        this.empty.set(gray);
        return { type: 'reset', reason: 'Große Bildänderung (Licht oder Verdeckung) – neue Referenz' };
      }
      return { type: 'removal' };
    }

    if (this.dartsSinceEmpty > 0 && reverted / count > 0.55) {
      // Ein Dart wurde entfernt (das Bild nähert sich der leeren Scheibe an)
      this.ref.set(gray);
      return { type: 'removal' };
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
    };
  }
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
