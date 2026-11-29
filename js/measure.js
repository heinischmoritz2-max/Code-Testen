// Messmodus: protokolliert jeden Dart (Vorhersage, Konfidenz, Ergebnis nach Prüfung durch den Spieler)
// und berechnet die Kennzahlen aus docs/TESTPLAN.md. Nur lokal gespeichert, Export als JSON.

const MAX_RECORDS = 3000;

function median(arr) {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
const pct = (a, b) => (b ? +((a / b) * 100).toFixed(1) : null);
const round = (v, d = 1) => (v === null ? null : +v.toFixed(d));

export class MeasureLog {
  /** @param {{load:()=>any, save:(data:any)=>void}} [storage] */
  constructor(storage) {
    this.storage = storage;
    const data = storage?.load() || {};
    this.records = data.records || [];
    this.active = !!data.active;
    this.label = data.label || '';
    this.index = new Map(this.records.map((r) => [r.rid, r]));
  }

  persist() {
    if (this.records.length > MAX_RECORDS) {
      this.records.splice(0, this.records.length - MAX_RECORDS);
      this.index = new Map(this.records.map((r) => [r.rid, r]));
    }
    this.storage?.save({ records: this.records, active: this.active, label: this.label });
  }

  setActive(on, label) {
    this.active = on;
    if (label !== undefined) this.label = label;
    this.persist();
  }

  /** Kamera hat einen Dart erkannt (nach Fusion). */
  detection(rid, info) {
    if (!this.active) return;
    const r = {
      rid,
      t: new Date().toISOString(),
      label: this.label,
      kind: 'detected',
      cams: info.cams?.length || 1,
      setup: Number.isInteger(info.setup) && info.setup > 0 ? info.setup : undefined, // aufgestellte (kalibrierte) Kameras
      method: info.method,
      refined: !!info.refined,
      predicted: { name: info.segment.name, point: round2(info.point) },
      confidence: round(info.confidence, 3),
      errMm: info.errMm ?? null,
      uncertain: !!info.uncertain,
      reasons: info.reasons || [],
      latencyMs: Number.isFinite(info.latencyMs) ? Math.round(info.latencyMs) : null,
      outcome: info.uncertain ? 'unconfirmed' : 'ok',
      final: { name: info.segment.name, point: null },
    };
    this.records.push(r);
    this.index.set(rid, r);
    this.persist();
  }

  /** Spieler hat einen Dart korrigiert. point = angetippte Stelle (mm), falls auf der Scheibe getippt. */
  correction(rid, segment, point) {
    const r = this.index.get(rid);
    if (!r) return;
    r.outcome = segment.name === r.predicted.name ? 'confirmed' : 'corrected';
    r.final = { name: segment.name, point: point ? round2(point) : null };
    if (segment.score === 0 && segment.name === 'Miss') r.outcome = 'removed';
    this.persist();
  }

  confirm(rid) {
    const r = this.index.get(rid);
    if (!r) return;
    if (r.outcome === 'unconfirmed' || r.outcome === 'ok') r.outcome = 'confirmed';
    this.persist();
  }

  /** Dart steckte kurz und fiel heraus – kein Erkennungsfehler, wird getrennt gezählt. */
  bounced(rid) {
    const r = this.index.get(rid);
    if (!r) return;
    r.outcome = 'bounced';
    r.final = { name: 'Miss', point: null };
    this.persist();
  }

  /** Erkannter Dart wurde zurückgenommen (Fehlalarm). */
  deleted(rid) {
    const r = this.index.get(rid);
    if (!r) return;
    r.outcome = 'deleted';
    this.persist();
  }

  /** Dart musste von Hand nachgetragen werden, obwohl Kameras liefen (= nicht erkannt). */
  missed(rid, segment, point, cams) {
    if (!this.active || segment.score === 0) return;
    const r = {
      rid, t: new Date().toISOString(), label: this.label, kind: 'missed', cams, setup: cams,
      final: { name: segment.name, point: point ? round2(point) : null }, outcome: 'missed',
    };
    this.records.push(r);
    this.index.set(rid, r);
    this.persist();
  }

  clear() {
    this.records = [];
    this.index.clear();
    this.persist();
  }

  /**
   * Kennzahlen gesamt und getrennt nach Anzahl aufgestellter Kameras (1–6 …), damit sich
   * Aufstellungen vergleichen lassen. Ältere Einträge ohne diese Angabe zählen nach den beteiligten Kameras.
   */
  stats() {
    const out = { gesamt: computeStats(this.records) };
    const setupOf = (r) => r.setup ?? r.cams ?? 1;
    const counts = [...new Set(this.records.map(setupOf))].sort((a, b) => a - b);
    for (const n of counts) out[`${n} Kamera${n === 1 ? '' : 's'}`] = computeStats(this.records.filter((r) => setupOf(r) === n));
    return out;
  }

  exportJSON() {
    return JSON.stringify({
      app: 'DartKamm', format: 'messprotokoll-v1', exportedAt: new Date().toISOString(),
      userAgent: globalThis.navigator?.userAgent || '', stats: this.stats(), records: this.records,
    }, null, 2);
  }
}

function round2(p) { return p ? { x: +p.x.toFixed(1), y: +p.y.toFixed(1) } : null; }

export function computeStats(recs) {
  const bounced = recs.filter((r) => r.outcome === 'bounced');
  const det = recs.filter((r) => r.kind === 'detected' && r.outcome !== 'bounced');
  const falsePos = det.filter((r) => r.outcome === 'deleted' || r.outcome === 'removed');
  const valid = det.filter((r) => !falsePos.includes(r));
  const missed = recs.filter((r) => r.kind === 'missed');
  const certain = valid.filter((r) => !r.uncertain);
  const certainWrong = certain.filter((r) => r.outcome === 'corrected');
  const uncertain = valid.filter((r) => r.uncertain);
  const uncertainRight = uncertain.filter((r) => r.outcome === 'confirmed');
  const tipErr = valid.filter((r) => r.outcome === 'corrected' && r.final.point && r.predicted.point)
    .map((r) => Math.hypot(r.final.point.x - r.predicted.point.x, r.final.point.y - r.predicted.point.y));
  const lat = valid.map((r) => r.latencyMs).filter((v) => Number.isFinite(v) && v >= 0 && v < 10000);
  return {
    darts: valid.length + missed.length,
    erkannt: valid.length,
    nichtErkannt: missed.length,
    fehlalarme: falsePos.length,
    abpraller: bounced.length,
    erkennungsrate: pct(valid.length, valid.length + missed.length),
    sicherGewertet: certain.length,
    feldgenauigkeitSicher: pct(certain.length - certainWrong.length, certain.length),
    falschSicher: certainWrong.length,
    unsicherQuote: pct(uncertain.length, valid.length),
    unsicherAberRichtig: pct(uncertainRight.length, uncertain.length),
    feldgenauigkeitGesamt: pct(valid.filter((r) => r.outcome !== 'corrected').length, valid.length),
    medianSpitzenfehlerMm: round(median(tipErr)),
    medianLatenzMs: lat.length ? Math.round(median(lat)) : null,
  };
}
