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
  refreshFrames: 45,      // leere, ruhige Scheibe: Vergleichsbild alle ~3 s (bei 15 Bildern/s) nachführen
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
    this.idle = 0;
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
    if (!this.pending) {
      // Ruhige, leere Scheibe: langsame Lichtänderungen (Tageslicht, wandernde Schatten) ins
      // Vergleichsbild übernehmen, solange sie noch klein sind – sonst würden sie später einen
      // Dart verschlucken oder einen falschen erzeugen.
      if (this.dartsSinceEmpty === 0 && ++this.idle >= this.opt.refreshFrames) {
        this.idle = 0;
        if (this.countDiff(gray, this.ref) < this.minPixels) {
          this.ref.set(gray);
          this.empty.set(gray);
          return { type: 'refreshed' }; // Kamera führt ihr Referenzbild in voller Auflösung mit
        }
      }
      return null;
    }
    this.pending = false;
    this.idle = 0;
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

    // Scheibe nähert sich dem Kalibrierbild (leere Scheibe) an: Ein Dart, der schon beim Start
    // im Bild steckte, wurde gezogen. Das ist kein neuer Dart (sonst „Phantom-Dart“).
    if (this.dartsSinceEmpty === 0 && this.calibRef) {
      const offCal = medianOffset(gray, this.calibRef, mask);
      let back = 0;
      for (let i = 0; i < gray.length; i++) if (changed[i] && Math.abs(gray[i] - this.calibRef[i] - offCal) <= t) back++;
      if (back / count > 0.55) {
        this.ref.set(gray);
        this.empty.set(gray);
        if (this.countDiff(gray, this.calibRef, offCal) < this.minPixels) return this.checkMovement(gray) || { type: 'takeout' };
        return { type: 'reset', reason: 'Dart aus dem Startbild gezogen – Referenz angepasst' };
      }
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
 *
 * 1. Entlang der grob bestimmten Dart-Achse wird ein Korridor ausgewertet (Vorher/Nachher).
 * 2. Die Achse wird an die deutlich veränderten Pixel angepasst (Geradenausgleich).
 * 3. Spitzenverfolgung: Hinter dem deutlich sichtbaren Ende wird entlang der Achse nach einem
 *    schwachen, aber durchgehenden Signal gesucht. Die dünne Metallspitze hat auf hellen Feldern
 *    oft kaum Kontrast und würde sonst übersehen.
 * 4. Ist das gefundene Ende so breit wie der Barrel und findet sich keine Fortsetzung, ist die
 *    Spitze vermutlich verdeckt → tipHidden = true und eine große Unsicherheit.
 *
 * @param {Uint8Array} ref  Graustufenbild vor dem Wurf (volle Auflösung)
 * @param {Uint8Array} cur  Graustufenbild nach dem Wurf
 * @param {number} W Breite, @param {number} H Höhe
 * @param {{x,y}} tip  grobe Spitze in Pixeln (volle Auflösung)
 * @param {{x,y}} tail grobes Dart-Ende in Pixeln
 * @param {number} [threshold] Grauwert-Schwelle für deutlich veränderte Pixel
 * @param {number} [pxPerMm] Maßstab an der Spitze (für die Breite einer Dartspitze)
 * @returns {{tip:{x,y}, spread:number, pixels:number, extendedPx:number, tipHidden:boolean, errPx:number}|null}
 */
export function refineTip(ref, cur, W, H, tip, tail, threshold = 22, pxPerMm = 0) {
  let ux = tip.x - tail.x, uy = tip.y - tail.y;
  const len = Math.hypot(ux, uy);
  if (len < 4) return null;
  ux /= len; uy /= len;
  const corridor = Math.max(5, len * 0.08);
  const inside = (x, y) => x >= 1 && y >= 1 && x < W - 1 && y < H - 1;
  const diffAt = (x, y, off) => {
    const xi = Math.round(x), yi = Math.round(y);
    if (!inside(xi, yi)) return 0;
    const i = yi * W + xi;
    return cur[i] - ref[i] - off;
  };

  // Lokale Helligkeitsverschiebung (Median) im Bereich um die Spitze
  const tStart = -len * 0.6, tEnd = len * 0.9; // relativ zur groben Spitze
  const hist = new Uint32Array(511);
  let hn = 0;
  for (let t = tStart; t <= tEnd; t += 3) {
    for (let p = -corridor - 8; p <= corridor + 8; p += 3) {
      const x = Math.round(tip.x + ux * t - uy * p), y = Math.round(tip.y + uy * t + ux * p);
      if (!inside(x, y)) continue;
      const i = y * W + x;
      hist[cur[i] - ref[i] + 255]++; hn++;
    }
  }
  if (!hn) return null;
  let off = 0;
  for (let k = 0, acc = 0; k < 511; k++) { acc += hist[k]; if (acc * 2 >= hn) { off = k - 255; break; } }

  // Rauschen neben dem Dart (für die Schwelle der Spitzenverfolgung)
  const noise = [];
  for (let t = tStart; t <= tEnd; t += 2) {
    for (const p of [corridor + 4, corridor + 7, -corridor - 4, -corridor - 7]) {
      noise.push(Math.abs(diffAt(tip.x + ux * t - uy * p, tip.y + uy * t + ux * p, off)));
    }
  }
  noise.sort((a, b) => a - b);
  const sigma = Math.max(1.5, (noise[Math.floor(noise.length / 2)] || 0) * 1.4826);

  // 1) deutlich veränderte Pixel im Korridor sammeln (3x3-Mittel gegen Rauschen)
  const xs = [], ys = [];
  for (let t = tStart; t <= tEnd; t += 0.7) {
    for (let p = -corridor; p <= corridor; p += 0.7) {
      const x = Math.round(tip.x + ux * t - uy * p), y = Math.round(tip.y + uy * t + ux * p);
      if (!inside(x, y)) continue;
      let dc = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const j = (y + dy) * W + x + dx; dc += cur[j] - ref[j] - off; }
      if (Math.abs(dc / 9) > threshold) { xs.push(x); ys.push(y); }
    }
  }
  if (xs.length < 4) return null;

  // 2) Achse an die Pixel anpassen (Hauptachse), Richtung zur Spitze beibehalten
  let mx = 0, my = 0;
  for (let i = 0; i < xs.length; i++) { mx += xs[i]; my += ys[i]; }
  mx /= xs.length; my /= xs.length;
  let sxx = 0, syy = 0, sxy = 0;
  for (let i = 0; i < xs.length; i++) { const dx = xs[i] - mx, dy = ys[i] - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  let ax = Math.cos(theta), ay = Math.sin(theta);
  if (ax * ux + ay * uy < 0) { ax = -ax; ay = -ay; }
  // nur übernehmen, wenn die Richtung plausibel ist (< 15° Abweichung)
  if (ax * ux + ay * uy < Math.cos((15 * Math.PI) / 180)) { ax = ux; ay = uy; mx = tip.x; my = tip.y; }

  // Profil entlang der Achse: deutlich sichtbares Ende und Breite
  const ts = xs.map((x, i) => (x - mx) * ax + (ys[i] - my) * ay);
  const ps = xs.map((x, i) => -(x - mx) * ay + (ys[i] - my) * ax);
  const order = ts.map((_, i) => i).sort((a, b) => ts[b] - ts[a]);
  const k = Math.max(3, Math.round(order.length * 0.02));
  let tEndStrong = 0, pEnd = 0;
  for (let j = 0; j < k; j++) { tEndStrong += ts[order[j]]; pEnd += ps[order[j]]; }
  tEndStrong /= k; pEnd /= k;
  let st = 0, st2 = 0;
  for (let j = 0; j < k; j++) { st += ts[order[j]]; st2 += ts[order[j]] ** 2; }
  const spread = Math.sqrt(Math.max(0, st2 / k - (st / k) ** 2));
  const widthAt = (t0, t1) => {
    let c = 0;
    for (let i = 0; i < ts.length; i++) if (ts[i] >= t0 && ts[i] < t1) c++;
    return c / Math.max(1, (t1 - t0) / 0.7);
  };
  const endWidth = widthAt(tEndStrong - 6, tEndStrong + 1);
  let tMin = Infinity; // Schleife statt Math.min(...ts): Bei 4K sind es über 65 536 Werte, daran bricht Safari ab
  for (const t of ts) if (t < tMin) tMin = t;
  const midWidth = widthAt(tMin + (tEndStrong - tMin) * 0.35, tMin + (tEndStrong - tMin) * 0.65);

  // 3) Spitzenverfolgung entlang der Achse (schwaches, aber durchgehendes Signal)
  const weakThr = Math.max(7, 3 * sigma);
  const lineSignal = (t) => {
    let best = 0;
    for (const dp of [-1.5, -0.75, 0, 0.75, 1.5]) {
      const p = pEnd + dp;
      let s = 0;
      for (const dt of [-0.5, 0, 0.5]) s += Math.abs(diffAt(mx + ax * (t + dt) - ay * p, my + ay * (t + dt) + ax * p, off));
      best = Math.max(best, s / 3);
    }
    return best;
  };
  // Lücken sind erlaubt (z. B. Barrel in Hintergrundfarbe), aber nach einer Lücke muss das Signal
  // mindestens 3 px durchgehend auf der Achse liegen, sonst ist es Rauschen.
  let tTip = tEndStrong;
  let gap = 0, run = 0;
  const maxExt = len * 0.8;
  const maxGap = Math.max(8, len * 0.35);
  for (let t = tEndStrong + 1; t <= tEndStrong + maxExt; t += 1) {
    if (lineSignal(t) > weakThr) {
      run++;
      if (gap <= 1 || run >= 3) { tTip = t; gap = 0; }
    } else {
      run = 0;
      if (++gap > maxGap) break;
    }
  }
  const extendedPx = tTip - tEndStrong;

  // 4) Verdeckte Spitze? Das gefundene Ende ist breiter als eine Dartspitze (≈ 3,5 mm inkl. Unschärfe)
  //    und so breit wie der Barrel – und hinter dem Ende fand sich keine Fortsetzung.
  const thinLimit = pxPerMm > 0 ? 3.5 * pxPerMm + 2 : 6;
  const tipHidden = extendedPx < 2 && endWidth > thinLimit && endWidth >= 0.7 * midWidth;
  // Mindestens 1,5 px: an synthetischen Bildern lag der echte Fehler sonst teils über der Angabe
  let errPx = Math.max(1.5, 0.5 + spread + (extendedPx >= 2 ? 1 : 0));
  if (tipHidden) errPx += Math.max(6, len * 0.12);

  return {
    tip: { x: mx + ax * tTip - ay * pEnd + 0.5, y: my + ay * tTip + ax * pEnd + 0.5 },
    spread,
    pixels: xs.length,
    extendedPx,
    tipHidden,
    errPx,
    endWidth: +endWidth.toFixed(2),  // Diagnose: Breite am gefundenen Ende …
    midWidth: +midWidth.toFixed(2),  // … und in der Dart-Mitte
  };
}

/**
 * Analysiert die veränderten Pixel: Hauptachse (PCA), Spitze = schmales Ende.
 * Koordinaten in Pixeln der Analysebilder.
 */
export function analyzeBlob(changed, w, h, minComponent = 6) {
  const comps = findComponents(changed, w, h, minComponent);
  if (!comps.length) return null;
  const { xs, ys } = selectDartParts(comps);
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

/** Zusammenhängende Pixelinseln (8er-Nachbarschaft) ab minComponent Pixeln, größte zuerst. */
export function findComponents(changed, w, h, minComponent = 6) {
  const labels = new Int32Array(w * h);
  const stack = [];
  const comps = [];
  let label = 0;
  for (let start = 0; start < changed.length; start++) {
    if (!changed[start] || labels[start]) continue;
    label++;
    const xs = [], ys = [];
    stack.push(start);
    labels[start] = label;
    while (stack.length) {
      const i = stack.pop();
      const x = i % w;
      const y = (i - x) / w;
      xs.push(x); ys.push(y);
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
    if (xs.length >= minComponent) comps.push({ xs, ys });
  }
  return comps.sort((a, b) => b.xs.length - a.xs.length);
}

/** Schwerpunkt, Hauptachse, Ausdehnung entlang der Achse und Längsstreckung einer Pixelmenge. */
export function shape(xs, ys) {
  const n = xs.length;
  let mx = 0, my = 0;
  for (let i = 0; i < n; i++) { mx += xs[i]; my += ys[i]; }
  mx /= n; my /= n;
  let sxx = 0, syy = 0, sxy = 0;
  for (let i = 0; i < n; i++) { const dx = xs[i] - mx, dy = ys[i] - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
  sxx /= n; syy /= n; sxy /= n;
  const disc = Math.sqrt(Math.max(0, ((sxx - syy) / 2) ** 2 + sxy * sxy));
  const l1 = (sxx + syy) / 2 + disc, l2 = Math.max((sxx + syy) / 2 - disc, 1e-6);
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const ux = Math.cos(theta), uy = Math.sin(theta);
  let tmin = Infinity, tmax = -Infinity;
  for (let i = 0; i < n; i++) { const t = (xs[i] - mx) * ux + (ys[i] - my) * uy; if (t < tmin) tmin = t; if (t > tmax) tmax = t; }
  // Breite quer zur Achse (2 × Standardabweichung)
  return { mx, my, ux, uy, tmin, tmax, len: Math.max(tmax - tmin, 1), elong: Math.sqrt(l1 / l2), width: 2 * Math.sqrt(l2) };
}

/**
 * Welche Pixelinseln gehören zum neuen Dart? Ein Dart zerfällt im Bild oft in Teile (z. B. Schaft in
 * Hintergrundfarbe), die aber auf einer Linie liegen. Verstreute Flecken (Spiegelung, Schatten,
 * Rauschen) liegen nicht auf dieser Linie und dürfen die Achse und die Spitze nicht verfälschen.
 * Ausgehend von der größten Insel kommen nur Inseln dazu, die auf der gemeinsamen Achse liegen
 * (oder deren eigene Achse auf die bisherige Gruppe zeigt).
 */
export function selectDartParts(comps) {
  const sel = [comps[0]];
  const rest = comps.slice(1);
  const merged = () => ({ xs: sel.flatMap((c) => c.xs), ys: sel.flatMap((c) => c.ys) });
  let P = shape(comps[0].xs, comps[0].ys);
  let grew = true;
  while (grew && rest.length) {
    grew = false;
    for (let k = 0; k < rest.length; k++) {
      const c = rest[k];
      const C = shape(c.xs, c.ys);
      const dx = C.mx - P.mx, dy = C.my - P.my;
      const perp = Math.abs(dx * P.uy - dy * P.ux);
      // Lücke entlang der Achse zwischen Gruppe und Insel (z. B. Schaft in Hintergrundfarbe)
      let cmin = Infinity, cmax = -Infinity;
      for (let i = 0; i < c.xs.length; i++) {
        const t = (c.xs[i] - P.mx) * P.ux + (c.ys[i] - P.my) * P.uy;
        if (t < cmin) cmin = t; if (t > cmax) cmax = t;
      }
      const gap = Math.max(cmin - P.tmax, P.tmin - cmax, 0);
      // Hinweis: Die abgetrennte Stahlspitze erscheint in der Analyseauflösung oft nur als kleiner,
      // kompakter Fleck auf der Achse – sie muss dazukommen. Ein Störfleck genau auf der Achse bleibt
      // deshalb ununterscheidbar (selten; die Feinstufe und die Fusion prüfen danach weiter).
      // Toleranz quer zur Achse wächst mit dem Abstand (Achsen kurzer Stücke sind ungenau, ≈ 8°)
      const along = Math.abs(dx * P.ux + dy * P.uy);
      const onMainAxis = P.elong >= 1.8 && perp <= Math.max(3, 0.2 * P.len, 0.14 * along) && gap <= Math.max(6, P.len);
      const perpOwn = Math.abs(-dx * C.uy + dy * C.ux); // Abstand der Gruppe von der Achse dieser Insel
      const dist = Math.hypot(dx, dy);
      const pointsAtGroup = C.elong >= 2.5 && c.xs.length >= 12 && perpOwn <= Math.max(3, 0.2 * C.len, 0.14 * dist)
        && dist <= 2.5 * C.len + P.len;
      if (onMainAxis || pointsAtGroup) {
        sel.push(c);
        rest.splice(k, 1);
        const m = merged();
        P = shape(m.xs, m.ys);
        grew = true;
        break;
      }
    }
  }
  return merged();
}
