// Zentrale Kameraliste des Hauptgeräts (iPad): alle Kameras an einer Stelle – Kamera dieses Geräts,
// USB-Kameras am Hub und gekoppelte Zusatzgeräte (iPhone mit DartKamm).
//
// Dieses Modul ist reine Logik ohne DOM: gespeicherte Einstellungen je Kamera (Rolle, Live-Übertragung,
// „In der App deaktiviert“), bekannte Zusatzgeräte (auch wenn gerade offline), ehrliche Statustexte aus
// den tatsächlich gemeldeten Zuständen und die Planung der „Alle …“-Aktionen.
// Das Starten/Stoppen selbst macht die App mit den vorhandenen Bausteinen (CameraNode, LocalCamSet,
// Verbindung zum iPhone) – es gibt kein zweites Kamerasystem.

export const KINDS = {
  main: 'Kamera dieses Geräts',
  usb: 'USB-Kamera (Hub/Kabel)',
  companion: 'Zusatzgerät mit DartKamm (WLAN)',
};

export const ROLES = {
  score: 'Wertungskamera',
  check: 'Kontrollkamera',
  view: 'Übersichtskamera',
};

export const ROLE_HELP = {
  score: 'Ihre Treffer zählen (zusammen mit den anderen Wertungskameras).',
  check: 'Stimmt bei der Auswertung mit. Sieht nur sie einen Dart, wird er nicht automatisch gewertet, sondern zur Auswahl angeboten.',
  view: 'Nur Bild (Übersicht/Livebild) – ihre Erkennung wird nicht verwendet.',
};

const DEFAULT_PREFS = { enabled: true, role: 'score', live: true, exclude: false, name: '', preview: true };
const MAX_KNOWN = 12;
export const STALE_MS = 5000; // so lange ohne neue Bilder → „Videoverbindung unterbrochen“

export class CameraRegistry {
  /** @param {{get:Function, set:Function}} store */
  constructor(store, key = 'camRegistry') {
    this.store = store;
    this.key = key;
    const saved = store.get(key, null) || {};
    this.data = {
      prefs: saved.prefs && typeof saved.prefs === 'object' ? saved.prefs : {},
      known: saved.known && typeof saved.known === 'object' ? saved.known : {},
    };
  }

  persist() { this.store.set(this.key, this.data); }

  /** Gespeicherte Einstellungen einer Kamera (mit Standardwerten). */
  prefs(id) {
    const p = { ...DEFAULT_PREFS, ...(this.data.prefs[id] || {}) };
    if (!ROLES[p.role]) p.role = 'score';
    return p;
  }

  /** Einstellungen ändern – nur bekannte Felder mit gültigen Werten. Gibt die neuen Einstellungen zurück. */
  set(id, patch = {}) {
    const cur = { ...(this.data.prefs[id] || {}) };
    if ('enabled' in patch) cur.enabled = !!patch.enabled;
    if ('live' in patch) cur.live = !!patch.live;
    if ('exclude' in patch) cur.exclude = !!patch.exclude;
    if ('preview' in patch) cur.preview = !!patch.preview;
    if ('role' in patch && ROLES[patch.role]) cur.role = patch.role;
    if ('name' in patch) cur.name = String(patch.name || '').trim().slice(0, 30);
    if ('res' in patch) cur.res = ['hd', '4k'].includes(patch.res) ? patch.res : undefined;
    this.data.prefs[id] = cur;
    this.persist();
    return this.prefs(id);
  }

  /** Ein Zusatzgerät merken (damit es auch offline in der Liste steht). Kein Duplikat je Kennung. */
  remember(id, { kind = 'companion', name = '' } = {}) {
    if (!id) return;
    this.data.known[id] = { kind, name: String(name).slice(0, 30), lastSeen: Date.now() };
    const ids = Object.keys(this.data.known);
    if (ids.length > MAX_KNOWN) {
      ids.sort((a, b) => this.data.known[a].lastSeen - this.data.known[b].lastSeen);
      for (const old of ids.slice(0, ids.length - MAX_KNOWN)) delete this.data.known[old];
    }
    this.persist();
  }

  /** Kamera vergessen: aus der Liste und ihre Einstellungen löschen. */
  forget(id) {
    delete this.data.known[id];
    delete this.data.prefs[id];
    this.persist();
  }

  known() {
    return Object.entries(this.data.known).map(([id, k]) => ({ id, ...k }));
  }

  /** Darf diese Kamera an der Auswertung teilnehmen – und wie? 'score' | 'check' | null */
  scoring(id) {
    const p = this.prefs(id);
    if (!p.enabled || p.role === 'view') return null;
    return p.role;
  }

  /** Wird ihr Bild an Gegner/Zuschauer übertragen? */
  live(id) {
    const p = this.prefs(id);
    return p.enabled && p.live;
  }
}

/**
 * Statustext aus den tatsächlich gemeldeten Zuständen – nie geraten.
 * @param {object} c
 *   kind: 'main'|'usb'|'companion' · enabled · present (Gerät da / Steuerverbindung steht)
 *   starting · video (Videospur bzw. Livebild vorhanden) · frames (Bilder pro Sekunde, null = unbekannt)
 *   lastFrameAge (ms seit dem letzten Bild, null = unbekannt) · calibrated · moved · resChanged
 *   hidden (Zusatzgerät im Hintergrund) · ack (Zusatzgerät hat „angehalten“ bzw. „läuft“ bestätigt: 'stopped'|'running'|null)
 *   waitMsg (Hinweis der USB-Verwaltung) · stopped (vom Nutzer gestoppt, aber aktiviert) · error
 * @returns {{text:string, tone:'ok'|'warn'|'bad'|'off', video:string, control:string|null}}
 */
export function describe(c) {
  const control = c.kind === 'companion' ? (c.present ? 'verbunden' : 'nicht verbunden') : null;
  const stale = c.video && ((c.frames === 0) || (c.lastFrameAge != null && c.lastFrameAge > STALE_MS));
  const video = !c.video ? 'kein Video' : c.hidden ? 'angehalten (Gerät im Hintergrund)' : stale ? 'unterbrochen' : 'Bilder kommen an';
  const out = (text, tone) => ({ text, tone, video, control });

  if (!c.enabled) {
    if (c.kind === 'companion' && c.present) {
      if (c.ack === 'stopped') return out('Kamera ist in der App deaktiviert – Aufnahme am Zusatzgerät angehalten', 'off');
      return out('Kamera ist in der App deaktiviert – Zusatzgerät hat das Anhalten noch nicht bestätigt (Treffer werden ignoriert)', 'off');
    }
    return out('Kamera ist in der App deaktiviert', 'off');
  }
  if (c.error) return out(c.error, 'bad');
  if (c.starting) return out('Kamera wird verbunden …', 'warn');
  if (!c.present) {
    if (c.stopped) return out('Kamera ist aus', 'off');
    if (c.kind === 'companion') return out('Kamera nicht erreichbar – am Zusatzgerät DartKamm → „Zusatzkamera“ öffnen', 'bad');
    if (c.kind === 'usb') return out(c.waitMsg || 'Kamera nicht angeschlossen', 'bad');
    return out('Kamera ist aus', 'off');
  }
  if (c.kind === 'companion' && c.ack === 'stopped') return out('Aufnahme am Zusatzgerät angehalten – „Kamera aktivieren“ startet sie wieder', 'warn');
  if (!c.video) return out(c.kind === 'companion' ? 'Verbunden – noch kein Video' : 'Kamera wird verbunden …', 'warn');
  if (c.hidden) return out('Videoverbindung unterbrochen – Zusatzgerät ist im Hintergrund', 'bad');
  if (stale) return out('Videoverbindung unterbrochen', 'bad');
  if (c.moved) return out('Kamera wurde bewegt – Kalibrierung erforderlich', 'warn');
  if (!c.calibrated) return out('Kalibrierung erforderlich', 'warn');
  if (c.resChanged) return out('Auflösung hat sich geändert – Kalibrierung prüfen', 'warn');
  return out('Kamera ist verbunden', 'ok');
}

/**
 * „Alle …“-Aktionen planen. Kameras mit „von Alle-Aktionen ausnehmen“ bleiben unberührt.
 * @param {'enableAll'|'disableExtras'|'connectAll'|'disconnectAll'} action
 * @param {{id:string, kind:string, enabled:boolean, running:boolean, exclude?:boolean}[]} cams
 * @returns {{id:string, op:'enable'|'disable'|'start'|'stop'}[]}
 */
export function planGlobal(action, cams) {
  const plan = [];
  for (const c of cams) {
    if (c.exclude) continue;
    if (action === 'enableAll' && !c.enabled) plan.push({ id: c.id, op: 'enable' });
    else if (action === 'disableExtras' && c.kind !== 'main' && c.enabled) plan.push({ id: c.id, op: 'disable' });
    else if (action === 'connectAll' && c.enabled && !c.running) plan.push({ id: c.id, op: 'start' });
    else if (action === 'disconnectAll' && c.running) plan.push({ id: c.id, op: 'stop' });
  }
  return plan;
}

/**
 * Wertungskamera(s) weggefallen? Liefert die Namen der Kameras, die eben noch gewertet haben und jetzt
 * kein Bild mehr liefern – für eine deutliche Warnung (es wird nie still auf eine andere Kamera umgestellt;
 * jede Kamera wertet nur mit ihrer eigenen Kalibrierung).
 * Vom Nutzer deaktivierte oder umgestellte Kameras zählen nicht als „weggefallen“.
 * @param {Map<string,{name:string, ok:boolean, wanted?:boolean}>} before  Stand vorher (ok = wertet gerade)
 * @param {Map<string,{name:string, ok:boolean, wanted?:boolean}>} now  wanted = soll laut Nutzer werten
 */
export function lostScorers(before, now) {
  const lost = [];
  for (const [id, b] of before) {
    const n = now.get(id);
    if (b.ok && !n?.ok && (n ? n.wanted !== false : true)) lost.push(b.name);
  }
  return lost;
}

/**
 * Stammt ein Treffer nur von Kontrollkameras (keine Wertungskamera dabei)? Dann wird er nicht automatisch
 * gewertet, sondern zur Auswahl angeboten.
 * @param {{camId:string}[]} dets  die für das Ergebnis verwendeten Erkennungen
 * @param {(camId:string) => ('score'|'check'|null)} roleOf
 */
export function checkOnly(dets, roleOf) {
  return dets.length > 0 && !dets.some((d) => roleOf(d.camId) === 'score');
}

/**
 * Manuell eingegebene Kameraadresse prüfen. Ein Browser kann nur Videoquellen auswerten, die er selbst
 * öffnen darf: Kameras des Geräts (auch USB) und WebRTC-Verbindungen (Zusatzgerät mit DartKamm).
 * Es wird nie eine Adresse „hinzugefügt“, die danach nicht funktioniert.
 * @returns {{ok:false, reason:string}}
 */
export function checkAddress(input) {
  const raw = String(input || '').trim();
  if (!raw) return { ok: false, reason: 'Bitte eine Adresse eingeben, z. B. rtsp://192.168.1.20/stream.' };
  let url;
  try { url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `http://${raw}`); } catch { url = null; }
  if (!url || !url.hostname) return { ok: false, reason: 'Keine gültige Adresse.' };
  const proto = url.protocol.replace(':', '').toLowerCase();
  if (proto === 'rtsp' || proto === 'rtsps' || proto === 'rtmp' || proto === 'udp' || proto === 'srt') {
    return { ok: false, reason: `${proto.toUpperCase()} kann ein Browser (auch Safari auf dem iPad) nicht öffnen. Diese Kamera lässt sich nur über USB (Webcam-Modus/UVC) oder einen HDMI-Capture-Adapter an DartKamm anschließen.` };
  }
  if (proto === 'http') {
    return { ok: false, reason: 'Unverschlüsselte Adressen (http) blockiert der Browser auf einer https-Seite wie DartKamm. Außerdem darf er das Bild einer fremden Adresse nicht auswerten. Kamera stattdessen per USB/HDMI-Capture anschließen oder ein Zusatzgerät mit DartKamm verwenden.' };
  }
  if (proto === 'https') {
    return { ok: false, reason: 'Das Bild einer fremden Netzwerkadresse darf der Browser nicht auswerten (Sicherheitsregel für Webseiten). Unterstützt sind Kameras am Gerät (eingebaut, USB, HDMI-Capture) und Zusatzgeräte mit DartKamm im selben WLAN.' };
  }
  return { ok: false, reason: `Das Protokoll „${proto}“ wird nicht unterstützt.` };
}
