// Zusammenführung der Erkennungen mehrerer Kameras (iPad + iPhone) in Brettkoordinaten (mm).

function intersect(p1, p2, p3, p4) {
  const d1x = p2.x - p1.x, d1y = p2.y - p1.y;
  const d2x = p4.x - p3.x, d2y = p4.y - p3.y;
  const den = d1x * d2y - d1y * d2x;
  const n1 = Math.hypot(d1x, d1y), n2 = Math.hypot(d2x, d2y);
  if (n1 < 1e-6 || n2 < 1e-6) return null;
  // nahezu parallele Linien liefern keinen brauchbaren Schnittpunkt
  if (Math.abs(den) / (n1 * n2) < Math.sin((12 * Math.PI) / 180)) return null;
  const t = ((p3.x - p1.x) * d2y - (p3.y - p1.y) * d2x) / den;
  return { x: p1.x + t * d1x, y: p1.y + t * d1y };
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * @param {{camId:string, tip:{x,y}, tail?:{x,y}, confidence:number}[]} dets
 * @returns {{point:{x:number,y:number}, method:string, cams:string[]}|null}
 */
export function fuseDetections(dets) {
  const valid = dets.filter((d) => d && d.tip && Number.isFinite(d.tip.x) && Number.isFinite(d.tip.y));
  if (!valid.length) return null;
  const cams = valid.map((d) => d.camId);
  if (valid.length === 1) return { point: { ...valid[0].tip }, method: 'single', cams };

  const sorted = [...valid].sort((a, b) => b.confidence - a.confidence);
  const [a, b] = sorted;
  if (dist(a.tip, b.tip) <= 12) {
    const wa = a.confidence, wb = b.confidence;
    return {
      point: { x: (a.tip.x * wa + b.tip.x * wb) / (wa + wb), y: (a.tip.y * wa + b.tip.y * wb) / (wa + wb) },
      method: 'average',
      cams,
    };
  }
  if (a.tail && b.tail) {
    const p = intersect(a.tip, a.tail, b.tip, b.tail);
    if (p && dist(p, a.tip) < 45 && dist(p, b.tip) < 45 && Math.hypot(p.x, p.y) < 200) {
      return { point: p, method: 'intersection', cams };
    }
  }
  return { point: { ...a.tip }, method: 'best', cams };
}

/**
 * Sammelt Erkennungen innerhalb eines Zeitfensters und liefert dann einen fusionierten Dart.
 */
export class FusionCollector {
  constructor({ windowMs = 900, expectedCams = () => 1, onResult }) {
    this.windowMs = windowMs;
    this.expectedCams = expectedCams;
    this.onResult = onResult;
    this.buffer = [];
    this.timer = null;
  }

  add(det) {
    // Zweite Erkennung derselben Kamera im Fenster = neuer Dart → erst den alten ausgeben
    if (this.buffer.some((d) => d.camId === det.camId)) this.flush();
    this.buffer.push(det);
    const uniq = new Set(this.buffer.map((d) => d.camId)).size;
    if (uniq >= this.expectedCams()) { this.flush(); return; }
    if (!this.timer) this.timer = setTimeout(() => this.flush(), this.windowMs);
  }

  flush() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (!this.buffer.length) return;
    const dets = this.buffer;
    this.buffer = [];
    const res = fuseDetections(dets);
    if (res) this.onResult(res, dets);
  }

  clear() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.buffer = [];
  }
}
