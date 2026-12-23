// Gemeinsame Grundlage aller Ziele: geordnete Warteschlange, Korrekturen und Rücknahmen, Neustart, Konflikt.
//
// Regeln, die für jedes Ziel gelten:
//  • Die Reihenfolge bleibt erhalten. Es geht immer nur EIN Auftrag hinaus; der nächste erst, wenn dieser erledigt ist.
//  • Jede Aufnahme hat eine feste Kennung (turnId). Dieselbe Aufnahme steht nie zweimal in der Schlange.
//  • Noch nicht übertragene Aufnahmen werden bei einer Korrektur ersetzt, übertragene als Korrektur nachgereicht.
//  • Bei einer Abweichung (Konflikt) wird nichts weiter übertragen, bis der Spieler entschieden hat.
//  • Ein Ziel kann das Spiel nie anhalten: Fehler bleiben hier, DartKamm zählt weiter.

/** Status für die Anzeige: state = 'ok' | 'warn' | 'error' | 'off', text = deutsche Kurzform */
export const st = (state, text, detail = '') => ({ state, text, detail });

const MAX_DONE = 60;
const MAX_QUEUE = 300; // z. B. Ziel eingeschaltet, aber nie erreichbar – der Speicher darf nicht volllaufen
const STATES = ['held', 'queued', 'sent', 'failed', 'rejected'];

/** Was in die andere App gehört: bei „überworfen“ zählt die Aufnahme 0. */
export const points = (p) => (p.bust ? 0 : p.score);
/** Gleicher Wert? (Punkte, überworfen, Checkout) – einzelne Felder sind für den Spielstand unerheblich. */
export const sameValue = (a, b) => !!a && !!b && points(a) === points(b) && !!a.bust === !!b.bust && !!a.checkout === !!b.checkout && a.remaining === b.remaining;

/** Kurzer Text zu einem Auftrag, z. B. „Anna: 85 → 60“ */
export function describe(e) {
  const val = (p) => (p.bust ? 'überworfen' : `${p.score}${p.checkout ? ' (Checkout)' : ''}`);
  const who = e.payload.player?.name ? `${e.payload.player.name}: ` : '';
  if (e.kind === 'revoke') return `${who}${val(e.prev)} zurückgenommen`;
  if (e.kind === 'correct') return `${who}${val(e.prev)} → ${val(e.payload)} geändert`;
  return `${who}${val(e.payload)}`;
}

export class ScoreAdapter {
  /**
   * target: Eintrag aus TARGETS · deps:
   *  getConfig() → geprüfte Einstellungen (config.js) · getState()/getSettled() → { matchId, players:[{name,score}], … }
   *  log({kind,text,…}) · onChange() · timers/now für Tests austauschbar
   */
  constructor(target, { getConfig, getState = () => null, getSettled = getState, log = () => {}, onChange = () => {}, timers = globalThis, now = () => Date.now() }) {
    Object.assign(this, { id: target.id, name: target.name, kind: target.kind, getConfig, getState, getSettled, log, onChange, timers, now });
    this.queue = [];        // offene Aufträge, ältester zuerst
    this.done = new Map();  // turnId → zuletzt übertragener Inhalt (das, was die andere Seite kennt)
    this.conflict = null;   // { text, … } solange der Spieler nicht entschieden hat
    this.matchId = null;
    this.last = null;       // zuletzt erledigter Auftrag { text, state, at, matchId, remaining, player }
    this.lastAck = null;    // letzte Bestätigung { text, at }
    this.disposed = false;
  }

  get cfg() { return this.getConfig(); }
  get head() { return this.queue[0] || null; }

  note(kind, text, e = null) {
    this.log({ kind, target: this.id, text, turnId: e?.turnId, eventId: e?.msg?.eventId, attempt: e?.attempts || undefined });
  }

  // ------------------------------------------------------------------ Aufträge

  /**
   * Noch änderbarer Auftrag zu dieser Aufnahme: nie gesendet oder ausdrücklich abgelehnt. Alles, was schon einmal
   * hinausging (msg), kann angekommen sein – auch wenn es nach einem Abbruch oder Neustart wieder wartet.
   */
  editable(turnId) { return this.queue.filter((e) => e.turnId === turnId && (!e.msg || e.state === 'rejected')).at(-1); }

  /** Den Inhalt, den die andere Seite zu dieser Aufnahme kennt (oder bekommen haben könnte). */
  known(turnId) {
    const flying = this.queue.filter((e) => e.turnId === turnId && e.msg && e.state !== 'rejected').at(-1);
    if (flying) return flying.kind === 'revoke' ? null : flying.payload;
    return this.done.get(turnId) || null;
  }

  /** Gewertete Aufnahme übernehmen (neu oder geändert). @returns {boolean} ob ein Auftrag entstanden oder geändert ist */
  submitTurn(payload) {
    if (this.disposed) return false;
    this.startMatch(payload.matchId);
    const { turnId } = payload;
    const open = this.editable(turnId);
    const known = this.known(turnId);
    if (open) {
      if (open.kind !== 'turn' && sameValue(open.prev, payload)) { // zurück auf den Wert, der dort schon steht
        this.drop(open, 'Änderung zurückgenommen – dort steht der Wert schon');
        return true;
      }
      Object.assign(open, { payload, kind: known ? 'correct' : 'turn', prev: known });
      this.reset(open);
      this.admit(open);
      this.note('queued', `ersetzt: ${describe(open)}`, open);
    } else {
      if (sameValue(known, payload)) return false; // schon übertragen, z. B. nach einem Neustart noch einmal gewertet
      this.push({ kind: known ? 'correct' : 'turn', turnId, matchId: payload.matchId, payload, prev: known });
    }
    this.changed();
    return true;
  }

  /** Eine gewertete Aufnahme wurde zurückgenommen („Rückgängig“ über die Aufnahme hinaus). */
  revokeTurn(turnId) {
    if (this.disposed) return false;
    const open = this.editable(turnId);
    const known = this.known(turnId);
    if (!open && !known) return false;
    if (open && !known) this.drop(open, `nicht mehr nötig: ${describe(open)}`); // dort nie angekommen
    else if (open) { Object.assign(open, { kind: 'revoke', payload: known, prev: known }); this.reset(open); this.admit(open); this.note('queued', describe(open), open); }
    else this.push({ kind: 'revoke', turnId, matchId: known.matchId, payload: known, prev: known });
    this.changed();
    return true;
  }

  push(e) {
    const entry = { ...e, state: 'queued', attempts: 0, tries: 0, reason: '', at: this.now(), msg: null };
    this.admit(entry);
    this.queue.push(entry);
    if (this.queue.length > MAX_QUEUE) { this.note('error', `Zu viele offene Aufnahmen – verworfen: ${describe(this.head)}`, this.head); this.queue.shift(); }
    this.note('queued', `${describe(entry)}${entry.state === 'held' ? ` – ${entry.reason}` : ''}`, entry);
    return entry;
  }

  reset(e) { this.timers.clearTimeout(e.timer); Object.assign(e, { state: 'queued', attempts: 0, tries: 0, reason: '', msg: null, timer: null }); }

  /** Braucht der Auftrag erst eine Freigabe? Grundfall: nein. */
  admit() {}

  drop(e, why) {
    this.timers.clearTimeout(e.timer);
    this.queue = this.queue.filter((x) => x !== e);
    this.note('info', why, e);
  }

  /** Auftrag erledigt: state = 'accepted' | 'entered' | 'assumed' | 'manual' | 'resynced' | 'dry' */
  finish(e, state) {
    this.timers.clearTimeout(e.timer);
    this.queue = this.queue.filter((x) => x !== e);
    if (state !== 'dry') {
      this.done.delete(e.turnId);
      if (e.kind !== 'revoke') this.done.set(e.turnId, e.payload);
      while (this.done.size > MAX_DONE) this.done.delete(this.done.keys().next().value);
    }
    this.last = { text: describe(e), state, at: this.now(), matchId: e.matchId, player: e.payload.player?.name ?? null, remaining: e.kind === 'revoke' ? e.payload.startScore : e.payload.remaining };
    if (state === 'accepted' || state === 'entered') this.lastAck = { text: describe(e), at: this.now() };
  }

  /** Blockierten ersten Auftrag als „von Hand erledigt“ abhaken und weitermachen. */
  skipHead() {
    const e = this.head;
    if (!e || e.state === 'sent') return false;
    this.note('resolved', `von Hand erledigt: ${describe(e)}`, e);
    this.finish(e, 'manual');
    this.changed();
    return true;
  }

  // ------------------------------------------------------------------ Spielwechsel, Speichern, Aufräumen

  /** Neues Spiel: Eine alte Abweichung ist erledigt, alte Aufnahmen dürfen nie im neuen Spiel landen. */
  startMatch(matchId) {
    if (!matchId || matchId === this.matchId) return;
    const first = this.matchId === null;
    this.matchId = matchId;
    if (first) return;
    const old = this.queue.filter((e) => e.matchId !== matchId && !this.keepsAcrossMatches(e));
    for (const e of old) this.drop(e, `Neues Spiel – offen geblieben: ${describe(e)}`);
    if (this.conflict) { this.conflict = null; this.note('info', 'Neues Spiel – Abweichung des vorigen verworfen'); }
    for (const [k, p] of this.done) if (p.matchId !== matchId) this.done.delete(k);
    this.changed();
  }

  keepsAcrossMatches() { return false; }

  changed() { this.pump(); this.onChange(); }

  /** Nächsten Auftrag anstoßen – je nach Ziel. */
  pump() {}

  /** Verbindung da/weg – nur für Ziele mit eigener Verbindung. */
  onConnection() {}

  dispose() {
    this.disposed = true;
    for (const e of this.queue) this.timers.clearTimeout(e.timer);
  }

  toJSON() {
    return {
      matchId: this.matchId, conflict: this.conflict, last: this.last, lastAck: this.lastAck,
      queue: this.queue.map(({ timer: _, ...e }) => e), done: [...this.done],
    };
  }

  /** Nach einem Neustart: nur für dasselbe Spiel fortsetzen (Ausnahme: siehe keepsAcrossMatches). */
  restore(j, matchId) {
    if (!j || typeof j !== 'object') return false;
    const valid = (e) => e && typeof e === 'object' && e.turnId && e.payload && STATES.includes(e.state) && ['turn', 'correct', 'revoke'].includes(e.kind) && (e.kind === 'turn' || e.prev);
    const same = j.matchId === matchId;
    this.matchId = matchId;
    this.queue = (Array.isArray(j.queue) ? j.queue : []).filter(valid)
      .filter((e) => e.matchId === matchId || this.keepsAcrossMatches(e))
      .map((e) => ({ ...e, tries: 0, timer: null, state: e.state === 'sent' ? 'queued' : e.state })); // ob es ankam, ist offen: gleiche eventId erneut senden
    if (same) {
      this.done = new Map((Array.isArray(j.done) ? j.done : []).filter((x) => Array.isArray(x) && x[1]));
      this.conflict = j.conflict || null;
      this.last = j.last || null;
      this.lastAck = j.lastAck || null;
    }
    if (this.queue.length) this.note('info', `Nach Neustart: ${this.queue.length} offene Aufnahme${this.queue.length === 1 ? '' : 'n'} übernommen`);
    this.changed();
    return true;
  }

  status() { return st('off', this.name); }
}
