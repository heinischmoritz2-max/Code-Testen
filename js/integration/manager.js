// Verteilt gewertete Aufnahmen an alle eingeschalteten Ziele, speichert offene Aufträge und führt den Verlauf.
// Die Ziele wissen nichts voneinander: Hängt eines, laufen die anderen – und das Spiel – normal weiter.
import { TARGETS, cleanIntegration } from './config.js';
import { DartKammApiAdapter } from './api-adapter.js';
import { DartCounterAdapter, DartsScorer180Adapter } from './companion.js';
import { TransferLog } from './log.js';
import { st } from './adapter.js';

const CLASSES = { dartcounter: DartCounterAdapter, dartsscorer180: DartsScorer180Adapter, dartkamm_api: DartKammApiAdapter };
const RANK = { error: 0, warn: 1, ok: 2, off: 3 };

export class IntegrationManager {
  /**
   * store: { get(key, dflt), set(key, value) } · transport: siehe api-adapter.js
   * getState/getSettled: Spielstand mit bzw. ohne laufende Aufnahme · adopt(i, delta): Rest um delta ändern (Stand der anderen App übernehmen)
   */
  constructor({ store, transport, getState, getSettled, adopt, secrets = () => [], onChange = () => {}, onLog = () => {}, timers = globalThis, now = () => Date.now() }) {
    Object.assign(this, { store, transport, getState, getSettled, adopt, onChange, timers, now });
    this.config = cleanIntegration(null);
    this.adapters = new Map();
    this.matchId = null;
    this.history = new TransferLog({
      load: () => store.get('transferLog', null), save: (e) => store.set('transferLog', e), now, secrets,
      detailed: () => this.config.detailed, onEntry: onLog,
    });
  }

  get(id) { return this.adapters.get(id) || null; }
  active() { return [...this.adapters.values()]; }
  get companions() { return this.active().filter((a) => a.kind === 'companion'); }

  /** Einstellungen übernehmen: Ziele ein-/ausschalten, laufende behalten ihre offenen Aufträge. */
  configure(config) {
    this.config = cleanIntegration(config);
    for (const t of TARGETS) {
      const a = this.adapters.get(t.id);
      if (this.config[t.id].on && !a) {
        const x = this.create(t.id);
        if (this.matchId) { // beim Start der App ist das keine Meldung wert
          x.startMatch(this.matchId);
          this.history.add({ kind: 'info', target: t.id, text: 'eingeschaltet' });
        }
      } else if (!this.config[t.id].on && a) {
        a.dispose();
        this.adapters.delete(t.id);
        this.history.add({ kind: 'info', target: t.id, text: `ausgeschaltet${a.queue.length ? ` – ${a.queue.length} offene Aufnahme${a.queue.length === 1 ? '' : 'n'} verworfen` : ''}` });
      }
    }
    for (const a of this.active()) a.pump();
    this.changed();
  }

  create(id) {
    const a = new CLASSES[id]({
      transport: this.transport, getConfig: () => this.config, getState: this.getState, getSettled: this.getSettled, adopt: (i, delta) => this.adoptFrom(id, i, delta),
      log: (e) => this.history.add(e), onChange: () => this.changed(), timers: this.timers, now: this.now,
    });
    // feste Reihenfolge wie in TARGETS, egal in welcher Reihenfolge eingeschaltet wurde
    const all = new Map([...this.adapters, [id, a]]);
    this.adapters = new Map(TARGETS.filter((t) => all.has(t.id)).map((t) => [t.id, all.get(t.id)]));
    return a;
  }

  // ------------------------------------------------------------------ vom Spiel

  /** Spiel beginnt oder wird nach einem Neustart fortgesetzt (gleiche ID → offene Aufträge wiederherstellen). */
  startMatch(matchId) {
    const fresh = this.matchId === null;
    this.matchId = matchId;
    const saved = fresh ? this.store.get('transfer', null) : null;
    for (const a of this.active()) {
      const j = saved?.v === 1 ? saved.adapters?.[a.id] : null;
      if (j) this.safely(a, () => a.restore(j, matchId));
      else this.safely(a, () => a.startMatch(matchId));
    }
    this.changed();
  }

  submitTurn(payload) {
    if (payload.matchId && payload.matchId !== this.matchId) this.startMatch(payload.matchId); // z. B. Online-Spiel, das der Gastgeber gestartet hat
    for (const a of this.active()) this.safely(a, () => a.submitTurn(payload));
  }
  revokeTurn(turnId) { for (const a of this.active()) this.safely(a, () => a.revokeTurn(turnId)); }

  /** Der Spielstand wurde ohne Aufnahme geändert (Stand übernommen, Leg des Gegners): selbst übertragende Ziele informieren. */
  resync(reason) { for (const a of this.active()) if (a.resync) this.safely(a, () => a.resync(reason)); }

  /** Stand aus einer anderen App übernehmen. Weitere eingeschaltete Eintrag-Hilfen müssen dann ebenfalls abgeglichen werden. */
  adoptFrom(id, i, delta) {
    if (!this.adopt?.(i, delta)) return false;
    const p = this.getSettled()?.players[i];
    for (const a of this.companions) if (a.id !== id) this.history.add({ kind: 'info', target: a.id, text: `${p?.name}: Stand wurde hier auf ${p?.score} gesetzt – bitte auch dort prüfen` });
    this.resync('Stand aus einer anderen App übernommen');
    return true;
  }

  /** Ein Fehler in einem Ziel darf weder das Spiel noch die anderen Ziele stören. */
  safely(a, fn) {
    try { return fn(); } catch (e) {
      console.error('Übertragung', a.id, e);
      this.history.add({ kind: 'error', target: a.id, text: `interner Fehler: ${e.message}` });
      return false;
    }
  }

  // ------------------------------------------------------------------ vom Empfänger (eigene Schnittstelle)

  onAck(a) { return this.get('dartkamm_api')?.onAck(a) ?? false; }
  linkMatch(id) { return this.get('dartkamm_api')?.linkMatch(id) ?? false; }
  onExternalState(s) { return this.get('dartkamm_api')?.onExternalState(s) ?? null; }
  onConnection(up) {
    this.history.add({ kind: up ? 'info' : 'error', target: 'dartkamm_api', text: up ? 'Schnittstelle verbunden' : 'Schnittstelle getrennt' });
    for (const a of this.active()) this.safely(a, () => a.onConnection(up));
  }

  // ------------------------------------------------------------------ Anzeige und Speicher

  changed() {
    if (this.matchId) {
      const adapters = Object.fromEntries(this.active().map((a) => [a.id, a.toJSON()]));
      const json = JSON.stringify(adapters);
      if (json !== this.savedJson) { this.savedJson = json; this.store.set('transfer', { v: 1, matchId: this.matchId, adapters }); }
    }
    this.onChange();
  }

  /** Ein Status für die Übersicht: das dringendste Ziel zuerst. */
  status() {
    const all = this.active().map((a) => a.status());
    if (!all.length) return st('off', 'Keine externe App – DartKamm zählt selbst', 'Unter „Dart-Apps“ lässt sich ein Ziel einschalten.');
    const [top] = [...all].sort((a, b) => RANK[a.state] - RANK[b.state]);
    const more = all.length - 1;
    return more ? { ...top, detail: [top.detail, `${more} weiteres Ziel eingeschaltet`].filter(Boolean).join(' · ') } : top;
  }

  dispose() { for (const a of this.active()) a.dispose(); this.adapters.clear(); }
}
