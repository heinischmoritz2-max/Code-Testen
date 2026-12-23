// Einstellungen der Punkteübertragung: Ziele, Voreinstellungen, Prüfung. Reine Funktionen, ohne Oberfläche.
//
// Ziele lassen sich einzeln ein- und ausschalten, auch mehrere gleichzeitig. Zwei Arten:
//  • 'api'       – überträgt selbst (eigene, dokumentierte Schnittstelle, Empfänger bestätigt)
//  • 'companion' – überträgt NICHT selbst: DartKamm bereitet jede Aufnahme vor, der Spieler tippt sie dort ein
//                  und bestätigt den Stand. Grund: docs/INTEGRATION.md

export const TARGETS = [
  { id: 'dartcounter', name: 'DartCounter', kind: 'companion' },
  { id: 'dartsscorer180', name: 'Darts Scorer 180', kind: 'companion' },
  { id: 'dartkamm_api', name: 'DartKamm-Schnittstelle', kind: 'api' },
];

export const INTEGRATION_DEFAULTS = Object.freeze({
  dartcounter: { on: false, ask: true },    // ask: jede Aufnahme bestätigen (sonst gilt sie mit der nächsten als eingetragen)
  dartsscorer180: { on: false, ask: true },
  dartkamm_api: { on: false },
  release: 'auto',      // Freigabe vor dem Senden: 'auto' | 'confidence' | 'manual'
  minConfidence: 80,    // Prozent, nur bei release = 'confidence'
  undo: 'auto',         // Rücknahmen und Korrekturen: 'auto' senden | 'ask' erst nach Freigabe
  timeoutSec: 4,        // so lange auf eine Bestätigung warten (danach verdoppelt sich die Wartezeit je Versuch)
  retries: 3,           // Wiederholungen mit derselben eventId
  reconnect: true,      // nach einem Abbruch selbst neu verbinden
  dryRun: false,        // Probelauf: alles prüfen und protokollieren, nichts senden
  detailed: false,      // ausführliches Protokoll
});

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const int = (v, min, max, dflt) => { const n = Math.round(Number(v)); return v !== '' && v != null && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt; };
const bool = (v, dflt) => (typeof v === 'boolean' ? v : dflt);
const oneOf = (v, list, dflt) => (list.includes(v) ? v : dflt);

/**
 * Gespeicherte oder eingespielte Einstellungen in einen gültigen Zustand bringen (nie Fehler, nie halbe Werte).
 * legacyTarget: das frühere Einzelziel („settings.target“) wird einmalig übernommen.
 */
export function cleanIntegration(raw, legacyTarget = null) {
  const r = isObj(raw) ? raw : {};
  const d = INTEGRATION_DEFAULTS;
  const out = {
    release: oneOf(r.release, ['auto', 'confidence', 'manual'], d.release),
    minConfidence: int(r.minConfidence, 1, 100, d.minConfidence),
    undo: oneOf(r.undo, ['auto', 'ask'], d.undo),
    timeoutSec: int(r.timeoutSec, 1, 30, d.timeoutSec),
    retries: int(r.retries, 0, 10, d.retries),
    reconnect: bool(r.reconnect, d.reconnect),
    dryRun: bool(r.dryRun, d.dryRun),
    detailed: bool(r.detailed, d.detailed),
  };
  for (const t of TARGETS) {
    const v = isObj(r[t.id]) ? r[t.id] : {};
    out[t.id] = { on: bool(v.on, !isObj(raw) && legacyTarget === t.id) };
    if (t.kind === 'companion') out[t.id].ask = bool(v.ask, d[t.id].ask);
  }
  return out;
}

/**
 * Adressen prüfen, bevor verbunden wird. pageHttps: Läuft die App über https, erlaubt Safari nur wss:// bzw. https://.
 * @returns {{problems: string[], hints: string[]}}
 */
export function checkConnection({ wsUrl = '', webhookUrl = '' } = {}, { pageHttps = false } = {}) {
  const problems = [], hints = [];
  const parse = (s, label, protocols) => {
    if (!s) return null;
    let u;
    try { u = new URL(s); } catch { problems.push(`${label}: keine gültige Adresse`); return null; }
    if (!protocols.includes(u.protocol)) { problems.push(`${label}: muss mit ${protocols.map((p) => `${p}//`).join(' oder ')} beginnen`); return null; }
    if (u.username || u.password || u.searchParams.has('token')) hints.push(`${label}: Zugangsdaten bitte ins Feld „Token“ statt in die Adresse schreiben`);
    return u;
  };
  const local = (u) => ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  const ws = parse(wsUrl.trim(), 'WebSocket-Adresse', ['ws:', 'wss:']);
  const hook = parse(webhookUrl.trim(), 'Webhook-Adresse', ['http:', 'https:']);
  if (pageHttps && ws?.protocol === 'ws:' && !local(ws)) problems.push('WebSocket-Adresse: Diese App läuft über https – der Browser erlaubt dann nur wss://');
  if (pageHttps && hook?.protocol === 'http:' && !local(hook)) problems.push('Webhook-Adresse: Diese App läuft über https – der Browser erlaubt dann nur https://');
  if (hook && !ws) hints.push('Ein Webhook kann nicht antworten: Aufnahmen gelten dann als „gesendet“, nie als bestätigt');
  return { problems, hints };
}

/** Geheimnisse aus einem Text entfernen, bevor er ins Protokoll kommt. */
export function redact(text, secrets = []) {
  let s = String(text ?? '');
  for (const x of secrets) if (x && String(x).length >= 3) s = s.split(String(x)).join('•••').split(encodeURIComponent(String(x))).join('•••');
  return s.replace(/([?&](?:token|key|secret|password)=)[^&\s]+/gi, '$1•••').replace(/(\/\/)[^/@\s]+@/g, '$1•••@');
}
