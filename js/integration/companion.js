// Ziele „DartCounter“ und „Darts Scorer 180“ als EINTRAG-HILFE.
//
// Beide Anbieter erlauben fremden Programmen ohne schriftliche Zustimmung weder das automatische Eintragen noch das
// Auslesen des Spielstands (Belege: docs/INTEGRATION.md). DartKamm greift deshalb nicht auf diese Apps zu.
// Es bereitet jede Aufnahme fertig vor, der Spieler tippt sie dort ein und bestätigt den Stand, der dann dort stehen
// muss. Weicht er ab, hält die Eintrag-Hilfe an, nennt die wahrscheinliche Ursache und führt zurück auf gleichen Stand.
//
// Genehmigt ein Anbieter eine Schnittstelle, wird hier transmit()/onAck() wie in api-adapter.js ergänzt –
// Warteschlange, Korrekturen, Abgleich und Oberfläche bleiben.
import { ScoreAdapter, describe, points, st } from './adapter.js';
import { TARGETS } from './config.js';

const isX01 = (p) => (p.mode || 'x01') === 'x01' && Number.isFinite(p.startScore) && Number.isFinite(p.remaining);

/**
 * Warum zeigt die andere App etwas anderes? before/after = Rest vor und nach der Aufnahme (after = erwartet),
 * shown = dort angezeigt. Reine Rechnung, keine Vermutung über die App selbst.
 * @returns {{code: string, text: string}}
 */
export function diagnose({ before, after, shown, bust = false, startScore = null, others = [] }) {
  const scored = before - after;
  if (shown === after) return { code: 'same', text: 'Der Stand stimmt überein.' };
  if (shown === 0) return { code: 'finished', text: 'Dort ist das Leg schon beendet, hier nicht.' };
  if (after === 0) return { code: 'no-checkout', text: 'Hier ist das Leg beendet, dort nicht – das Checkout fehlt dort.' };
  if (bust && shown < before) return { code: 'bust', text: `Hier überworfen, dort wurden ${before - shown} Punkte abgezogen.` };
  if (shown === before) return { code: 'missing', text: 'Die Aufnahme ist dort noch nicht eingetragen (oder als überworfen gewertet).' };
  if (scored > 0 && shown === before - 2 * scored) return { code: 'double', text: 'Die Aufnahme ist dort doppelt eingetragen.' };
  const o = others.find((x) => x.score === shown);
  if (o) return { code: 'player', text: `${shown} ist der Stand von ${o.name} – vielleicht ist dort der falsche Spieler dran.` };
  if (shown < before && before - shown <= 180) return { code: 'value', text: `Dort wurden ${before - shown} statt ${scored} Punkte eingetragen.` };
  if (shown > before) return { code: 'behind', text: startScore === shown ? 'Dort hat schon ein neues Leg begonnen, oder alle Aufnahmen dieses Legs fehlen dort.' : `Dort fehlen ${shown - before} Punkte aus früheren Aufnahmen.` };
  return { code: 'ahead', text: `Dort sind ${after - shown} Punkte mehr abgezogen als hier.` };
}

export class CompanionAdapter extends ScoreAdapter {
  /** info: { why, source, fix } – Begründung, Beleg und Hinweis zum Ändern in der jeweiligen App */
  constructor(id, info, deps) {
    super(TARGETS.find((t) => t.id === id), deps);
    this.info = info;
    this.adopt = deps.adopt || (() => false); // (Spieler, Unterschied) → true, wenn DartKamm den Stand übernommen hat
    this.verified = null; // { player, score, at } zuletzt vom Spieler bestätigter Stand dort
  }

  capabilities() { return { autoSubmit: false, readsState: false, acknowledges: 'player', corrections: 'player' }; }

  get ask() { return this.cfg[this.id]?.ask !== false; }

  /** Ohne Bestätigungspflicht: Kommt die nächste Aufnahme, gilt die vorige als eingetragen – aber nur „angenommen“. */
  submitTurn(payload) {
    const before = this.conflict;
    const c = super.submitTurn(payload);
    if (!before) this.settleAssumed();
    else if (this.head?.turnId === payload.turnId && before.entry === payload.turnId) this.recheck();
    this.onChange();
    return c;
  }

  /** Aufnahme hier zurückgenommen: Eine Abweichung, die sich nur auf sie bezog, ist gegenstandslos. */
  revokeTurn(turnId) {
    const r = super.revokeTurn(turnId);
    if (r && this.conflict?.entry === turnId) {
      if (this.head?.turnId === turnId) this.recheck(); else this.conflict = null;
      this.onChange();
    }
    return r;
  }

  settleAssumed() {
    if (this.ask) return;
    while (this.queue.length > 1 && this.head.kind === 'turn') {
      this.note('entered', `ohne Bestätigung angenommen: ${describe(this.head)}`, this.head);
      this.finish(this.head, 'assumed');
    }
  }

  /** Nach einer Korrektur hier: Passt der gemeldete Stand jetzt? Dann ist die Abweichung erledigt. */
  recheck() {
    const c = this.conflict;
    const e = this.head;
    if (!c || !e) return;
    const want = this.expected(e);
    if (want === c.shown) { this.note('resolved', `Hier korrigiert – jetzt gleicher Stand (${c.shown})`, e); this.conflict = null; this.complete(e, c.shown); } else Object.assign(c, this.explain(e, c.shown), { expected: want });
  }

  /** Erwarteter Stand in der anderen App, wenn der Auftrag erledigt ist (null = nicht vergleichbar). */
  expected(e) {
    if (!isX01(e.payload)) return null;
    return e.kind === 'revoke' ? e.payload.startScore : e.payload.remaining;
  }

  complete(e, shown) {
    this.note('entered', `eingetragen${shown != null ? ` und Stand ${shown} bestätigt` : ''}: ${describe(e)}`, e);
    this.verified = { player: e.payload.player?.name ?? null, score: shown, at: this.now() };
    this.finish(e, 'entered');
    if (shown != null) this.last.remaining = shown; // bei „übernehmen“ oder neuem Leg nicht der hier errechnete Rest
    this.settleAssumed();
  }

  /** „✓ Eingetragen“ – ein Tipp bestätigt Eintrag und Stand. */
  confirm() {
    const e = this.head;
    if (!e || this.conflict) return false;
    this.complete(e, this.expected(e));
    this.changed();
    return true;
  }

  /** Alle offenen Aufnahmen auf einmal bestätigen (nur wenn der letzte Stand dort stimmt). */
  confirmAll() {
    if (this.conflict || !this.queue.length) return false;
    while (this.queue.length) this.complete(this.head, this.expected(this.head));
    this.changed();
    return true;
  }

  /**
   * Der Spieler meldet, was die andere App zeigt. Mit offenem Auftrag geht es um dessen Spieler, sonst um „player“ (Index).
   * @returns {'same'|'conflict'|'invalid'}
   */
  report(shown, player = null) {
    const n = typeof shown === 'number' ? shown : /^\d{1,4}$/.test(String(shown).trim()) ? Number(shown) : NaN;
    const e = this.head;
    const s = this.getSettled();
    if (!Number.isInteger(n) || n < 0 || n > (s?.startScore || 1001)) return 'invalid';
    if (e) {
      const want = this.expected(e);
      if (want == null) return 'invalid';
      // Dort läuft schon das nächste Leg (nicht erkennbar, wenn das Leg mit der ersten Aufnahme zu Ende war)
      const nextLeg = e.payload.checkout && e.kind !== 'revoke' && n === s?.startScore && e.payload.startScore !== n && !this.getState()?.finished;
      if (n === want || nextLeg) { this.conflict = null; this.complete(e, n); this.changed(); return 'same'; }
      this.raise({ ...this.explain(e, n), entry: e.turnId, player: e.payload.player?.id ?? 0, name: e.payload.player?.name ?? '', shown: n, expected: want });
      return 'conflict';
    }
    const i = Number.isInteger(player) ? player : 0;
    const p = s?.players[i];
    if (!p || !Number.isFinite(p.score) || (s.mode || 'x01') !== 'x01') return 'invalid';
    if (n === p.score) {
      this.conflict = null;
      this.verified = { player: p.name, score: n, at: this.now() };
      this.note('entered', `Stand geprüft: ${p.name} ${n}`);
      this.changed();
      return 'same';
    }
    const text = n < p.score ? `Dort sind ${p.score - n} Punkte mehr abgezogen als hier.` : `Dort fehlen ${n - p.score} Punkte.`;
    this.raise({ code: n < p.score ? 'ahead' : 'behind', text, entry: null, player: i, name: p.name, shown: n, expected: p.score });
    return 'conflict';
  }

  explain(e, shown) {
    const { payload } = e;
    const s = this.getSettled();
    const others = (s?.players || []).filter((p, i) => i !== payload.player?.id && Number.isFinite(p.score));
    if (e.kind !== 'turn') {
      const was = e.prev.remaining;
      return shown === was ? { code: 'missing', text: 'Die Änderung ist dort noch nicht gemacht.' } : { code: 'value', text: `Dort steht ${shown}, richtig ist ${this.expected(e)}.` };
    }
    return diagnose({ before: payload.startScore, after: payload.remaining, shown, bust: payload.bust, startScore: s?.startScore, others });
  }

  raise(c) {
    this.conflict = { ...c, matchId: this.matchId, at: this.now() };
    this.note('conflict', `${c.name}: hier ${c.expected}, dort ${c.shown} – ${c.text}`, this.head);
    this.onChange();
  }

  /**
   * Abweichung auflösen:
   *  'fixed'  – dort berichtigt, zeigt jetzt den richtigen Stand
   *  'open'   – war noch gar nicht eingetragen (oder Meldung war ein Versehen): Aufnahme bleibt offen
   *  'adopt'  – die andere App stimmt: DartKamm übernimmt deren Stand
   */
  resolve(how) {
    const c = this.conflict;
    if (!c) return false;
    const e = c.entry ? this.head : null; // ohne „entry“ betrifft die Meldung keinen offenen Auftrag
    if (how === 'adopt') {
      const delta = c.shown - c.expected;
      if (!this.canAdopt() || !this.adopt(c.player, delta)) { this.note('info', 'Stand konnte nicht übernommen werden'); this.onChange(); return false; }
      // Spätere, noch offene Aufnahmen desselben Spielers beginnen jetzt vom übernommenen Stand
      for (const x of this.queue.filter((q) => q !== e)) {
        if (x.payload.player?.id !== c.player || x.payload.leg !== (e?.payload.leg ?? x.payload.leg)) continue;
        x.payload = { ...x.payload, startScore: x.payload.startScore + delta, remaining: x.payload.remaining + delta };
      }
    }
    this.conflict = null;
    const how2 = { fixed: `dort berichtigt auf ${c.expected}`, open: 'noch nicht eingetragen', adopt: `Stand ${c.shown} hier übernommen` }[how] || how;
    this.note('resolved', `Abweichung aufgelöst (${how2})`, e);
    if (how !== 'open') {
      if (e) this.complete(e, how === 'adopt' ? c.shown : c.expected);
      else this.verified = { player: c.name, score: how === 'adopt' ? c.shown : c.expected, at: this.now() };
    }
    this.changed();
    return true;
  }

  /** Alles, was die Karte im Spiel braucht. big = die Zahl zum Eintippen. */
  card() {
    const e = this.head;
    const base = { id: this.id, name: this.name, open: this.queue.length, conflict: this.conflict && { ...this.conflict, canAdopt: this.canAdopt() }, fix: this.info.fix, last: this.last };
    if (!e) return { ...base, head: null };
    const p = e.payload;
    const who = p.player?.name || '';
    const after = this.expected(e);
    const darts = (p.darts || []).join(' · ');
    const h = { kind: e.kind, who, after, darts, big: isX01(p) || p.total != null || !p.mode ? String(points(p)) : darts, label: 'eintragen', sub: '' };
    if (e.kind === 'revoke') { h.label = 'zurücknehmen'; h.sub = 'Diese Aufnahme dort wieder entfernen'; }
    else if (e.kind === 'correct') { h.label = `statt ${points(e.prev)} eintragen`; h.sub = 'Die schon eingetragene Aufnahme dort ändern'; }
    else if (p.checkout) { h.label = 'Checkout eintragen'; h.sub = checkoutNote(p); }
    else if (p.bust) h.label = 'überworfen – 0 eintragen';
    const weak = (p.throws || []).filter((t) => t.status === 'detected' && Number.isFinite(t.confidence) && t.confidence * 100 < this.cfg.minConfidence);
    if (weak.length) h.warn = `Kurz prüfen: ${weak.map((t) => `${t.segment} nur ${Math.round(t.confidence * 100)} % sicher erkannt`).join(', ')}`;
    return { ...base, head: h };
  }

  /** Stand übernehmen geht nur, solange das Leg hier und dort läuft. */
  canAdopt() {
    const c = this.conflict;
    const s = this.getSettled();
    const p = s?.players[c?.player];
    if (!c || !p || s.legOver || c.shown === 0 || c.expected === 0) return false;
    if (c.entry && this.head?.payload.leg !== s.leg) return false;
    const next = p.score + c.shown - c.expected;
    return next >= 2 && next <= s.startScore && next !== p.score;
  }

  status() {
    if (this.conflict) return st('error', `${this.name}: Stand weicht ab – angehalten`, `${this.conflict.name}: hier ${this.conflict.expected}, dort ${this.conflict.shown}. ${this.conflict.text}`);
    const e = this.head;
    if (e) return st('warn', `${this.name} – bitte eintragen: ${describe(e)}${this.queue.length > 1 ? ` (danach noch ${this.queue.length - 1})` : ''}`, 'DartKamm trägt dort nichts selbst ein.');
    if (this.last?.state === 'entered') return st('ok', `${this.name}: Stand von dir bestätigt${this.last.remaining != null && this.last.player ? ` (${this.last.player} ${this.last.remaining})` : ''}`);
    if (this.last) return st('warn', `${this.name}: ohne Bestätigung weitergezählt`, 'Unter „Dart-Apps“ lässt sich „Jede Aufnahme bestätigen“ einschalten.');
    return st('off', `${this.name}: Eintrag-Hilfe bereit`, 'Nach jeder Aufnahme steht hier, was dort einzutragen ist.');
  }
}

/** Angaben, nach denen Zähl-Apps bei einem Checkout fragen. Nur was sicher bekannt ist. */
function checkoutNote(p) {
  const parts = [];
  if (Number.isFinite(p.dartsUsed)) parts.push(`mit ${p.dartsUsed} Dart${p.dartsUsed === 1 ? '' : 's'}`);
  if (Number.isFinite(p.atDouble)) parts.push(`${p.atDouble} davon auf ein mögliches Finish`);
  return parts.length ? `${parts.join(', ')} – falls die App danach fragt` : '';
}

export class DartCounterAdapter extends CompanionAdapter {
  constructor(deps) {
    super('dartcounter', {
      why: 'DartCounter untersagt fremden Programmen ohne vorherige schriftliche Zustimmung, über Konten, Schnittstellen, Skripte oder gesteuerte Browser auf Daten des Dienstes zuzugreifen – auch wenn der Nutzer einverstanden ist. Automatisches Zählen ist dort nur mit der Kamera „Target Omni“ vorgesehen. Bei Verstößen kann DartCounter Konten sperren.',
      source: 'https://dartcounter.net/terms-of-service', sourceName: 'Nutzungsbedingungen, Abschnitt „Data Usage“, gelesen am 23.12.2026',
      fix: 'In DartCounter die Eingabe zurücknehmen oder ändern. Im Online-Spiel stellst du dafür eine Änderungsanfrage, die dein Gegner annimmt.',
    }, deps);
  }
}

export class DartsScorer180Adapter extends CompanionAdapter {
  constructor(deps) {
    super('dartsscorer180', {
      why: 'Darts Scorer 180 verbietet unbefugte Automatisierung und den Zugriff auf Server und Schnittstellen ohne schriftliche Erlaubnis. Der Anbieter sieht Anbindungen für Auto-Scoring-Systeme aber ausdrücklich vor – dafür braucht es seine Zustimmung (Anfrage liegt bereit: docs/PARTNERANFRAGE.md).',
      source: 'https://dartsscorer.app/en/terms', sourceName: 'Nutzungsbedingungen, Abschnitte 11 und 13–15, gelesen am 23.12.2026',
      fix: 'In Darts Scorer 180 die Eingabe zurücknehmen oder ändern.',
    }, deps);
  }
}
