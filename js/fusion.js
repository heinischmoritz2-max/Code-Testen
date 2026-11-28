// Zusammenführung der Erkennungen mehrerer Kameras (iPad + iPhone) in Brettkoordinaten (mm)
// und Bewertung, ob ein Dart sicher genug ist, um ohne Rückfrage gezählt zu werden.

import { scoreAt, wireDistance } from './board.js';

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

const DEFAULT_ERR_MM = 3;

/**
 * @param {{camId:string, tip:{x,y}, tail?:{x,y}, confidence:number, errMm?:number, cameraMoved?:boolean}[]} dets
 * @returns {{point:{x,y}, method:string, cams:string[], errMm:number, confidence:number,
 *            uncertain:boolean, reasons:string[]}|null}
 */
export function fuseDetections(dets) {
  const valid = dets.filter((d) => d && d.tip && Number.isFinite(d.tip.x) && Number.isFinite(d.tip.y));
  if (!valid.length) return null;
  const cams = valid.map((d) => d.camId);
  const err = (d) => d.errMm ?? DEFAULT_ERR_MM;
  let res;
  if (valid.length === 1) {
    const d = valid[0];
    res = { point: { ...d.tip }, method: 'single', cams, errMm: err(d), confidence: d.confidence };
  } else {
    const sorted = [...valid].sort((x, y) => y.confidence - x.confidence);
    const [a, b] = sorted;
    const gap = dist(a.tip, b.tip);
    if (gap <= Math.max(6, err(a) + err(b))) {
      const wa = a.confidence / err(a) ** 2, wb = b.confidence / err(b) ** 2;
      res = {
        point: { x: (a.tip.x * wa + b.tip.x * wb) / (wa + wb), y: (a.tip.y * wa + b.tip.y * wb) / (wa + wb) },
        method: 'average', cams,
        errMm: Math.max(Math.min(err(a), err(b)) * 0.8, gap / 2),
        confidence: Math.min(1, Math.max(a.confidence, b.confidence) + 0.15),
      };
    } else {
      const p = a.tail && b.tail ? intersect(a.tip, a.tail, b.tip, b.tail) : null;
      if (p && dist(p, a.tip) < 45 && dist(p, b.tip) < 45 && Math.hypot(p.x, p.y) < 200) {
        res = {
          point: p, method: 'intersection', cams,
          errMm: Math.max(err(a), err(b)) * 1.5,
          confidence: Math.min(a.confidence, b.confidence),
        };
      } else {
        res = { point: { ...a.tip }, method: 'best', cams, errMm: err(a) + gap / 2, confidence: a.confidence * 0.5, disagreeMm: gap };
      }
    }
  }
  const { uncertain, reasons } = assess(res, valid);
  return { ...res, errMm: +res.errMm.toFixed(2), uncertain, reasons, candidates: uncertain ? candidates(res, valid) : [] };
}

// Sicherheitsfaktor: Der Abstand zum Draht muss mindestens das Doppelte der geschätzten
// Messunsicherheit plus 1 mm betragen. Lieber einmal zu oft nachfragen als falsch werten.
export const WIRE_SAFETY_FACTOR = 2;
export const WIRE_SAFETY_MM = 1;
export const MIN_CONFIDENCE = 0.4;

/**
 * Entscheidet, ob ein Dart ohne Rückfrage gezählt werden darf.
 * uncertain = true → der Dart wird NICHT gewertet, sondern als „nicht erkannt“ eingetragen.
 */
export function assess(res, dets = []) {
  const reasons = [];
  const margin = wireDistance(res.point.x, res.point.y);
  if (margin < res.errMm * WIRE_SAFETY_FACTOR + WIRE_SAFETY_MM) reasons.push('nahe am Draht');
  if (res.confidence < MIN_CONFIDENCE) reasons.push('Dartform unklar');
  if (res.method === 'best') reasons.push('Kameras uneinig');
  if (dets.length > 1 && res.method !== 'best') {
    const names = new Set(dets.map((d) => scoreAt(d.tip.x, d.tip.y).name));
    if (names.size > 1) reasons.push('Kameras sehen verschiedene Felder');
  }
  if (dets.some((d) => d.cameraMoved)) reasons.push('Kamera verschoben');
  // Spitze in keiner Kamera sicher sichtbar → kein Wert (mit 2 Kameras reicht eine sichtbare)
  if (dets.length && dets.every((d) => d.tipHidden)) reasons.push('Spitze verdeckt');
  return { uncertain: reasons.length > 0, reasons, margin };
}

/**
 * Mögliche Felder für einen unsicheren Dart (zur Auswahl durch den Spieler – nie automatisch).
 * Wahrscheinlichstes Feld zuerst.
 */
export function candidates(res, dets = []) {
  const count = new Map();
  const add = (name, w) => count.set(name, (count.get(name) || 0) + w);
  add(scoreAt(res.point.x, res.point.y).name, 3);
  const r = res.errMm * WIRE_SAFETY_FACTOR + WIRE_SAFETY_MM;
  for (let k = 0; k < 16; k++) {
    const a = (k * Math.PI) / 8;
    add(scoreAt(res.point.x + Math.cos(a) * r, res.point.y + Math.sin(a) * r).name, 1);
  }
  for (const d of dets) add(scoreAt(d.tip.x, d.tip.y).name, 2);
  return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n).slice(0, 4);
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
