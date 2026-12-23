// Datensicherung: alle DartKamm-Daten (Spieler, Statistik, Verlauf, Kalibrierungen, Einstellungen,
// Messdaten) als eine Datei exportieren und wieder einspielen – ersetzen oder zusammenführen.

export const BACKUP_FORMAT = 'dartcam-backup-v1';
// Gerätebezogene Schlüssel, die beim Einspielen nie überschrieben werden
// (deviceId = Kennung dieses Geräts, match = hier gerade laufendes Spiel, pairCode/pairToken = Kopplungscode dieses
// Geräts: Hätten zwei Geräte denselben, nähmen sie sich gegenseitig die Kameras weg)
const DEVICE_KEYS = new Set(['deviceId', 'match', 'pairCode', 'pairToken', 'transfer', 'transferLog']);

/** @param {Record<string, any>} data alle Einträge (Schlüssel ohne Präfix „dartcam.“, Werte bereits geparst) */
export function createBackup(data, meta = {}) {
  // Schlüssel dieses Geräts und offene Übertragungen gehören nicht in eine Datei, die man weitergibt
  const { pairToken: _, transfer: _q, transferLog: _l, ...rest } = data;
  if (isObj(rest.settings)) { const { token: _t, ...settings } = rest.settings; rest.settings = settings; } // ebenso der Token der Schnittstelle
  return { format: BACKUP_FORMAT, app: 'DartKamm', createdAt: new Date().toISOString(), ...meta, data: rest };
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

// Eine Sicherung kann von einem anderen Gerät (oder einer anderen Person) stammen. Was später in Tabellen
// angezeigt wird, muss deshalb den erwarteten Typ haben: Zahlen als Zahlen, Kennungen ohne Sonderzeichen,
// Texte kurz und als Text – sonst könnte eine präparierte Datei HTML einschleusen oder die Anzeige abstürzen lassen.
const ID_RE = /^[A-Za-z0-9_.:-]{1,64}$/;
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v, max = 40) => (typeof v === 'string' ? v.slice(0, max) : v == null ? undefined : String(v).slice(0, max));
const idOrNull = (v) => (typeof v === 'string' && ID_RE.test(v) ? v : null);

/** Statistik eines Spielers: nur Zahlen (bzw. null), Trainingswerte je bekanntem Modus. */
function cleanStats(st) {
  const out = {};
  if (!isObj(st)) return out;
  for (const [k, v] of Object.entries(st)) {
    if (k === 'training') {
      if (!isObj(v)) continue;
      out.training = {};
      for (const [m, t] of Object.entries(v)) {
        if (ID_RE.test(m) && isObj(t)) out.training[m] = { matches: num(t.matches) ?? 0, wins: num(t.wins) ?? 0, solo: num(t.solo) ?? 0, best: num(t.best) };
      }
    } else if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    else if (v === null) out[k] = null;
  }
  return out;
}

const HISTORY_NUM = ['startScore', 'legsToWin', 'setsToWin', 'winner', 'coStart', 'shRounds', 'hsRounds', 'ctRounds', 'ctVisits'];
const HISTORY_PLAYER_NUM = ['legs', 'sets', 'average', 'first9', 'darts', 's180', 'highestCheckout', 'checkoutPct', 'hitRate', 'bestLeg', 'mpr', 'result', 'successes', 'attempts', 'dartsPerCheckout', 'bot'];

/** Spielverlauf-Eintrag auf die bekannten Felder mit passenden Typen bringen. */
function cleanHistory(h) {
  const out = {
    id: h.id, date: typeof h.date === 'string' && !Number.isNaN(Date.parse(h.date)) ? h.date : new Date(0).toISOString(),
    mode: typeof h.mode === 'string' && ID_RE.test(h.mode) ? h.mode : 'x01',
    outMode: ['double', 'master', 'single'].includes(h.outMode) ? h.outMode : 'double',
    atcHit: ['any', 'double', 'triple'].includes(h.atcHit) ? h.atcHit : undefined, atcBull: !!h.atcBull, atcJump: !!h.atcJump,
    cricketVariant: h.cricketVariant === 'cutthroat' ? 'cutthroat' : h.cricketVariant === undefined ? undefined : 'standard',
    bobsBull: typeof h.bobsBull === 'boolean' ? h.bobsBull : undefined,
    ctRange: ['all', 'low', 'mid', 'high'].includes(h.ctRange) ? h.ctRange : undefined,
  };
  for (const k of HISTORY_NUM) out[k] = num(h[k]);
  out.players = (Array.isArray(h.players) ? h.players : []).filter(isObj).slice(0, 8).map((p) => {
    const q = { name: str(p.name, 40) ?? '?', profileId: idOrNull(p.profileId), external: p.external === true || undefined };
    for (const k of HISTORY_PLAYER_NUM) q[k] = num(p[k]);
    return q;
  });
  return out;
}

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
      const players = (Array.isArray(v.players) ? v.players : []).filter((p) => keep(isObj(p) && idOrNull(p.id) && typeof p.name === 'string' && p.name.trim()))
        .map((p) => ({
          id: p.id,
          name: p.name.trim().slice(0, 20),
          createdAt: typeof p.createdAt === 'string' ? p.createdAt.slice(0, 40) : undefined,
          stats: cleanStats(p.stats),
          throws: (Array.isArray(p.throws) ? p.throws : []).filter((t) => keep(isPoint(t)))
            .map((t) => ({ m: str(t.m, 64), x: t.x, y: t.y, n: str(t.n, 8), s: str(t.s, 16) })).slice(-MAX_THROWS),
        }));
      const history = (Array.isArray(v.history) ? v.history : []).filter((h) => keep(isObj(h) && idOrNull(h.id))).map(cleanHistory);
      out.players = { players, history };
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
  // Der Token steht nicht in der Sicherung. Behalten nur für dieselbe Adresse – sonst ginge er an einen fremden Empfänger.
  const old = current.settings, neu = out.settings;
  if (isObj(neu) && isObj(old) && old.token && !neu.token && neu.wsUrl === old.wsUrl && neu.webhookUrl === old.webhookUrl) out.settings = { ...neu, token: old.token };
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
  const history = [...byId.values()].sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 1000);
  return { players, history };
}

function mergeMeasure(cur, inc) {
  if (!cur) return inc;
  if (!inc) return cur;
  const ids = new Set((cur.records || []).map((r) => r.rid));
  return { ...cur, records: [...(cur.records || []), ...(inc.records || []).filter((r) => !ids.has(r.rid))] };
}
