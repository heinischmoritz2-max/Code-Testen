// Verlauf der Übertragungen – bleibt auch nach einem Neustart erhalten (auf diesem Gerät, höchstens 200 Einträge).
// Geheimnisse (Token) werden vor dem Speichern entfernt.
import { redact } from './config.js';

const MAX = 200;
/** Arten: queued/sent/ack/entered/dry = normaler Weg · error/conflict = Probleme · resolved/info/detail */
export const LOG_KINDS = ['info', 'detail', 'queued', 'sent', 'ack', 'entered', 'dry', 'error', 'conflict', 'resolved'];
const PROBLEM = new Set(['error', 'conflict']);

export class TransferLog {
  constructor({ load = () => null, save = () => {}, now = () => Date.now(), secrets = () => [], detailed = () => false, onEntry = () => {} } = {}) {
    Object.assign(this, { save, now, secrets, detailed, onEntry });
    const old = load();
    this.entries = (Array.isArray(old) ? old : []).filter((e) => e && typeof e.text === 'string' && Number.isFinite(e.at) && LOG_KINDS.includes(e.kind)).slice(0, MAX);
  }

  /** e: { kind, target?, text, turnId?, eventId?, attempt? } – neueste zuerst */
  add(e) {
    if (e.kind === 'detail' && !this.detailed()) return;
    const entry = { at: this.now(), ...e, text: redact(e.text, this.secrets()).slice(0, 300) };
    this.entries.unshift(entry);
    this.entries.length = Math.min(this.entries.length, MAX);
    this.save(this.entries);
    this.onEntry(entry);
  }

  problems() { return this.entries.filter((e) => PROBLEM.has(e.kind)); }

  clear() { this.entries = []; this.save(this.entries); }

  /** Als Text zum Weitergeben, z. B. für eine Fehlersuche. */
  text() {
    return this.entries.map((e) => `${new Date(e.at).toISOString()} ${e.kind.padEnd(8)} ${(e.target || '-').padEnd(15)} ${e.attempt > 1 ? `#${e.attempt} ` : ''}${e.text}`).join('\n');
  }
}
