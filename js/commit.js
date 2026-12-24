// Wertung mit Korrekturfenster.
//
// Ein Dart bzw. eine Aufnahme wird erst nach einer einstellbaren Wartezeit (Standard 5 s) an
// andere Apps als endgültig gemeldet („gewertet“). In dieser Zeit kann der Spieler korrigieren;
// jede Korrektur startet die Wartezeit neu. Die Funktion lässt sich abschalten (Wartezeit 0).
//
// Grundsatz: Eine Aufnahme mit einem nicht erkannten Dart wird NIE gewertet – weder automatisch
// noch über „Jetzt werten“. Erst muss der Spieler den Dart eintragen.
//
// Die Klasse kennt weder Spiel noch Oberfläche; sie bekommt „Sichten“ (views) und meldet Ereignisse.

/**
 * @typedef {object} TurnView
 * @property {string} key        eindeutig je Aufnahme (Spiel-ID + Aufnahmenummer)
 * @property {string} signature  ändert sich bei jeder Änderung der Aufnahme (Werte, Bust, …)
 * @property {boolean} complete  Aufnahme vollständig (3 Darts, Bust oder Checkout)
 * @property {boolean} hasUnknown mindestens ein nicht erkannter Dart
 * @property {boolean} mine      eigene Aufnahme (bei Online-Spielen: nicht die des Gegners)
 * @property {string[]} dartKeys Schlüssel der Darts dieser Aufnahme
 * @property {object} payload    Inhalt für das Ereignis turn_completed
 * @property {Array<[string, object]>} [extra] weitere Ereignisse nach der Wertung (Leg/Match gewonnen)
 */

export class CommitManager {
  constructor({ getDelayMs, emit, onCountdown = () => {}, onAdvance = () => {}, now = () => Date.now(), timers = globalThis }) {
    this.getDelayMs = getDelayMs;
    this.emit = emit;
    this.onCountdown = onCountdown;
    this.onAdvance = onAdvance;
    this.now = now;
    this.timers = timers;
    this.committed = new Map();   // Aufnahme-Schlüssel → zuletzt gewertete Signatur
    this.sentExtras = new Map();  // Aufnahme-Schlüssel → schon gemeldete Zusatz-Ereignisse (Leg, Satz, Spiel, Bust)
    this.countdown = null;        // {key, signature, deadline, totalMs, paused, timer}
    this.advance = false;         // nach der Wertung zur nächsten Aufnahme wechseln
    this.advanceKey = null;       // … aber nur für diese Aufnahme
    this.pendingDarts = new Map(); // Dart-Schlüssel → {timer, getPayload}
    this.confirmedDarts = new Set();
  }

  get delayMs() { return Math.max(0, Number(this.getDelayMs()) || 0); }

  // ------------------------------------------------------------------ Darts

  /** Neuer (oder neu bekannter) Dart-Wert: nach der Wartezeit dart_confirmed melden. */
  dartValue(key, getPayload) {
    this.clearDart(key);
    this.confirmedDarts.delete(key);
    if (!this.delayMs) { this.confirmDart(key, getPayload); return; }
    const timer = this.timers.setTimeout(() => this.confirmDart(key, getPayload), this.delayMs);
    this.pendingDarts.set(key, { timer, getPayload });
  }

  /** Dart wurde geändert. War er schon gemeldet, liefert die Methode true (Aufrufer meldet dart_corrected). */
  dartChanged(key, getPayload) {
    if (this.confirmedDarts.has(key)) return true;
    this.dartValue(key, getPayload);
    return false;
  }

  /** Dart hat keinen sicheren Wert mehr oder wurde entfernt. */
  dartRevoked(key) {
    this.clearDart(key);
    this.confirmedDarts.delete(key);
  }

  isDartConfirmed(key) { return this.confirmedDarts.has(key); }

  clearDart(key) {
    const p = this.pendingDarts.get(key);
    if (p) this.timers.clearTimeout(p.timer);
    this.pendingDarts.delete(key);
  }

  confirmDart(key, getPayload) {
    this.pendingDarts.delete(key);
    const payload = getPayload();
    if (!payload) return; // Dart existiert nicht mehr oder ist unbekannt
    this.confirmedDarts.add(key);
    this.emit('dart_confirmed', payload);
  }

  flushDarts(keys) {
    for (const k of keys) {
      const p = this.pendingDarts.get(k);
      if (!p) continue;
      this.timers.clearTimeout(p.timer);
      this.confirmDart(k, p.getPayload);
    }
  }

  // --------------------------------------------------------------- Aufnahme

  isCommitted(view) { return this.committed.get(view.key) === view.signature; }

  /**
   * Nach jeder Änderung aufrufen. Startet, verlängert oder beendet die Wartezeit.
   * @returns {'idle'|'unchanged'|'committed'|'started'|'restarted'|'running'|'cancelled'|'blocked'}
   */
  update(view) {
    // Ein „Weiter“-Wunsch aus einer anderen Aufnahme darf nie in diese übernommen werden
    if (this.advance && this.advanceKey !== view.key) this.advance = false;
    if (!view.mine) return 'idle';
    if (this.isCommitted(view)) { this.stopCountdown(view.key); return 'unchanged'; }
    if (view.hasUnknown) {
      const had = this.countdown?.key === view.key;
      this.stopCountdown(view.key);
      return had || this.advance ? 'blocked' : 'idle';
    }
    if (view.complete || this.advance) return this.startCountdown(view);
    if (this.countdown?.key === view.key) { this.stopCountdown(view.key); return 'cancelled'; }
    return 'idle';
  }

  /** Darts wurden gezogen: werten (ggf. nach Ablauf der Wartezeit) und dann weiter. */
  requestAdvance(view) {
    // Darts sind gezogen: merken. Sobald der Spieler den unbekannten Dart eingetragen hat,
    // läuft die Korrekturzeit und danach geht es weiter.
    if (view.hasUnknown) { this.advance = true; this.advanceKey = view.key; return 'blocked'; }
    if (this.isCommitted(view)) { this.advance = false; this.onAdvance(); return 'advanced'; }
    this.advance = true;
    this.advanceKey = view.key;
    if (this.countdown?.key === view.key && this.countdown.signature === view.signature) return 'running';
    return this.startCountdown(view);
  }

  /** Aufnahme ist wieder offen (Dart zurückgenommen oder korrigiert): nicht mehr von selbst weiterschalten. */
  dropAdvance() { this.advance = false; }

  startCountdown(view) {
    const restarted = this.countdown?.key === view.key;
    if (restarted && this.countdown.signature === view.signature) return 'running';
    this.stopCountdown();
    const ms = this.delayMs;
    if (!ms) { this.commit(view); return 'committed'; }
    const timer = this.timers.setTimeout(() => this.commit(this.latestView || view), ms);
    this.countdown = { key: view.key, signature: view.signature, deadline: this.now() + ms, totalMs: ms, paused: false, timer };
    this.latestView = view;
    this.onCountdown(this.countdownState());
    return restarted ? 'restarted' : 'started';
  }

  stopCountdown(key) {
    if (!this.countdown || (key && this.countdown.key !== key)) return;
    this.timers.clearTimeout(this.countdown.timer);
    this.countdown = null;
    this.onCountdown(null);
  }

  /** Wartezeit anhalten (z. B. um in Ruhe zu prüfen). Gewertet wird dann erst mit „Jetzt werten“. */
  pause() {
    if (!this.countdown || this.countdown.paused) return;
    this.timers.clearTimeout(this.countdown.timer);
    this.countdown.paused = true;
    this.onCountdown(this.countdownState());
  }

  /** Sofort werten („Jetzt werten“ bzw. „Weiter“). Nie mit unbekanntem Dart. */
  commitNow(view, { advance } = {}) {
    if (view.hasUnknown) return false;
    if (advance === false) this.advance = false;
    if (!this.isCommitted(view)) this.commit(view);
    else if (this.advance) { this.advance = false; this.onAdvance(); }
    return true;
  }

  /**
   * Läuft (oder ruht) gerade eine Wartezeit, jetzt werten – vor einem neuen Spiel oder einem Moduswechsel.
   * Sonst ginge die letzte Aufnahme samt Spielende verloren. @returns {boolean} ob gewertet wurde
   */
  flush() {
    if (!this.countdown || !this.latestView) return false;
    this.advance = false;
    this.commit(this.latestView);
    return true;
  }

  /** Aufnahme wurde verlassen (z. B. Gegner-Aufnahme im Online-Spiel): ohne Wartezeit werten. */
  turnLeft(view) {
    if (this.countdown?.key === view.key) this.stopCountdown(view.key);
    if (!view.hasUnknown && !this.isCommitted(view)) this.commit(view, { silentAdvance: true });
  }

  commit(view, { silentAdvance = false } = {}) {
    if (view.hasUnknown) return;
    this.stopCountdown();
    this.flushDarts(view.dartKeys);
    const corrected = this.committed.has(view.key);
    this.committed.set(view.key, view.signature);
    this.emit('turn_completed', { ...view.payload, corrected });
    // Zusatz-Ereignisse je Aufnahme nur einmal – aber auch dann, wenn erst die Korrektur das Leg beendet
    const sent = this.sentExtras.get(view.key) || new Set();
    this.sentExtras.set(view.key, sent);
    for (const [type, payload] of view.extra || []) {
      if (sent.has(type)) continue;
      sent.add(type);
      this.emit(type, payload);
    }
    if (this.advance && !silentAdvance) { this.advance = false; this.onAdvance(); }
  }

  /**
   * Eine gewertete Aufnahme wurde ganz zurückgenommen (Rückgängig bis in die vorige Aufnahme): nicht mehr gewertet.
   * Wird sie neu geworfen, gilt sie wieder als neue Wertung – samt Leg-/Spielende. @returns {boolean} ob sie gewertet war
   */
  revoke(key) {
    this.sentExtras.delete(key);
    return this.committed.delete(key);
  }

  /** Aktuellen Stand der Wartezeit an eine neuere Sicht anpassen (ohne Neustart). */
  setLatestView(view) { if (this.countdown?.key === view.key && this.countdown.signature === view.signature) this.latestView = view; }

  countdownState() {
    if (!this.countdown) return null;
    const c = this.countdown;
    return { key: c.key, paused: c.paused, totalMs: c.totalMs, remainingMs: c.paused ? c.totalMs : Math.max(0, c.deadline - this.now()) };
  }

  reset() {
    this.stopCountdown();
    for (const k of [...this.pendingDarts.keys()]) this.clearDart(k);
    this.advance = false;
  }
}
