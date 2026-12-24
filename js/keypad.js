// Tastenfeld für die Eingabe einzelner Darts (fest im Spielbildschirm).
// Single/Double/Triple gelten für den nächsten Dart; danach springt die Auswahl auf Single zurück.
import { seg } from './board.js';

/**
 * Taste + Multiplikator → Feld.
 * '25' = Single-Bull (mit Double gedrückt: Bull 50), 'B' = Bull 50, '0' = daneben.
 * @returns {{segment: object}|{error: string}}
 */
export function padSegment(key, mult = 1) {
  if (key === '0') return { segment: seg(0, 0) };
  if (key === 'B') return mult === 3 ? { error: 'Triple-Bull gibt es nicht' } : { segment: seg(25, 2) };
  if (key === '25') {
    if (mult === 3) return { error: 'Triple-Bull gibt es nicht' };
    return { segment: seg(25, mult === 2 ? 2 : 1) };
  }
  const n = Number(key);
  if (!Number.isInteger(n) || n < 1 || n > 20) return { error: 'Unbekannte Taste' };
  return { segment: seg(n, mult === 2 || mult === 3 ? mult : 1) };
}

export class DartPad {
  /**
   * @param {HTMLElement} root
   * @param {{onDart:(segment)=>void, onError?:(msg:string)=>void, canEnter?:()=>string|null, isLocked?:()=>boolean}} opts
   *   canEnter gibt einen Hinweistext zurück, wenn gerade nichts eingetragen werden darf.
   *   isLocked: kurze Sperre (Spielerwechsel) – jede Taste wird still übergangen, auch Double und Triple.
   */
  constructor(root, { onDart, onError, canEnter, isLocked } = {}) {
    this.root = root;
    this.onDart = onDart;
    this.onError = onError || (() => {});
    this.canEnter = canEnter || (() => null);
    this.isLocked = isLocked || (() => false);
    this.mult = 1;
    this.build();
  }

  build() {
    const b = (key, html, cls = '', label = '') => `<button type="button" data-key="${key}" class="${cls}"${label ? ` aria-label="${label}"` : ''}>${html}</button>`;
    const nums = Array.from({ length: 20 }, (_, i) => b(String(i + 1), String(i + 1), 'num')).join('');
    this.root.innerHTML = `
      <div class="pad-mult" role="group" aria-label="Multiplikator für den nächsten Dart">
        ${b('S', 'Single', 'mod s')}
        ${b('D', 'Double', 'mod d')}
        ${b('T', 'Triple', 'mod t')}
      </div>
      <div class="pad-nums">${nums}</div>
      <div class="pad-bottom">
        ${b('25', '25 <small>Single-Bull</small>', 'bull')}
        ${b('B', '50 <small>Bull</small>', 'bull', '50 Bull')}
        ${b('0', '0 <small>Miss</small>', 'miss', '0 Miss, daneben')}
      </div>`;
    // Nur „click“: ein Tipp = genau ein Klick (kein zusätzliches touchend/pointerup → kein doppelter Dart)
    this.root.onclick = (e) => {
      const btn = e.target.closest('button[data-key]');
      const late = this.lockedPress;
      this.lockedPress = false;
      if (btn && !late) this.press(btn.dataset.key);
    };
    // Finger oder Taste während der Sperre gedrückt, erst danach losgelassen: Der Klick kommt später, gehört aber noch dazu.
    this.lockedPress = false;
    this.root.onpointerdown = () => { this.lockedPress = this.isLocked(); };
    this.root.onpointercancel = () => { this.lockedPress = false; };
    this.root.onkeydown = (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      if (e.repeat) e.preventDefault(); // gehaltene Taste: ein Dart, nicht eine Reihe
      else this.lockedPress = this.isLocked();
    };
    this.setMult(1);
  }

  /** Eine Taste drücken (auch für Tests). Gibt das Feld zurück oder null. */
  press(key) {
    if (this.isLocked()) return null;
    if (key === 'S') { this.setMult(1); return null; }
    if (key === 'D' || key === 'T') {
      const m = key === 'D' ? 2 : 3;
      this.setMult(this.mult === m ? 1 : m); // zweimal gedrückt = zurück auf Single
      return null;
    }
    const blocked = this.canEnter();
    if (blocked) { this.onError(blocked); return null; }
    const r = padSegment(key, this.mult);
    if (r.error) { this.onError(r.error); return null; }
    this.setMult(1);
    this.onDart?.(r.segment);
    return r.segment;
  }

  /** Sperre anzeigen (die Sperre selbst ist isLocked). Nicht „disabled“: sonst verlöre die gewählte Taste den Fokus. */
  setLocked(on) {
    this.root.querySelectorAll('button').forEach((b) => (on ? b.setAttribute('aria-disabled', 'true') : b.removeAttribute('aria-disabled')));
  }

  setMult(m) {
    this.mult = m;
    this.root.classList.toggle('m2', m === 2);
    this.root.classList.toggle('m3', m === 3);
    for (const [k, v] of [['S', 1], ['D', 2], ['T', 3]]) {
      const el = this.root.querySelector(`[data-key="${k}"]`);
      el?.classList.toggle('active', m === v);
      el?.setAttribute('aria-pressed', String(m === v));
    }
    const pre = m === 2 ? 'D' : m === 3 ? 'T' : '';
    this.root.querySelectorAll('.num').forEach((n) => { n.textContent = pre + n.dataset.key; });
  }
}
