// Spielerwechsel im manuellen Dartmodus.
//
// Nach dem letzten Dart einer Aufnahme steht kurz der Name des nächsten Spielers groß im Bild. Solange nimmt die App
// keine Eingabe an; erst am Ende ist der nächste Spieler dran. So landet kein Tipp beim Falschen.
//
// Die Klasse kennt weder Spiel noch Oberfläche: Sie hält den Zustand („active“), genau einen Zeitgeber und meldet
// Zeigen, Verbergen und Ende. Die Sperre hängt nur an diesem Zustand, nie an der Animation – sie gilt also auch bei
// „Bewegung reduzieren“ und bei verdecktem Fenster.

/** Dauer: 110 ms einblenden, bis 720 ms voll da (ab 380 ms leicht verschwimmend), dann auflösen (styles.css, @keyframes turn-change-…). */
export const CHANGE_MS = 950;
/** Bei „Bewegung reduzieren“: Name kürzer zeigen, nur weich ein- und ausblenden, ohne Verschwimmen. */
export const CHANGE_MS_REDUCED = 600;

export class TurnChange {
  /**
   * @param {{onShow?:(change)=>void, onHide?:()=>void, onDone:(change)=>void, durationMs?:()=>number, timers?:{setTimeout:Function, clearTimeout:Function}}} opts
   *   onDone kommt genau einmal je Übergang und nie nach cancel(). „active“ ist dann schon wieder false.
   */
  constructor({ onShow = () => {}, onHide = () => {}, onDone, durationMs = () => CHANGE_MS, timers = globalThis }) {
    this.onShow = onShow;
    this.onHide = onHide;
    this.onDone = onDone;
    this.durationMs = durationMs;
    this.timers = timers;
    this.change = null; // {key, name, note, ms} des laufenden Übergangs
    this.timer = null;
  }

  get active() { return this.change !== null; }

  /** Übergang beginnen. Läuft schon einer, passiert nichts. @returns {boolean} ob er begonnen hat */
  start({ key, name, note = '' }) {
    if (this.active) return false;
    const change = { key, name, note, ms: this.durationMs() };
    this.change = change;
    this.timer = this.timers.setTimeout(() => {
      if (this.change !== change) return; // abgebrochen oder schon ein neuer
      this.stop();
      this.onDone(change);
    }, change.ms);
    this.onShow(change);
    return true;
  }

  /** Übergang sofort abbrechen; das Ende wird nicht mehr gemeldet. @returns {object|null} der abgebrochene Übergang */
  cancel() {
    const change = this.change;
    if (change) this.stop();
    return change;
  }

  stop() {
    this.timers.clearTimeout(this.timer);
    this.timer = null;
    this.change = null;
    this.onHide();
  }
}
