// Ziel „DartKamm-Schnittstelle“: überträgt selbst – über WebSocket/Bridge an eigene oder ausdrücklich erlaubte Programme
// (Protokoll: docs/API.md). Erfolg gibt es nur, wenn der Empfänger die Annahme bestätigt.
import { ScoreAdapter, describe, st } from './adapter.js';
import { RetryPolicy } from './retry.js';
import { TARGETS } from './config.js';

const TARGET = TARGETS.find((t) => t.id === 'dartkamm_api');
const pct = (c) => `${Math.round(c * 100)} %`;

/**
 * transport: { send(type, payload, {matchId}) → Nachricht mit eventId, resend(msg, attempt), configured(), connected(),
 *              oneWay?() → true, wenn der Weg nicht antworten kann (Webhook), posted?() → Promise<boolean>, probe?() }
 */
export class DartKammApiAdapter extends ScoreAdapter {
  constructor(deps) {
    super(TARGET, deps);
    this.transport = deps.transport;
    this.linkedMatch = null;   // vom Empfänger bestätigtes Spiel
    this.receiverSeen = false;
    this.recent = new Map();   // eventId → Endzustand (doppelte Bestätigungen erkennen)
    this.resyncReason = null;  // Grund, warum der ganze Spielstand gesendet werden muss
  }

  /** Eine schon gesendete Schluss-Aufnahme darf nach „Neues Spiel“ noch ankommen – sie trägt ihre eigene matchId. */
  keepsAcrossMatches(e) { return this.transport.configured() && (e.state === 'sent' || e.state === 'queued'); }

  /** Freigabe nötig? (Einstellung „Freigabe vor dem Senden“ bzw. „Korrekturen“) */
  admit(e) {
    const c = this.cfg;
    let why = '';
    if (e.kind !== 'turn' && c.undo === 'ask') why = 'Korrektur wartet auf Freigabe';
    else if (c.release === 'manual') why = 'wartet auf Freigabe';
    else if (c.release === 'confidence') {
      const weak = (e.payload.throws || []).filter((t) => t.source === 'camera' && t.status === 'detected' && Number.isFinite(t.confidence) && t.confidence * 100 < c.minConfidence);
      if (weak.length) why = `Erkennung unsicher (${weak.map((t) => `${t.segment} ${pct(t.confidence)}`).join(', ')}) – bitte freigeben`;
    }
    if (why) { e.state = 'held'; e.reason = why; }
  }

  release() {
    const e = this.head;
    if (e?.state !== 'held') return false;
    e.state = 'queued'; e.reason = '';
    this.note('info', `freigegeben: ${describe(e)}`, e);
    this.changed();
    return true;
  }

  pump() {
    if (this.resyncReason && !this.conflict && !this.disposed) this.sendState();
    while (!this.disposed && !this.conflict && this.head?.state === 'queued') {
      const e = this.head;
      if (this.cfg.dryRun) {
        this.note('dry', `Probelauf, nicht gesendet: ${describe(e)}`, e);
        this.finish(e, 'dry');
        continue;
      }
      if (!this.transport.connected() && !this.transport.oneWay?.()) return; // geht hinaus, sobald die Verbindung steht
      this.transmit(e);
      return;
    }
  }

  transmit(e) {
    e.attempts++; e.tries++;
    e.state = 'sent'; e.sentAt = this.now();
    const type = e.kind === 'revoke' ? 'turn_revoked' : 'turn_completed';
    // „corrected“ aus Sicht des Empfängers: nur, wenn er diese Aufnahme schon kennt (hier geändert vor dem ersten Senden zählt nicht)
    const payload = { ...e.payload, corrected: e.kind === 'correct' };
    if (e.kind === 'correct') payload.previous = { score: e.prev.score, bust: e.prev.bust, darts: e.prev.darts };
    try {
      if (e.msg) this.transport.resend(e.msg, e.attempts);
      else e.msg = this.transport.send(type, payload, { matchId: e.matchId });
    } catch (err) { this.fail(e, `nicht gesendet: ${err.message}`); return; }
    this.note('sent', describe(e), e);
    if (!e.msg?.eventId) { this.fail(e, 'nicht gesendet'); return; }
    if (this.transport.oneWay?.()) {
      const attempt = e.attempts;
      this.transport.posted().then((ok) => {
        if (e.state !== 'sent' || e.attempts !== attempt) return;
        if (ok) { this.note('entered', `gesendet, der Webhook kann nicht bestätigen: ${describe(e)}`, e); this.finish(e, 'entered'); this.changed(); } else this.again(e, 'Webhook nicht erreichbar');
      });
      return;
    }
    this.arm(e, () => this.again(e, 'Empfänger hat nicht bestätigt'));
  }

  arm(e, fn) {
    this.timers.clearTimeout(e.timer);
    const c = this.cfg;
    e.timer = this.timers.setTimeout(fn, new RetryPolicy({ baseMs: c.timeoutSec * 1000, maxMs: 30000 }).delay(e.tries));
  }

  /** Keine Bestätigung: dieselbe Nachricht (gleiche eventId) erneut – begrenzt, mit wachsendem Abstand. */
  again(e, why) {
    if (this.disposed || e.state !== 'sent') return;
    const oneWay = this.transport.oneWay?.();
    if (!oneWay && !this.transport.connected()) { // Verbindung weg: zählt nicht als Versuch, es geht nach dem Verbinden weiter
      e.state = 'queued'; e.tries = 0;
      this.note('detail', 'Verbindung unterbrochen – wartet', e);
      this.changed();
      return;
    }
    if (new RetryPolicy({ retries: this.cfg.retries }).exhausted(e.tries)) { this.fail(e, why); return; }
    if (e.tries >= 2) this.transport.probe?.(); // lebt die Verbindung überhaupt noch?
    if (oneWay) { this.arm(e, () => { if (e.state === 'sent') this.transmit(e); }); return; }
    this.transmit(e);
    this.onChange();
  }

  fail(e, why) {
    e.state = 'failed'; e.reason = why;
    this.note('error', `Übertragung fehlgeschlagen (${why}): ${describe(e)}`, e);
    this.onChange();
  }

  /** Fehlgeschlagene oder abgelehnte Aufnahme erneut senden (gleiche eventId – ein Empfänger zählt sie nicht doppelt). */
  retryHead() {
    const e = this.head;
    if (!e || !['failed', 'rejected'].includes(e.state)) return false;
    e.state = 'queued'; e.tries = 0; e.reason = '';
    this.changed();
    return true;
  }

  onConnection(up) {
    const e = this.head;
    if (up && e && (e.state === 'sent' || e.state === 'failed')) { this.timers.clearTimeout(e.timer); e.state = 'queued'; e.tries = 0; e.reason = ''; }
    if (up) this.pump();
    this.onChange();
  }

  /**
   * Bestätigung: { eventId, status: 'accepted'|'entered'|'rejected', reason?, matchId? }
   *  accepted = angenommen · entered = eingetragen, aber das Ziel selbst bestätigt nicht · rejected = abgelehnt
   */
  onAck(a) {
    const e = this.queue.find((x) => x.msg?.eventId && x.msg.eventId === a?.eventId);
    if (!e) return this.recent.has(a?.eventId); // doppelte Bestätigung: nichts ändern
    this.receiverSeen = true;
    if (e.state === 'rejected') return true;
    this.timers.clearTimeout(e.timer);
    let status = a.status;
    let reason = String(a.reason || 'abgelehnt').slice(0, 80);
    if (a.matchId && e.matchId && a.matchId !== e.matchId) { status = 'rejected'; reason = 'Empfänger ist mit einem anderen Spiel verbunden'; }
    if (status === 'accepted' || status === 'entered') {
      if (status === 'accepted') this.linkedMatch = e.matchId || this.linkedMatch;
      this.remember(e.msg.eventId, status);
      this.note(status === 'accepted' ? 'ack' : 'entered', `${status === 'accepted' ? 'bestätigt' : 'eingetragen, Ziel-App bestätigt nicht'}: ${describe(e)}`, e);
      this.finish(e, status);
      this.changed();
    } else {
      e.state = 'rejected'; e.reason = reason;
      this.note('error', `abgelehnt (${reason}): ${describe(e)}`, e);
      this.onChange();
    }
    return true;
  }

  remember(id, state) {
    this.recent.set(id, state);
    if (this.recent.size > 100) this.recent.delete(this.recent.keys().next().value);
  }

  /** Empfänger verknüpft sich ausdrücklich mit dem laufenden Spiel (Schutz vor Punkten im falschen Spiel). */
  linkMatch(matchId) {
    const s = this.getState();
    if (!matchId || !s || matchId !== s.matchId) { this.note('error', 'Spiel-Verknüpfung abgelehnt: anderes Spiel'); return false; }
    this.linkedMatch = matchId;
    this.receiverSeen = true;
    this.note('info', 'Empfänger mit dem laufenden Spiel verbunden');
    this.onChange();
    return true;
  }

  // ------------------------------------------------------------------ Abgleich

  /**
   * Stand des Empfängers: { matchId, players: [{name?, score}] }. Klärt offene Aufnahmen, wenn der Stand eindeutig zeigt,
   * was angekommen ist; sonst bei Abweichung → Konflikt, Übertragung angehalten.
   */
  onExternalState(ext) {
    const s = this.getSettled();
    if (!s || !ext || !Array.isArray(ext.players)) return null;
    this.startMatch(s.matchId);
    this.receiverSeen = true;
    const open = this.queue.filter((e) => e.matchId === s.matchId);
    if (open.length) {
      const n = this.arrived(open, s, ext);
      const flying = open[0].state === 'sent';
      if (n === -1) return null; // 0 Punkte oder überworfen: Der Stand ist vorher und nachher gleich und beweist nichts
      if (n > 0) { // Stand zeigt: die ersten n Aufnahmen sind dort – die Bestätigung ging nur verloren
        for (const e of open.slice(0, n)) {
          if (e.msg) this.remember(e.msg.eventId, 'accepted');
          this.note('ack', `laut Spielstand des Empfängers angekommen: ${describe(e)}`, e);
          this.finish(e, 'accepted');
        }
        this.linkedMatch = s.matchId;
        this.changed();
        return null;
      }
      if (n === 0) { // sicher nicht angekommen: erneut senden ist gefahrlos
        if (open[0].state === 'failed') { this.note('info', 'Empfänger hat die Aufnahme laut Spielstand nicht – wird erneut gesendet', open[0]); this.retryHead(); }
        return null;
      }
      if (flying) return null; // etwas ist unterwegs: Der Stand kann von einem Augenblick dazwischen sein
    }
    const problems = this.compare(s, ext);
    if (!problems.length) problems.push(...this.wrongPlayer(ext));
    if (!problems.length) return null;
    // Zählt der Empfänger die laufende Aufnahme schon mit oder hat er das nächste Leg begonnen, ist das auch richtig
    if (this.compare(s, ext).length && (!this.compare(this.getState(), ext).length || (s.legOver && !this.compare(freshLeg(s), ext).length))) return null;
    this.conflict = { text: problems.join(' · '), matchId: s.matchId, at: this.now() };
    this.note('conflict', `Abweichung: ${this.conflict.text} – Übertragung angehalten`);
    this.onChange();
    return this.conflict;
  }

  /**
   * Falscher Spieler am Wurf? Nur wenn der Empfänger „current“ mitschickt (Platz in seiner Spielerliste) und hier gerade
   * niemand in der Aufnahme ist – sonst kann eine Seite schon weitergeschaltet haben.
   */
  wrongPlayer(ext) {
    const live = this.getState();
    const theirs = ext.players[ext.current];
    if (!Number.isInteger(ext.current) || !theirs || !live || live.inTurn || live.legOver || this.queue.length) return [];
    const mine = live.players[live.current];
    const same = typeof theirs.name === 'string' ? theirs.name.trim().toLowerCase() === mine.name.trim().toLowerCase() : ext.current === live.current;
    return same ? [] : [`Am Wurf: DartKamm ${mine.name}, Empfänger ${theirs.name ?? `Spieler ${ext.current + 1}`}`];
  }

  /** Wie viele der offenen Aufnahmen hat der Empfänger laut seinem Stand schon? null = passt zu keinem Zwischenstand, -1 = nicht eindeutig. */
  arrived(open, s, ext) {
    if (open.some((e) => e.kind === 'revoke' || !Array.isArray(e.payload.scores))) return null;
    const names = s.players.map((p) => p.name);
    const at = (scores) => ({ matchId: s.matchId, players: names.map((name, i) => ({ name, score: scores[i] })) });
    const fits = (scores) => !this.compare(at(scores), ext).length;
    const first = open[0];
    const before = [...first.payload.scores];
    before[first.payload.player?.id] = first.kind === 'correct' ? first.prev.remaining : first.payload.startScore;
    const hits = [before, ...open.map((e) => e.payload.scores)].map((x, k) => (fits(x) ? k : -1)).filter((k) => k >= 0); // Stand nach Aufnahme k
    return hits.length > 1 ? -1 : hits[0] ?? null;
  }

  /** Unterschiede zwischen DartKamm (s) und Empfänger (ext) als Liste von Texten, leer = gleich. */
  compare(s, ext) {
    if (!s) return ['kein Spiel'];
    const problems = [];
    if (ext.matchId && ext.matchId !== s.matchId) problems.push('anderes Spiel');
    if (ext.players.length !== s.players.length) return [...problems, `Spielerzahl ${s.players.length} ≠ ${ext.players.length}`];
    const byName = ext.players.every((p) => typeof p?.name === 'string');
    s.players.forEach((p, i) => {
      if (p.external) return; // spielt in einer anderen App – sein Rest ist hier nicht bekannt
      const q = byName ? ext.players.find((x) => x.name.trim().toLowerCase() === p.name.trim().toLowerCase()) : ext.players[i];
      if (!q) problems.push(`${p.name} fehlt beim Empfänger (andere Spielerreihenfolge oder Namen?)`);
      else if (Number(q.score) !== Number(p.score)) problems.push(`${p.name}: DartKamm ${p.score}, Empfänger ${q.score}`);
    });
    return problems;
  }

  /**
   * Abweichung auflösen:
   *  'resend' – kompletten DartKamm-Stand senden (score_resync). Er enthält die wartenden Aufnahmen schon – einzeln
   *             nachgesendet, würden sie beim Empfänger doppelt zählen
   *  'accept' – der Spieler hat geprüft: DartKamm stimmt; wartende Aufnahmen gehen einzeln hinaus
   */
  resolve(how) {
    const c = this.conflict;
    if (!c) return false;
    this.conflict = null;
    if (how === 'resend') this.resyncReason = c.text; // changed() → pump() sendet ihn
    this.note('resolved', `Abweichung aufgelöst (${how === 'resend' ? 'DartKamm-Stand erneut gesendet' : 'vom Spieler geprüft'}): ${c.text}`);
    this.changed();
    return true;
  }

  /** Stand hat sich ohne Aufnahme geändert (aus der anderen App übernommen, Leg des Gegners, …): kompletten Stand senden. */
  resync(reason) {
    this.resyncReason = reason;
    this.changed();
  }

  /**
   * Kompletten Stand senden, sobald die Verbindung steht. Alle wartenden Aufnahmen dieses Spiels sind darin schon
   * enthalten – einzeln nachgesendet, würden sie beim Empfänger doppelt zählen.
   */
  sendState() {
    const state = this.getSettled();
    if (!state) { this.resyncReason = null; return; }
    if (this.cfg.dryRun) { this.note('dry', `Probelauf, Spielstand nicht gesendet (${this.resyncReason})`); this.resyncReason = null; return; }
    if (!this.transport.connected() && !this.transport.oneWay?.()) return;
    this.transport.send('score_resync', { reason: this.resyncReason, state });
    this.note('sent', `ganzer Spielstand (${this.resyncReason})`);
    for (const e of this.queue.filter((x) => x.matchId === state.matchId)) this.finish(e, 'resynced');
    if (this.last) this.last = { ...this.last, state: 'resynced' };
    this.resyncReason = null;
  }

  startMatch(matchId) {
    if (this.matchId !== null && matchId !== this.matchId) this.resyncReason = null;
    super.startMatch(matchId);
  }

  toJSON() { return { ...super.toJSON(), resyncReason: this.resyncReason }; }

  restore(j, matchId) {
    if (j?.matchId === matchId && typeof j.resyncReason === 'string') this.resyncReason = j.resyncReason;
    return super.restore(j, matchId);
  }

  status() {
    const s = this.getState();
    if (this.cfg.dryRun) return st('warn', 'Probelauf – es wird nichts gesendet', 'Unter „Dart-Apps“ ausschalten, um wirklich zu übertragen.');
    if (!this.transport.configured()) return st('off', 'Keine Schnittstelle eingerichtet', 'WebSocket-Adresse unter „Dart-Apps“ eintragen (z. B. die DartKamm-Bridge).');
    if (this.conflict) return st('error', 'Abweichung beim Spielstand – bitte prüfen', this.conflict.text);
    const waiting = this.queue.length > 1 ? ` · ${this.queue.length - 1} weitere warten` : '';
    const e = this.head;
    if (!this.transport.connected() && !this.transport.oneWay?.()) return st('error', `Schnittstelle nicht verbunden${this.queue.length ? ` · ${this.queue.length} ${this.queue.length === 1 ? 'Aufnahme wartet' : 'Aufnahmen warten'}` : ''}`, this.cfg.reconnect ? 'Neuer Versuch läuft automatisch, nichts geht verloren.' : 'Automatisches Verbinden ist ausgeschaltet.');
    if (e?.state === 'failed' || e?.state === 'rejected') return st('error', 'Punkteübertragung fehlgeschlagen', `${e.reason}${waiting}`);
    if (e?.state === 'held') return st('warn', 'Aufnahme wartet auf Freigabe', `${describe(e)}${waiting}`);
    if (e) return st('warn', e.attempts > 1 ? `Warte auf Bestätigung (Versuch ${e.attempts})` : 'Warte auf Bestätigung …', `${describe(e)}${waiting}`);
    // Nur das LAUFENDE Spiel zählt – nach einem neuen Spiel gilt nichts Altes als Erfolg
    const l = this.last && (!s || this.last.matchId === s.matchId) ? this.last : null;
    if (!l) {
      return this.linkedMatch && s && this.linkedMatch === s.matchId ? st('warn', 'Verbunden – noch keine Aufnahme übertragen')
        : st('warn', 'Bitte Spiel verbinden', 'Das empfangende Programm muss das laufende Spiel bestätigen (linkMatch) oder die erste Aufnahme annehmen.');
    }
    if (l.state === 'accepted') return st('ok', 'Punkteübertragung erfolgreich', 'Der Empfänger hat die letzte Aufnahme angenommen.');
    if (l.state === 'resynced') return st('warn', 'Spielstand erneut gesendet', 'Ob der Empfänger ihn übernommen hat, zeigt die Bestätigung der nächsten Aufnahme.');
    if (l.state === 'manual') return st('warn', 'Letzte Aufnahme von Hand eingetragen', l.text);
    return st('warn', 'Eingetragen – Ziel-App bestätigt nicht', 'Die Aufnahme ist gesendet bzw. eingetragen, ob die Ziel-App sie angenommen hat, lässt sich nicht prüfen.');
  }
}

/** Derselbe Stand nach Beginn des nächsten Legs (Empfänger schalten oft sofort weiter). */
function freshLeg(s) { return { ...s, players: s.players.map((p) => ({ ...p, score: s.startScore })) }; }
