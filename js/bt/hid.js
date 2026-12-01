// Bluetooth-Tasten und Fußpedale im Tastatur-Modus (Bluetooth HID).
//
// Solche Geräte koppelt das Betriebssystem (iPad: Einstellungen → Bluetooth). Danach senden sie normale
// Tastendrücke – z. B. Pfeiltasten, Bild auf/ab, Leertaste oder Enter. Das funktioniert auch in Safari auf dem
// iPad, wo es kein Web Bluetooth gibt. Die App sieht nur die Tastendrücke, keine Geräteinformationen.
//
// Hinweis: Fernauslöser, die „Lauter“ senden (typische Selfie-Auslöser), erreichen Webseiten in Safari nicht –
// iOS verarbeitet die Lautstärketaste selbst.
//
// Sicherheit gegen Doppelauslösung: Tasten-Wiederholung (gedrückt halten) wird ignoriert, dieselbe Taste ist
// 350 ms entprellt, jeder Druck bekommt eine eindeutige ID, und in Eingabefeldern wird nichts ausgelöst.

export const DEBOUNCE_MS = 350;
const MODIFIERS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Fn', 'FnLock', 'Hyper', 'Super', 'Symbol', 'OS']);

/** Lesbarer Name einer Taste (KeyboardEvent.code bevorzugt, sonst key). */
export function keyLabel(code) {
  const map = { ArrowLeft: 'Pfeil links', ArrowRight: 'Pfeil rechts', ArrowUp: 'Pfeil hoch', ArrowDown: 'Pfeil runter', PageUp: 'Bild auf', PageDown: 'Bild ab', Space: 'Leertaste', Enter: 'Enter', NumpadEnter: 'Enter (Ziffernblock)', Escape: 'Esc', Backspace: 'Rücktaste', Tab: 'Tab', Home: 'Pos1', End: 'Ende', MediaPlayPause: 'Wiedergabe/Pause', MediaTrackNext: 'Nächster Titel', MediaTrackPrevious: 'Vorheriger Titel', AudioVolumeUp: 'Lauter', AudioVolumeDown: 'Leiser' };
  if (map[code]) return map[code];
  if (/^Key[A-Z]$/.test(code)) return `Taste ${code.slice(3)}`;
  if (/^Digit\d$/.test(code)) return `Taste ${code.slice(5)}`;
  return code;
}

const isTyping = (t) => !!t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));

export class PedalController {
  /**
   * @param {import('./manager.js').BluetoothManager} manager
   * @param {(action:string, info:{pressId:string, deviceId:string, code:string}) => void} onAction
   * @param {object} [o]
   */
  constructor(manager, onAction, { target = globalThis, now = () => Date.now(), isBlocked = () => false } = {}) {
    this.m = manager;
    this.onAction = onAction;
    this.target = target;
    this.now = now;
    this.isBlocked = isBlocked; // z. B. ein Dialog, der Tasten selbst braucht
    this.last = new Map(); // code → Zeitpunkt
    this.seq = 0;
    this.learn = null; // {deviceId, action, resolve}
    this.handler = (e) => this.onKey(e);
    target.addEventListener?.('keydown', this.handler, true);
  }

  /** Nächste Taste einer Aktion zuordnen. Liefert den Code oder null (abgebrochen mit Esc / Zeitüberschreitung). */
  learnKey(deviceId, action, timeoutMs = 15000) {
    this.cancelLearn();
    return new Promise((resolve) => {
      const t = setTimeout(() => { if (this.learn?.resolve === resolve) { this.learn = null; resolve(null); } }, timeoutMs);
      this.learn = { deviceId, action, resolve: (v) => { clearTimeout(t); resolve(v); } };
    });
  }
  cancelLearn() { if (this.learn) { const l = this.learn; this.learn = null; l.resolve(null); } }

  onKey(e) {
    const code = e.code || e.key;
    if (!code || MODIFIERS.has(e.key) || MODIFIERS.has(code)) return;
    if (this.learn) {
      e.preventDefault(); e.stopPropagation();
      const l = this.learn; this.learn = null;
      if (code === 'Escape') { l.resolve(null); return; }
      this.m.setHidKey(l.deviceId, code, l.action);
      l.resolve(code);
      return;
    }
    if (e.repeat || isTyping(e.target) || this.isBlocked()) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return; // Tastenkürzel nicht abfangen
    const hit = this.m.hidFor(code);
    if (!hit) return;
    e.preventDefault(); e.stopPropagation(); // z. B. Leertaste/Enter nicht zusätzlich als Klick auf einen Knopf
    const t = this.now();
    if (t - (this.last.get(code) || -Infinity) < DEBOUNCE_MS) return;
    this.last.set(code, t);
    const pressId = `press-${t.toString(36)}-${++this.seq}`;
    this.m.markPress(hit.id);
    try { this.onAction(hit.action, { pressId, deviceId: hit.id, code }); } catch { /* Aktion darf die Tastatur nicht blockieren */ }
  }

  destroy() { this.target.removeEventListener?.('keydown', this.handler, true); this.cancelLearn(); }
}
