// Messmodus: protokolliert jeden Dart (Vorhersage, Konfidenz, Ergebnis nach Prüfung durch den Spieler)
// und berechnet die Kennzahlen aus docs/TESTPLAN.md. Nur lokal gespeichert, Export als JSON.

import { WIRE_RULES, wireMargin } from './fusion.js';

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
      margin: Number.isFinite(info.margin) ? +info.margin.toFixed(2) : null, // Abstand zum nächsten Draht (mm)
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
    if (r.kind === 'missed') { // eigener Nachtrag vertippt: Es bleibt ein nicht erkannter Dart, nur mit anderem Feld – oder gar keiner
      if (segment.score === 0) { this.drop(rid); return; }
      r.final = { name: segment.name, point: point ? round2(point) : null };
      this.persist();
      return;
    }
    r.outcome = segment.name === r.predicted.name ? 'confirmed' : segment.name === 'Miss' ? 'removed' : 'corrected';
    r.final = { name: segment.name, point: point ? round2(point) : null };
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

  /** Dart wurde zurückgenommen: erkannt = Fehlalarm; von Hand nachgetragen = vertippt, zählt dann gar nicht. */
  deleted(rid) {
    const r = this.index.get(rid);
    if (!r) return;
    if (r.kind === 'missed') { this.drop(rid); return; }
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

  drop(rid) {
    this.records = this.records.filter((r) => r.rid !== rid);
    this.index.delete(rid);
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

  /** Was wäre mit lockerer Drahtregel passiert? Siehe wireRuleReport(). */
  wireReport() { return wireRuleReport(this.records); }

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

// Mindestmengen, bevor eine lockerere Drahtregel empfohlen wird: Unter den Darts, die mit der Regel
// automatisch gezählt würden, und unter denen, die nur durch die lockerere Regel dazukämen, darf kein
// einziger falsch sein. Bei 0 Fehlern unter n Darts liegt die wahre Fehlerquote mit 95 % Sicherheit unter 3/n.
export const WIRE_MIN_DARTS = 150;
export const WIRE_MIN_NEW = 30;

/**
 * Spielt die gemessenen Darts mit jeder Drahtregel durch. Gezählt werden nur Darts mit bekanntem
 * richtigem Feld: automatisch gewertet und nicht korrigiert, oder vom Spieler bestätigt/eingetragen.
 * @returns {{rules: {id,name,text,darts,auto,autoPct,wrong,neu,neuFalsch,ok}[], recommend: string, why: string, darts: number}}
 */
export function wireRuleReport(recs) {
  const known = recs.filter((r) => r.kind === 'detected' && Number.isFinite(r.margin) && Number.isFinite(r.errMm)
    && ['ok', 'confirmed', 'corrected'].includes(r.outcome));
  const blocked = (r) => (r.reasons || []).some((x) => x !== 'nahe am Draht');
  const autoUnder = (r, rule) => !blocked(r) && r.margin >= wireMargin(r.errMm, rule);
  const wrong = (r) => r.final?.name && r.predicted?.name && r.final.name !== r.predicted.name;
  const strict = WIRE_RULES.streng;
  const rules = Object.values(WIRE_RULES).map((rule) => {
    const auto = known.filter((r) => autoUnder(r, rule));
    const neu = auto.filter((r) => !autoUnder(r, strict));
    const res = {
      id: rule.id, name: rule.name, text: rule.text, darts: known.length,
      auto: auto.length, autoPct: pct(auto.length, known.length),
      wrong: auto.filter(wrong).length, neu: neu.length, neuFalsch: neu.filter(wrong).length,
    };
    res.ok = rule === strict || (res.auto >= WIRE_MIN_DARTS && res.wrong === 0 && res.neu >= WIRE_MIN_NEW && res.neuFalsch === 0);
    return res;
  });
  const okRules = rules.filter((r) => r.ok);
  const best = okRules[okRules.length - 1];
  let why;
  if (known.length < WIRE_MIN_DARTS) why = `Noch zu wenige geprüfte Darts (${known.length} von mindestens ${WIRE_MIN_DARTS}). Bis dahin bleibt „streng“.`;
  else if (best.id === 'streng') {
    const bad = rules.find((r) => r.id !== 'streng' && (r.wrong || r.neuFalsch));
    why = bad ? `Mit „${bad.name}“ wären ${bad.wrong} Darts falsch gezählt worden – „streng“ bleibt.` : `Zu wenige Darts nahe am Draht, um eine lockerere Regel sicher zu prüfen (mindestens ${WIRE_MIN_NEW} nötig).`;
  } else {
    const r = rules.find((x) => x.id === best.id);
    why = `Mit „${r.name}“ wären ${r.autoPct} % automatisch gezählt worden, davon 0 falsch (${r.neu} Darts zusätzlich, alle richtig).`;
  }
  return { rules, recommend: best.id, why, darts: known.length };
}
