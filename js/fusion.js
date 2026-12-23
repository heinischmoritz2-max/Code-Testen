// Zusammenführung der Erkennungen mehrerer Kameras (iPad, iPhone, weitere Geräte) in Brettkoordinaten (mm)
// und Bewertung, ob ein Dart sicher genug ist, um ohne Rückfrage gezählt zu werden.

import { scoreAt, wireDistance } from './board.js';

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

const DEFAULT_ERR_MM = 3;

/**
 * Kleinste-Quadrate-Schnittpunkt mehrerer Dart-Achsen (Linien Spitze→Ende in der Scheibenebene).
 * Minimiert die gewichtete Summe der quadrierten Abstände zu allen Linien.
 * @returns {{point:{x,y}, residuals:number[]}|null} null bei (nahezu) parallelen Achsen
 */
export function intersectAxes(lines) {
  let a00 = 0, a01 = 0, a11 = 0, b0 = 0, b1 = 0, wsum = 0;
  const us = lines.map((l) => {
    const dx = l.tail.x - l.tip.x, dy = l.tail.y - l.tip.y;
    const n = Math.hypot(dx, dy);
    return n < 1e-6 ? null : { x: dx / n, y: dy / n };
  });
  if (us.some((u) => !u)) return null;
  lines.forEach((l, i) => {
    const u = us[i], w = l.w ?? 1;
    // Projektion senkrecht zur Linie: I − u·uᵀ
    const m00 = 1 - u.x * u.x, m01 = -u.x * u.y, m11 = 1 - u.y * u.y;
    a00 += w * m00; a01 += w * m01; a11 += w * m11;
    b0 += w * (m00 * l.tip.x + m01 * l.tip.y);
    b1 += w * (m01 * l.tip.x + m11 * l.tip.y);
    wsum += w;
  });
  // kleinster Eigenwert relativ zur Gesamtgewichtung: Maß dafür, wie „gekreuzt“ die Achsen sind.
  // Zwei gleich gewichtete Achsen unter 12° ergeben (1 − cos 12°)/2.
  const tr = a00 + a11, det = a00 * a11 - a01 * a01;
  const lmin = tr / 2 - Math.sqrt(Math.max(0, (tr * tr) / 4 - det));
  if (lmin / wsum < (1 - Math.cos((12 * Math.PI) / 180)) / 2) return null;
  const point = { x: (a11 * b0 - a01 * b1) / det, y: (a00 * b1 - a01 * b0) / det };
  const residuals = lines.map((l, i) => {
    const u = us[i], px = point.x - l.tip.x, py = point.y - l.tip.y;
    return Math.abs(px * u.y - py * u.x);
  });
  return { point, residuals };
}

/**
 * Führt die Erkennungen beliebig vieler Kameras zusammen (getestet mit 1–4).
 *
 *  1. Übereinstimmung: Die größte Gruppe von Kameras, deren Spitzen nah beieinander liegen,
 *     wird gewichtet gemittelt – aber nur, wenn sie die Mehrheit ist (z. B. 2 von 3, 3 von 4).
 *     Eine einzelne abweichende Kamera (verdeckt, Reflexion) wird dann nicht mitgezählt.
 *  2. Sonst Schnittpunkt aller Dart-Achsen; Achsen, die nicht passen, fallen heraus, solange
 *     die übrigen weiterhin die Mehrheit bilden.
 *  3. Sonst: Kameras uneinig → unsicher (es wird nichts geraten).
 *
 * @param {{camId:string, tip:{x,y}, tail?:{x,y}, confidence:number, errMm?:number, cameraMoved?:boolean, tipHidden?:boolean}[]} dets
 * @returns {{point:{x,y}, method:string, cams:string[], ignored:string[], errMm:number, confidence:number,
 *            uncertain:boolean, reasons:string[]}|null}
 */
export function fuseDetections(dets) {
  const valid = dets.filter((d) => d && d.tip && Number.isFinite(d.tip.x) && Number.isFinite(d.tip.y));
  if (!valid.length) return null;
  const err = (d) => (d.errMm > 0 ? d.errMm : DEFAULT_ERR_MM); // fehlt oder ungültig (0, NaN) → Standardwert
  const majority = (k) => k * 2 > valid.length;
  let res, used = valid;
  if (valid.length === 1) {
    const d = valid[0];
    res = { point: { ...d.tip }, method: 'single', errMm: err(d), confidence: d.confidence };
  } else {
    const agree = (a, b) => dist(a.tip, b.tip) <= Math.max(6, err(a) + err(b));
    const weight = (d) => (d.confidence || 0.01) / err(d) ** 2;
    // größte Gruppe, in der sich alle paarweise einig sind
    let group = [];
    for (const seed of valid) {
      const g = [];
      for (const d of [...valid].sort((x, y) => dist(x.tip, seed.tip) - dist(y.tip, seed.tip))) {
        if (g.every((e) => agree(d, e))) g.push(d);
      }
      const better = g.length > group.length
        || (g.length === group.length && g.reduce((s, d) => s + weight(d), 0) > group.reduce((s, d) => s + weight(d), 0));
      if (better) group = g;
    }
    if (group.length >= 2 && majority(group.length)) {
      used = group;
      const W = group.reduce((s, d) => s + weight(d), 0);
      const point = { x: group.reduce((s, d) => s + d.tip.x * weight(d), 0) / W, y: group.reduce((s, d) => s + d.tip.y * weight(d), 0) / W };
      // Unsicherheit des Mittelwerts (wächst nicht mit der Zahl der Kameras, sondern sinkt):
      //  • Messgenauigkeit: kombinierte Unsicherheit 1/√Σ(1/err²), mit 13 % Zuschlag (bei 2 gleichen
      //    Kameras genau 0,8 × err wie bisher)
      //  • Uneinigkeit: Standardfehler des Mittelwerts s/√k (bei 2 Kameras genau der halbe Abstand wie bisher)
      const k = group.length;
      const sComb = 1.13 / Math.sqrt(group.reduce((s, d) => s + 1 / err(d) ** 2, 0));
      const s2 = group.reduce((s, d) => s + (d.tip.x - point.x) ** 2 + (d.tip.y - point.y) ** 2, 0) / (k - 1);
      res = {
        point, method: 'average',
        errMm: Math.max(sComb, Math.sqrt(s2 / k)),
        confidence: Math.min(1, Math.max(...group.map((d) => d.confidence)) + 0.15),
      };
    } else {
      // Achsenschnitt, robust: Jedes Achsenpaar schlägt einen Punkt vor; die größte Gruppe von Achsen,
      // die durch diesen Punkt gehen, gewinnt (Kleinste Quadrate allein würde einen Ausreißer
      // auf alle Achsen verteilen und so verstecken).
      const lines = valid.filter((d) => d.tail).map((d) => ({ d, tip: d.tip, tail: d.tail, w: weight(d) }));
      const tol = (l) => Math.max(6, 2 * err(l.d));
      const resid = (pt, l) => {
        const dx = l.tail.x - l.tip.x, dy = l.tail.y - l.tip.y, n = Math.hypot(dx, dy);
        return Math.abs((pt.x - l.tip.x) * dy - (pt.y - l.tip.y) * dx) / n;
      };
      const options = [];
      for (let i = 0; i < lines.length; i++) {
        for (let j = i + 1; j < lines.length; j++) {
          const pair = intersectAxes([lines[i], lines[j]]);
          if (!pair) continue;
          const inl = lines.filter((l) => resid(pair.point, l) <= tol(l));
          const fit = inl.length >= 2 ? intersectAxes(inl) : null;
          if (!fit || !inl.every((l) => resid(fit.point, l) <= tol(l))) continue;
          if (!inl.every((l) => dist(fit.point, l.tip) < 45) || Math.hypot(fit.point.x, fit.point.y) >= 200) continue;
          const tipGap = inl.reduce((s2, l) => s2 + dist(fit.point, l.tip), 0) / inl.length;
          if (!options.some((o) => o.inl.length === inl.length && o.inl.every((l) => inl.includes(l)))) options.push({ inl, hit: fit, tipGap });
        }
      }
      options.sort((x, y) => y.inl.length - x.inl.length || x.tipGap - y.tipGap);
      let hit = null, lineSet = [];
      const top = options[0];
      if (top && majority(top.inl.length)) {
        // gleich große Gruppe mit anderem Feld → nicht entscheidbar → kein Wert
        const field = scoreAt(top.hit.point.x, top.hit.point.y).name;
        const rival = options.some((o) => o !== top && o.inl.length === top.inl.length && scoreAt(o.hit.point.x, o.hit.point.y).name !== field);
        if (!rival) { hit = top.hit; lineSet = top.inl; }
      }
      const p = hit?.point;
      if (p) {
        used = lineSet.map((l) => l.d);
        res = {
          point: p, method: 'intersection',
          errMm: Math.max(...used.map(err)) * 1.5 + Math.max(...hit.residuals) / 2,
          confidence: Math.min(...used.map((d) => d.confidence)),
        };
      } else {
        const a = [...valid].sort((x, y) => y.confidence - x.confidence)[0];
        const gap = Math.max(...valid.filter((d) => d !== a).map((d) => dist(a.tip, d.tip)));
        used = [a];
        res = { point: { ...a.tip }, method: 'best', errMm: err(a) + gap / 2, confidence: a.confidence * 0.5, disagreeMm: gap };
      }
    }
  }
  res.cams = used.map((d) => d.camId);
  res.ignored = valid.filter((d) => !used.includes(d)).map((d) => d.camId);
  const { uncertain, reasons, margin } = assess(res, res.method === 'best' ? valid : used, valid);
  return { ...res, errMm: +res.errMm.toFixed(2), margin: +margin.toFixed(2), uncertain, reasons, candidates: uncertain ? candidates(res, valid) : [] };
}

// Sicherheitsabstand zum Draht: Ein Dart zählt nur ohne Rückfrage, wenn er mindestens
// factor × geschätzte Messunsicherheit + mm vom nächsten Draht entfernt steckt.
// „streng“ ist die Voreinstellung (lieber einmal zu oft nachfragen als falsch werten). Lockerer sollte
// man nur stellen, wenn der Messmodus am eigenen Board zeigt, dass es dabei keine Fehlwertungen gibt.
export const WIRE_RULES = {
  streng: { id: 'streng', factor: 2, mm: 1, name: 'streng', text: '2 × Messfehler + 1 mm' },
  mittel: { id: 'mittel', factor: 1.5, mm: 0.5, name: 'mittel', text: '1,5 × Messfehler + 0,5 mm' },
  locker: { id: 'locker', factor: 1, mm: 0.5, name: 'locker', text: '1 × Messfehler + 0,5 mm' },
};
export const WIRE_SAFETY_FACTOR = WIRE_RULES.streng.factor;
export const WIRE_SAFETY_MM = WIRE_RULES.streng.mm;
export const MIN_CONFIDENCE = 0.4;
let wire = WIRE_RULES.streng;
/** Aktive Drahtregel setzen ('streng' | 'mittel' | 'locker'); Unbekanntes → streng. */
export function setWireRule(id) { wire = WIRE_RULES[id] || WIRE_RULES.streng; return wire; }
export function wireRule() { return wire; }
/** Mindestabstand zum Draht (mm) für einen Dart mit dieser Unsicherheit. */
export const wireMargin = (errMm, rule = wire) => errMm * rule.factor + rule.mm;

/**
 * Entscheidet, ob ein Dart ohne Rückfrage gezählt werden darf.
 * uncertain = true → der Dart wird NICHT gewertet, sondern als „nicht erkannt“ eingetragen.
 */
export function assess(res, dets = [], all = dets) {
  const reasons = [];
  const margin = wireDistance(res.point.x, res.point.y);
  // „nicht sicher größer“ statt „kleiner“: Eine ungültige Zahl (NaN) darf nie als sicher durchgehen
  if (!(margin >= wireMargin(res.errMm))) reasons.push('nahe am Draht');
  if (!(res.confidence >= MIN_CONFIDENCE)) reasons.push('Dartform unklar');
  if (res.method === 'best') reasons.push('Kameras uneinig');
  // Zwei Kameras müssen dasselbe Feld sehen. Ab drei einigen Kameras entscheidet der Draht-Abstand des
  // Mittelwerts mit seiner (statistisch kleineren) Unsicherheit – sonst würde jede weitere Kamera
  // nur zusätzliche Rückfragen erzeugen, obwohl sie die Messung genauer macht.
  if (dets.length === 2 && res.method !== 'best') {
    const names = new Set(dets.map((d) => scoreAt(d.tip.x, d.tip.y).name));
    if (names.size > 1) reasons.push('Kameras sehen verschiedene Felder');
  }
  // eine verschobene Kamera macht immer unsicher – auch wenn sie überstimmt wurde
  if (all.some((d) => d.cameraMoved)) reasons.push('Kamera verschoben');
  // Spitze in keiner der gewerteten Kameras sicher sichtbar → kein Wert (eine sichtbare genügt)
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
  const r = wireMargin(res.errMm);
  for (let k = 0; k < 16; k++) {
    const a = (k * Math.PI) / 8;
    add(scoreAt(res.point.x + Math.cos(a) * r, res.point.y + Math.sin(a) * r).name, 1);
  }
  for (const d of dets) add(scoreAt(d.tip.x, d.tip.y).name, 2);
  return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n).slice(0, 4);
}

/**
 * Sammelt Erkennungen innerhalb eines Zeitfensters und liefert dann einen fusionierten Dart.
 *
 * Schutz gegen doppelt gezählte Darts (jede Kamera meldet einen Dart höchstens einmal):
 *  - Dieselbe Meldung zweimal (gleiche Kennung) → verworfen.
 *  - Späte Meldung: Kamera B meldet denselben Wurf erst, nachdem der Dart schon aus Kamera A gewertet wurde
 *    (z. B. iPhone über WLAN mit Verzögerung). Liegt ihr Erkennungszeitpunkt nah am gewerteten Dart und hat
 *    Kamera B zu diesem Dart noch nichts beigetragen, gehört sie zu diesem Dart – sie erzeugt KEINEN neuen.
 *    Weicht ihr Ort stark ab, wird das gemeldet (onLate mit agrees=false), aber nicht geraten.
 *  - Veraltete Meldung (Erkennung liegt länger als staleMs zurück, z. B. nach Verbindungsabbruch) → verworfen.
 * Zeiten: detectedAt in der Uhr der Kamera, umgerechnet mit clockOffset(camId) (Kamera minus Hauptgerät;
 * null = unbekannt → Ankunftszeit benutzen).
 */
export class FusionCollector {
  /**
   * Späte Meldung = dieselbe Landung, wenn die Kamera den Dart noch nicht gemeldet hat und
   *  - höchstens `sameThrowMs` nach ihm erkannt wurde (zwei Würfe so kurz hintereinander gibt es nicht), oder
   *  - höchstens `samePlaceMs` danach UND an derselben Stelle (≤ `sameDartMm`) – sonst ist es ein neuer, schneller Wurf,
   *  - bei noch unbekannter Kamerauhr (nur Ankunftszeit bekannt): höchstens `samePlaceMs` danach.
   */
  constructor({ windowMs = 900, expectedCams = () => 1, onResult, onLate = () => {}, onDrop = () => {}, now = () => Date.now(), clockOffset = () => 0, sameThrowMs = 700, samePlaceMs = 1500, sameDartMm = 30, staleMs = 6000 }) {
    this.windowMs = windowMs;
    this.expectedCams = expectedCams;
    this.onResult = onResult;
    this.onLate = onLate;
    this.onDrop = onDrop;
    this.now = now;
    this.clockOffset = clockOffset;
    this.sameThrowMs = sameThrowMs;
    this.samePlaceMs = samePlaceMs;
    this.sameDartMm = sameDartMm;
    this.staleMs = staleMs;
    this.buffer = [];
    this.timer = null;
    this.seen = new Set();   // camId|Kennung bereits verarbeiteter Meldungen
    this.recent = [];        // zuletzt gewertete Darts: { t, cams:Set, point }
  }

  /** Ist die Uhr dieser Meldung bekannt (Erkennungszeit + abgeglichene Kamerauhr)? */
  clockKnown(det) { return Number.isFinite(det.detectedAt) && Number.isFinite(this.clockOffset(det.camId)); }

  /** Erkennungszeitpunkt in der Zeit des Hauptgeräts (oder Ankunftszeit, wenn die Uhr unbekannt ist). */
  timeOf(det, arrival) {
    return this.clockKnown(det) ? det.detectedAt - this.clockOffset(det.camId) : arrival;
  }

  /** Gehört diese Meldung zu einem schon gewerteten Dart (verspätet angekommen)? */
  lateMatch(det, t) {
    const known = this.clockKnown(det);
    return this.recent.find((r) => {
      if (r.cams.has(det.camId)) return false; // diese Kamera hat ihn schon gemeldet → das hier ist ein neuer Dart
      const dt = Math.abs(t - r.t);
      if (dt > this.samePlaceMs) return false;
      const near = !!det.tip && !!r.point && dist(det.tip, r.point) <= this.sameDartMm;
      return dt <= this.sameThrowMs || near || !known;
    });
  }

  /** @returns {'duplicate'|'stale'|'late'|'queued'|'flushed'} was mit der Meldung passiert ist */
  add(det) {
    const arrival = this.now();
    if (det.id != null) {
      const key = `${det.camId}|${det.id}`;
      if (this.seen.has(key)) { this.onDrop(det, 'duplicate'); return 'duplicate'; }
      this.seen.add(key);
      if (this.seen.size > 500) this.seen.delete(this.seen.values().next().value);
    }
    const t = this.timeOf(det, arrival);
    if (arrival - t > this.staleMs) { this.onDrop(det, 'stale'); return 'stale'; }
    this.recent = this.recent.filter((r) => arrival - r.t < 10000);
    const same = this.lateMatch(det, t);
    if (same) {
      same.cams.add(det.camId);
      const agrees = !det.tip || !same.point || dist(det.tip, same.point) <= this.sameDartMm;
      this.onLate(det, { agrees, point: same.point });
      return 'late';
    }
    // Zweite Erkennung derselben Kamera im Fenster = neuer Dart → erst den alten ausgeben
    if (this.buffer.some((d) => d.camId === det.camId)) this.flush();
    this.buffer.push({ ...det, _t: t });
    const uniq = new Set(this.buffer.map((d) => d.camId)).size;
    if (uniq >= this.expectedCams()) { this.flush(); return 'flushed'; }
    if (!this.timer) this.timer = setTimeout(() => this.flush(), this.windowMs);
    return 'queued';
  }

  /** Liegt noch eine Meldung im Fenster (Dart noch nicht ausgegeben)? */
  pending() { return this.buffer.length > 0; }

  flush() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (!this.buffer.length) return;
    const dets = this.buffer.map(({ _t, ...d }) => d);
    const t = Math.min(...this.buffer.map((d) => d._t));
    this.buffer = [];
    const res = fuseDetections(dets);
    if (res) {
      this.recent.push({ t, cams: new Set(dets.map((d) => d.camId)), point: res.point });
      if (this.recent.length > 12) this.recent.shift();
      this.onResult({ ...res, detectedAt: t }, dets); // detectedAt: frühester Erkennungszeitpunkt (Zeit des Hauptgeräts)
    }
  }

  clear() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.buffer = [];
  }
}
