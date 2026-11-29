// Datensicherung: alle DartKamm-Daten (Spieler, Statistik, Verlauf, Kalibrierungen, Einstellungen,
// Messdaten) als eine Datei exportieren und wieder einspielen – ersetzen oder zusammenführen.

export const BACKUP_FORMAT = 'dartcam-backup-v1';
// Gerätebezogene Schlüssel, die beim Einspielen nie überschrieben werden
// (deviceId = Kennung dieses Geräts, match = hier gerade laufendes Spiel)
const DEVICE_KEYS = new Set(['deviceId', 'match']);

/** @param {Record<string, any>} data alle Einträge (Schlüssel ohne Präfix „dartcam.“, Werte bereits geparst) */
export function createBackup(data, meta = {}) {
  return { format: BACKUP_FORMAT, app: 'DartKamm', createdAt: new Date().toISOString(), ...meta, data };
}

/** Datei prüfen und Inhalt zusammenfassen. Wirft bei ungültigen Dateien eine verständliche Meldung. */
export function parseBackup(text) {
  let b;
  try { b = JSON.parse(text); } catch { throw new Error('Die Datei ist keine gültige DartKamm-Sicherung (kein JSON).'); }
  if (!b || b.format !== BACKUP_FORMAT || typeof b.data !== 'object' || !b.data || Array.isArray(b.data)) {
    throw new Error('Die Datei ist keine DartKamm-Sicherung.');
  }
  const { data, skipped } = sanitizeData(b.data);
  return { backup: { ...b, data }, summary: { ...summarize(data), skipped } };
}

const MAX_THROWS = 4000; // wie in players.js
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isPoint = (p) => isObj(p) && Number.isFinite(p.x) && Number.isFinite(p.y);

/**
 * Beschädigte oder fremde Einträge aussortieren, bevor irgendetwas gespeichert wird – eine kaputte
 * Datei darf die App nie dauerhaft stören. Gültiges wird vollständig übernommen.
 * @returns {{data: Record<string, any>, skipped: number}}
 */
export function sanitizeData(input) {
  let skipped = 0;
  const keep = (ok) => { if (!ok) skipped++; return ok; };
  const out = {};
  for (const [k, v] of Object.entries(input)) {
    if (k === 'players') {
      if (!keep(isObj(v))) continue;
      const players = (Array.isArray(v.players) ? v.players : []).filter((p) => keep(isObj(p) && typeof p.id === 'string' && p.id && typeof p.name === 'string' && p.name.trim()))
        .map((p) => ({
          ...p,
          name: p.name.trim().slice(0, 20),
          stats: isObj(p.stats) ? p.stats : {},
          throws: (Array.isArray(p.throws) ? p.throws : []).filter((t) => keep(isPoint(t))).slice(-MAX_THROWS),
        }));
      const history = (Array.isArray(v.history) ? v.history : []).filter((h) => keep(isObj(h) && typeof h.id === 'string'))
        .map((h) => (Array.isArray(h.players) ? h : { ...h, players: [] }));
      out.players = { ...v, players, history };
    } else if (k === 'measure') {
      if (!keep(isObj(v))) continue;
      out.measure = { ...v, records: (Array.isArray(v.records) ? v.records : []).filter((r) => keep(isObj(r) && typeof r.rid === 'string')) };
    } else if (k.startsWith('calib.')) {
      const pts = Array.isArray(v) ? v : v?.points;
      if (keep(Array.isArray(pts) && pts.length === 4 && pts.every(isPoint))) out[k] = v;
    } else if (k === 'settings') {
      if (keep(isObj(v))) out[k] = v;
    } else {
      out[k] = v;
    }
  }
  return { data: out, skipped };
}

export function summarize(data) {
  const players = data.players?.players || [];
  return {
    players: players.length,
    playerNames: players.map((p) => p.name),
    matches: (data.players?.history || []).length,
    throws: players.reduce((a, p) => a + (p.throws?.length || 0), 0),
    calibrations: Object.keys(data).filter((k) => k.startsWith('calib.')).length,
    measureRecords: data.measure?.records?.length || 0,
    hasSettings: !!data.settings,
  };
}

/**
 * Ersetzen: alle Daten aus der Sicherung, nur gerätebezogene Werte bleiben.
 * @returns {Record<string, any>} neuer Gesamtstand
 */
export function replaceData(current, incoming) {
  const out = {};
  for (const [k, v] of Object.entries(incoming)) if (!DEVICE_KEYS.has(k)) out[k] = v;
  for (const k of DEVICE_KEYS) if (k in current) out[k] = current[k];
  return out;
}

/**
 * Zusammenführen: nichts Vorhandenes geht verloren.
 *  • Spieler: nach ID; vorhandene behalten ihre Statistik, Wurfpositionen werden vereinigt
 *  • Spielverlauf: Vereinigung nach Spiel-ID, neueste zuerst
 *  • Messdaten: Vereinigung nach Wurf-ID
 *  • Kalibrierungen und Einstellungen: nur ergänzt, wenn hier noch nicht vorhanden
 */
export function mergeData(current, incoming) {
  const out = { ...current };
  for (const [k, v] of Object.entries(incoming)) {
    if (DEVICE_KEYS.has(k)) continue;
    if (k === 'players') out.players = mergePlayers(current.players, v);
    else if (k === 'measure') out.measure = mergeMeasure(current.measure, v);
    else if (!(k in current)) out[k] = v;
  }
  return out;
}

function mergePlayers(cur = { players: [], history: [] }, inc = { players: [], history: [] }) {
  const players = (cur.players || []).map((p) => ({ ...p }));
  for (const ip of inc.players || []) {
    const mine = players.find((p) => p.id === ip.id);
    if (!mine) {
      // gleicher Name, andere ID: als eigener Spieler mit Kennzeichnung übernehmen
      const taken = (n) => players.some((p) => p.name.toLowerCase() === n.toLowerCase());
      let name = ip.name;
      for (let k = 1; taken(name); k++) name = `${ip.name.slice(0, 11)} (Import${k > 1 ? ' ' + k : ''})`;
      players.push(name === ip.name ? ip : { ...ip, name });
    } else {
      const seen = new Set((mine.throws || []).map((t) => `${t.m}|${t.x}|${t.y}|${t.n}`));
      mine.throws = [...(mine.throws || []), ...(ip.throws || []).filter((t) => !seen.has(`${t.m}|${t.x}|${t.y}|${t.n}`))].slice(-MAX_THROWS);
    }
  }
  const byId = new Map();
  for (const h of [...(cur.history || []), ...(inc.history || [])]) if (!byId.has(h.id)) byId.set(h.id, h);
  const history = [...byId.values()].sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 200);
  return { players, history };
}

function mergeMeasure(cur, inc) {
  if (!cur) return inc;
  if (!inc) return cur;
  const ids = new Set((cur.records || []).map((r) => r.rid));
  return { ...cur, records: [...(cur.records || []), ...(inc.records || []).filter((r) => !ids.has(r.rid))] };
}
