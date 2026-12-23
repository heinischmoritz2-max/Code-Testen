// Ziel-Plattformen für die Punkte („Adapter“). Der Spielkern (Erkennung + Wertung) kennt keine
// externe App – Adapter sind reine Ausgänge und können ausgetauscht werden.
//
//  • InternalScoringAdapter   – DartKamms eigener Zähler (immer aktiv)
//  • DartKammApiAdapter       – eigene, dokumentierte Schnittstelle (WebSocket/Bridge, docs/API.md):
//                               gilt nur dann als übertragen, wenn der Empfänger die Annahme bestätigt
//  • DartCounterAdapter       – KEINE offizielle Schnittstelle bekannt → überträgt nichts, meldet das ehrlich
//  • DartsScorer180Adapter    – dito
//
// Nie wird ein Erfolg vorgetäuscht: „Punkteübertragung erfolgreich“ erscheint nur nach einer
// Bestätigung („ack“) des Empfängers mit status „accepted“.

export const TARGETS = [
  { id: 'internal', name: 'Nur DartKamm (eigener Zähler)' },
  { id: 'dartkamm_api', name: 'DartKamm-Schnittstelle (eigene oder erlaubte Programme)' },
  { id: 'dartcounter', name: 'DartCounter' },
  { id: 'dartsscorer180', name: 'Darts Scorer 180' },
];

/** Status: state = 'ok' | 'warn' | 'error' | 'off' | 'unavailable', text = deutsche Anzeige */
const st = (state, text, detail = '') => ({ state, text, detail });

export class InternalScoringAdapter {
  constructor() { this.id = 'internal'; this.name = 'DartKamm'; }
  status() { return st('off', 'Keine externe App – DartKamm zählt selbst', 'Die Punkte werden in DartKamm berechnet und gezählt. Unter „Schnittstelle“ lässt sich ein Ziel wählen.'); }
  /** Interne Wertung: angenommen, sobald der Spielkern die Aufnahme verbucht hat. */
  submitTurn() { return { accepted: true }; }
}

/** Ziel ohne offizielle Schnittstelle: überträgt nichts und sagt das deutlich. Kein Schein-Erfolg. */
class UnavailableAdapter {
  constructor(id, name, reason) { this.id = id; this.name = name; this.reason = reason; }
  status() { return st('unavailable', `${this.name}: keine offizielle Schnittstelle – keine automatische Übertragung`, this.reason); }
  submitTurn() { return { accepted: false, reason: `${this.name}: keine offizielle Schnittstelle` }; }
}

export class DartCounterAdapter extends UnavailableAdapter {
  constructor() {
    super('dartcounter', 'DartCounter', 'DartCounter bietet nach unserer Recherche (Stand 29.11.2026) keine öffentliche Schnittstelle, über die andere Programme Punkte in ein laufendes Spiel eintragen dürfen. Automatische Auswertung gibt es dort nur für fest eingebaute Partner-Hardware (Target Omni). Eine Übertragung wäre nur mit einer offiziellen Schnittstelle oder ausdrücklicher Erlaubnis von DartCounter zulässig.');
  }
}

export class DartsScorer180Adapter extends UnavailableAdapter {
  constructor() {
    super('dartsscorer180', 'Darts Scorer 180', 'Für Darts Scorer 180 wurde keine öffentliche Schnittstelle gefunden (Stand 29.11.2026). Laut Suchergebnissen zu den Nutzungsbedingungen kann der Anbieter Integrationen für Auto-Scoring-Systeme anbieten, verbietet aber unbefugten Zugriff auf Schnittstellen und Server. Ohne offizielle Integration überträgt DartKamm nichts.');
  }
}

/**
 * Eigene Schnittstelle mit Bestätigung, Wiederholung, Spiel-Verknüpfung und Abgleich.
 * transport: { send(type, payload) → msg mit eventId, resend(msg), configured(): bool, connected(): bool }
 * getState: () → { matchId, players: [{name, score}] } – aktueller interner Stand, laufende Aufnahme mitgezählt
 * getSettled: () → dasselbe ohne die laufende, noch nicht gewertete Aufnahme: das, was ein Empfänger kennen kann
 */
export class DartKammApiAdapter {
  constructor({ transport, getState = () => null, getSettled = getState, timers = globalThis, now = () => Date.now(), ackTimeoutMs = 4000, retryDelaysMs = [3000, 8000, 15000], log = () => {}, onChange = () => {} }) {
    this.id = 'dartkamm_api';
    this.name = 'DartKamm-Schnittstelle';
    Object.assign(this, { transport, getState, getSettled, timers, now, ackTimeoutMs, retryDelaysMs, log, onChange });
    this.deliveries = new Map(); // eventId → { msg, attempts, state, reason, timer }
    this.linkedMatch = null;     // vom Empfänger bestätigtes Spiel
    this.receiverSeen = false;   // hat je ein Empfänger bestätigt?
    this.conflict = null;        // { text, matchId, at }
    this.held = [];              // während eines Konflikts zurückgehaltene Aufnahmen
    this.last = null;            // letzte Zustellung (für die Statusanzeige)
  }

  /** Aufnahme übertragen. Während eines ungeklärten Konflikts wird nicht weiter gesendet. */
  submitTurn(payload) {
    this.dropOldConflict();
    if (this.conflict) { this.held.push(payload); this.onChange(); return { accepted: false, held: true, reason: 'Abweichung ungeklärt – Übertragung angehalten' }; }
    const msg = this.transport.send('turn_completed', payload);
    if (!msg?.eventId) return { accepted: false, reason: 'nicht gesendet' };
    const d = { msg, attempts: 1, state: 'pending', reason: '', sentAt: this.now() };
    this.deliveries.set(msg.eventId, d);
    this.last = d;
    this.armRetry(d);
    this.trim();
    this.onChange();
    return { accepted: false, pending: true, eventId: msg.eventId };
  }

  /** Eine Abweichung aus einem früheren Spiel ist erledigt – ihre zurückgehaltenen Aufnahmen gehören nicht ins neue. */
  dropOldConflict() {
    const id = this.getState()?.matchId;
    if (!this.conflict || !id || id === this.conflict.matchId) return;
    this.conflict = null;
    const n = this.held.splice(0).length;
    this.log(`Neues Spiel – Abweichung des vorigen verworfen${n ? ` (samt ${n} zurückgehaltenen Aufnahmen)` : ''}`);
  }

  /** Ziel gewechselt: keine Wiederholungen mehr senden. */
  dispose() {
    for (const d of this.deliveries.values()) this.timers.clearTimeout(d.timer);
    this.deliveries.clear();
  }

  armRetry(d) {
    this.timers.clearTimeout(d.timer);
    const wait = d.attempts === 1 ? this.ackTimeoutMs : this.retryDelaysMs[d.attempts - 2];
    d.timer = this.timers.setTimeout(() => this.retry(d), wait);
  }

  /** Keine Bestätigung bekommen: dieselbe Nachricht (gleiche eventId) erneut senden – kontrolliert, begrenzt. */
  retry(d) {
    if (d.state !== 'pending') return;
    if (d.attempts > this.retryDelaysMs.length) {
      d.state = 'failed';
      d.reason = this.transport.connected() ? 'Empfänger hat nicht bestätigt' : 'Schnittstelle nicht verbunden';
      this.log(`Punkteübertragung fehlgeschlagen (${d.reason}) – Aufnahme ${d.msg.payload?.score ?? ''}`);
      this.onChange();
      return;
    }
    d.attempts++;
    this.transport.resend(d.msg, d.attempts);
    this.log(`Keine Bestätigung – Versuch ${d.attempts} (eventId ${d.msg.eventId.slice(0, 8)})`);
    this.armRetry(d);
    this.onChange();
  }

  /**
   * Bestätigung eines Empfängers: { eventId, status: 'accepted'|'rejected'|'entered', reason?, matchId? }
   *  accepted = vom Ziel angenommen · entered = eingetragen, aber das Ziel selbst bestätigt nicht
   *  rejected = abgelehnt (z. B. falsches Spiel)
   */
  onAck(a) {
    const d = this.deliveries.get(a?.eventId);
    if (!d) return false;
    this.receiverSeen = true;
    if (d.state !== 'pending' && d.state !== 'failed') return true; // Doppelte Bestätigung: nichts ändern
    this.timers.clearTimeout(d.timer);
    const internalMatch = d.msg.matchId;
    if (a.matchId && internalMatch && a.matchId !== internalMatch) {
      d.state = 'rejected'; d.reason = 'Empfänger ist mit einem anderen Spiel verbunden';
    } else if (a.status === 'accepted') { d.state = 'accepted'; this.linkedMatch = internalMatch || this.linkedMatch; }
    else if (a.status === 'entered') { d.state = 'entered'; }
    else { d.state = 'rejected'; d.reason = String(a.reason || 'abgelehnt').slice(0, 80); }
    if (d.state === 'rejected') this.log(`Punkteübertragung abgelehnt: ${d.reason}`);
    this.onChange();
    return true;
  }

  /** Empfänger verknüpft sich ausdrücklich mit einem Spiel (Schutz vor Punkten im falschen Spiel). */
  linkMatch(matchId) {
    const s = this.getState();
    if (!matchId || !s || matchId !== s.matchId) { this.log(`Spiel-Verknüpfung abgelehnt: ${matchId || '–'} ≠ ${s?.matchId || '–'}`); return false; }
    this.linkedMatch = matchId;
    this.receiverSeen = true;
    this.log('Empfänger mit dem laufenden Spiel verbunden');
    this.onChange();
    return true;
  }

  /**
   * Spielstand des Empfängers abgleichen: { matchId, players: [{name?, score}] }.
   * Abweichung → Konflikt anzeigen, Übertragung anhalten, bis der Spieler entscheidet.
   */
  onExternalState(ext) {
    const s = this.getSettled();
    if (!s || !ext || !Array.isArray(ext.players)) return null;
    this.dropOldConflict();
    // Eine Aufnahme ist noch unterwegs: Der Empfänger hat sie vielleicht nur noch nicht eingetragen
    if ([...this.deliveries.values()].some((d) => d.state === 'pending' && d.msg.matchId === s.matchId)) return null;
    const problems = this.compare(s, ext);
    // Zählt der Empfänger die laufende Aufnahme schon Dart für Dart mit, ist das auch richtig
    if (!problems.length || !this.compare(this.getState(), ext).length) { this.receiverSeen = true; return null; }
    this.conflict = { text: problems.join(' · '), matchId: s.matchId, at: this.now() };
    this.log(`Abweichung erkannt: ${this.conflict.text} – Übertragung angehalten`);
    this.onChange();
    return this.conflict;
  }

  /** Unterschiede zwischen DartKamm (s) und Empfänger (ext) als Liste von Texten, leer = gleich. */
  compare(s, ext) {
    const problems = [];
    if (ext.matchId && ext.matchId !== s.matchId) problems.push('anderes Spiel');
    if (ext.players.length !== s.players.length) return [...problems, `Spielerzahl ${s.players.length} ≠ ${ext.players.length}`];
    const byName = ext.players.every((p) => typeof p?.name === 'string');
    s.players.forEach((p, i) => {
      const q = byName ? ext.players.find((x) => x.name.trim().toLowerCase() === p.name.trim().toLowerCase()) : ext.players[i];
      if (!q) problems.push(`${p.name} fehlt beim Empfänger (andere Spielerreihenfolge oder Namen?)`);
      else if (Number(q.score) !== Number(p.score)) problems.push(`${p.name}: DartKamm ${p.score}, Empfänger ${q.score}`);
    });
    return problems;
  }

  /**
   * Konflikt nachvollziehbar auflösen:
   *  'resend'  – DartKamm-Stand vollständig erneut senden (Ereignis score_resync). Er enthält die zurückgehaltenen
   *              Aufnahmen schon – sie noch einmal einzeln zu senden, würde sie beim Empfänger doppelt zählen
   *  'accept'  – Spieler hat geprüft und bestätigt, dass DartKamm stimmt; zurückgehaltene Aufnahmen senden
   */
  resolve(how) {
    this.dropOldConflict();
    if (!this.conflict) return false;
    const c = this.conflict;
    this.conflict = null;
    const held = this.held.splice(0);
    if (how === 'resend') this.transport.send('score_resync', { reason: c.text, state: this.getSettled() });
    this.log(`Abweichung aufgelöst (${how === 'resend' ? 'DartKamm-Stand erneut gesendet' : 'vom Spieler geprüft'}): ${c.text}`);
    if (how !== 'resend') for (const p of held) this.submitTurn(p);
    this.onChange();
    return true;
  }

  trim() {
    if (this.deliveries.size <= 200) return;
    for (const [k, d] of this.deliveries) { if (d.state !== 'pending') this.deliveries.delete(k); if (this.deliveries.size <= 150) break; }
  }

  status() {
    this.dropOldConflict();
    if (!this.transport.configured()) return st('off', 'Keine Schnittstelle eingerichtet', 'WebSocket-Adresse unter „Schnittstelle“ eintragen (z. B. die DartKamm-Bridge).');
    if (this.conflict) return st('error', 'Abweichung beim Spielstand – bitte prüfen', this.conflict.text);
    if (!this.transport.connected()) return st('error', 'Schnittstelle nicht verbunden', 'Neuer Versuch läuft automatisch.');
    const s = this.getState();
    // Nur Zustellungen des LAUFENDEN Spiels zählen – nach einem neuen Spiel gilt nichts Altes als Erfolg
    const d = this.last && (!s || !this.last.msg.matchId || this.last.msg.matchId === s.matchId) ? this.last : null;
    const linked = this.linkedMatch && s && this.linkedMatch === s.matchId;
    if (!d) return linked ? st('warn', 'Verbunden – noch keine Aufnahme übertragen') : st('warn', 'Bitte Spiel verbinden', 'Das empfangende Programm muss das laufende Spiel bestätigen (linkMatch) oder die erste Aufnahme annehmen.');
    if (d.state === 'accepted') return st('ok', 'Punkteübertragung erfolgreich', 'Der Empfänger hat die letzte Aufnahme angenommen.');
    if (d.state === 'entered') return st('warn', 'Eingetragen – Ziel-App bestätigt nicht', 'Der Empfänger hat die Punkte eingetragen, kann aber nicht prüfen, ob die Ziel-App sie angenommen hat.');
    if (d.state === 'pending') return st('warn', d.attempts > 1 ? `Warte auf Bestätigung (Versuch ${d.attempts})` : 'Warte auf Bestätigung …');
    return st('error', 'Punkteübertragung fehlgeschlagen', d.reason);
  }
}

/** Passender Adapter zur Auswahl (Ziel-Plattform). */
export function adapterFor(target, deps) {
  if (target === 'dartkamm_api') return new DartKammApiAdapter(deps);
  if (target === 'dartcounter') return new DartCounterAdapter();
  if (target === 'dartsscorer180') return new DartsScorer180Adapter();
  return new InternalScoringAdapter();
}
