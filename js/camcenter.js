// „Alle Kameras“: zentrale Kameraverwaltung am Hauptgerät (iPad).
// Zeigt jede bekannte Kamera als Karte – Kamera dieses Geräts, USB-Kameras am Hub, gekoppelte Zusatzgeräte –
// mit echtem Status, Livebild (pausierbar, groß), Ein/Aus, Einstellungen und den „Alle …“-Aktionen.
//
// Das Modul steuert keine Kamera selbst. Die App liefert über `source` die Liste mit den tatsächlich
// gemeldeten Zuständen und führt die Befehle mit den vorhandenen Bausteinen aus (CameraNode, LocalCamSet,
// Verbindung zum Zusatzgerät). Angezeigt wird nur, was wirklich bekannt ist.

import { KINDS, ROLES, ROLE_HELP, describe, planGlobal, checkAddress } from './camregistry.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDate = (t) => new Date(t).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

// Knöpfe mit wechselndem Text sind immer so breit wie ihr längster Text: Beim Umschalten springt die
// Knopfzeile nicht um, und ein schneller zweiter Tipp trifft wieder denselben Knopf (iPad, Finger).
const CONN_LABELS = ['Kamera verbinden', 'Kamera trennen', 'Aufnahme starten', 'Aufnahme anhalten'];
const PREVIEW_LABELS = ['Vorschau pausieren', 'Vorschau fortsetzen'];
function setLabel(btn, labels, current) {
  const key = labels.join('|');
  if (btn.dataset.labels !== key) {
    btn.dataset.labels = key;
    btn.innerHTML = `<span class="cc-stack">${labels.map((l) => `<span>${esc(l)}</span>`).join('')}</span>`;
  }
  for (const s of btn.querySelectorAll('.cc-stack > span')) s.classList.toggle('on', s.textContent === current);
}

const GLOBAL = {
  enableAll: 'Alle Kameras aktivieren',
  disableExtras: 'Alle Zusatzkameras deaktivieren',
  connectAll: 'Alle Kameras verbinden',
  disconnectAll: 'Alle Verbindungen trennen',
  rescan: 'Alle Kameras neu suchen',
};

export class CamCenter {
  /**
   * @param {object} o
   * @param {HTMLElement} o.root
   * @param {import('./camregistry.js').CameraRegistry} o.registry
   * @param {object} o.source Verbindung zur App:
   *   list() → Kameras mit gemeldetem Zustand · act(id, op, arg) → Promise · rescan() → Promise
   *   addUsb() · pairCode() → string · showPairing()
   * @param {(msg:string, ms?:number) => void} o.toast
   * @param {(msg:string) => boolean} [o.confirm]
   */
  constructor({ root, registry, source, toast, confirm: confirmFn = (m) => globalThis.confirm(m) }) {
    this.root = root;
    this.reg = registry;
    this.src = source;
    this.toast = toast;
    this.confirm = confirmFn;
    this.cards = new Map(); // id → {el, video, stream}
    this.busy = new Set();  // Kameras, für die gerade ein Befehl läuft (schnelles Mehrfachtippen)
    this.pending = new Map(); // id → gewünschter Ein/Aus-Zustand, solange der Befehl läuft
    this.dlgId = null;
    this.bigId = null;
  }

  mount() {
    this.root.innerHTML = `
      <div class="cc-head-row">
        <h3>Alle Kameras</h3>
        <span class="muted small" id="cc-summary"></span>
      </div>
      <div class="cc-global" role="group" aria-label="Aktionen für alle Kameras">
        ${Object.entries(GLOBAL).map(([k, t]) => `<button type="button" class="btn small${k === 'disconnectAll' ? ' ghost' : ''}" data-global="${k}">${t}</button>`).join('')}
      </div>
      <p class="muted small cc-note" id="cc-global-note">„Alle …“ überspringt Kameras mit „Von Alle-Aktionen ausnehmen“. „Alle Zusatzkameras deaktivieren“ lässt die Kamera dieses Geräts immer an.</p>
      <div class="cc-grid" id="cc-grid"></div>
      <details class="cc-add" id="cc-add">
        <summary>Kamera hinzufügen</summary>
        <div class="cc-add-body">
          <section>
            <h4>USB-Kamera, Hub oder HDMI-Capture</h4>
            <p class="small">Webcam, Actioncam im Webcam-Modus (UVC) oder HDMI-Capture-Adapter an den USB-C-Anschluss bzw. Hub stecken, dann:</p>
            <button type="button" class="btn small" data-add="usb">USB-Kamera hinzufügen</button>
            <p class="muted small">Funktioniert nur, wenn das Gerät die Kamera als normale Kamera meldet (iPadOS 17 oder neuer). Manche Geräte geben im Browser nur eine Kamera gleichzeitig frei – die App sagt dann Bescheid.</p>
          </section>
          <section>
            <h4>iPhone/iPad als Zusatzkamera (WLAN)</h4>
            <p class="small">Auf dem anderen Gerät DartKamm öffnen → „Zusatzkamera“ → Code <b class="cc-code" id="cc-code">…</b> eingeben oder den QR-Code scannen.</p>
            <button type="button" class="btn small ghost" data-add="pair">QR-Code zeigen</button>
            <p class="muted small">Das Zusatzgerät muss DartKamm geöffnet haben – ohne die App lässt sich seine Kamera nicht vom iPad steuern. Video läuft direkt im WLAN zwischen den Geräten. Für die Kopplung wird ein Vermittlungsdienst gebraucht (Standard: über das Internet; ohne Internet einen eigenen Dienst im Heimnetz unter Einstellungen → Verbindung eintragen).</p>
          </section>
          <section>
            <h4>GoPro und andere Actioncams</h4>
            <p class="small">Per USB im Webcam-Modus oder über einen HDMI-Capture-Adapter wie eine USB-Kamera hinzufügen. Das WLAN-Video einer GoPro (eigenes Kamera-WLAN, RTSP/UDP) kann ein Browser nicht öffnen.
            Bluetooth dient nur zur Steuerung (Aufnahme, Akku, Status) – siehe „Bluetooth-Geräte“ weiter unten, nicht für das Bild.</p>
          </section>
          <section>
            <h4>Netzwerkkamera per Adresse</h4>
            <div class="row">
              <input type="text" id="cc-addr" placeholder="z. B. rtsp://192.168.1.20/stream" autocomplete="off" autocapitalize="off" spellcheck="false">
              <button type="button" class="btn small" data-add="addr">Prüfen</button>
            </div>
            <p class="small" id="cc-addr-result" role="status"></p>
          </section>
        </div>
      </details>
      <dialog class="cc-dialog" id="cc-dialog"><form method="dialog" class="cc-dlg-body" id="cc-dlg-body"></form></dialog>
      <dialog class="cc-dialog cc-big" id="cc-big">
        <form method="dialog">
          <div class="cc-big-head"><b id="cc-big-name"></b><button class="btn small ghost" value="close">Schließen</button></div>
          <div class="cc-big-video"><video playsinline muted autoplay></video><span class="cc-thumb-label" id="cc-big-label"></span></div>
          <p class="small" id="cc-big-status"></p>
        </form>
      </dialog>`;
    this.grid = this.root.querySelector('#cc-grid');
    this.dlg = this.root.querySelector('#cc-dialog');
    this.big = this.root.querySelector('#cc-big');
    this.big.addEventListener('close', () => { this.big.querySelector('video').srcObject = null; this.bigId = null; });
    this.dlg.addEventListener('close', () => { this.dlgId = null; });
    this.root.addEventListener('click', (e) => this.onClick(e));
    this.root.addEventListener('change', (e) => this.onChange(e));
    this.render();
  }

  /** Alle Kameras mit Einstellungen und ehrlichem Status. */
  entries() {
    return this.src.list().map((e) => {
      const prefs = this.reg.prefs(e.id);
      return { ...e, prefs, label: prefs.name || e.name, st: describe({ ...e, enabled: prefs.enabled }) };
    });
  }

  entry(id) { return this.entries().find((e) => e.id === id); }

  render() {
    if (!this.grid) return;
    const list = this.entries();
    const ids = new Set(list.map((e) => e.id));
    for (const [id, c] of this.cards) if (!ids.has(id)) { c.video.srcObject = null; c.el.remove(); this.cards.delete(id); }
    for (const e of list) this.renderCard(e);
    // Reihenfolge: dieses Gerät, USB, Zusatzgeräte
    const order = { main: 0, usb: 1, companion: 2 };
    // Nur Karten verschieben, die falsch liegen: Wird eine Karte zwischen Drücken und Loslassen neu eingehängt, geht der Tipp verloren
    [...list].sort((a, b) => order[a.kind] - order[b.kind]).forEach((e, i) => {
      const { el } = this.cards.get(e.id);
      const at = this.grid.children[i] || null;
      if (at !== el) this.grid.insertBefore(el, at);
    });
    const on = list.filter((e) => e.prefs.enabled).length;
    const ok = list.filter((e) => e.st.tone === 'ok').length;
    const scoring = list.filter((e) => e.used === 'score').length;
    this.root.querySelector('#cc-summary').textContent = `${list.length} ${list.length === 1 ? 'Kamera' : 'Kameras'} · ${on} aktiviert · ${ok} bereit · ${scoring} ${scoring === 1 ? 'wertet' : 'werten'}`;
    this.root.querySelector('#cc-code').textContent = this.src.pairCode?.() || '…';
    if (this.dlgId && this.dlg.open) this.refreshDialogStatus();
    if (this.bigId && this.big.open) this.renderBig();
  }

  renderCard(e) {
    let c = this.cards.get(e.id);
    if (!c) {
      const el = document.createElement('article');
      el.className = 'cc-card';
      el.dataset.id = e.id;
      el.innerHTML = `
        <div class="cc-thumb"><video playsinline muted autoplay></video><span class="cc-thumb-label"></span></div>
        <div class="cc-title"><b class="cc-name"></b><small class="cc-kind"></small></div>
        <div class="cc-actions">
          <label class="cc-switch"><input type="checkbox" data-act="enabled"><span>Aktiv</span></label>
          <button type="button" class="btn small" data-act="conn"></button>
          <button type="button" class="btn small ghost" data-act="settings">Einstellungen</button>
          <button type="button" class="btn small ghost" data-act="big">Groß</button>
          <button type="button" class="btn small ghost" data-act="preview"></button>
        </div>
        <p class="cc-status" role="status"></p>
        <dl class="cc-facts"></dl>`;
      c = { el, video: el.querySelector('video'), stream: null };
      this.cards.set(e.id, c);
    }
    const { el } = c;
    el.className = `cc-card tone-${e.st.tone}${e.kind === 'main' ? ' cc-main' : ''}`;
    el.querySelector('.cc-name').textContent = e.label;
    el.querySelector('.cc-kind').textContent = KINDS[e.kind] + (e.kind === 'main' ? ' · Hauptkamera' : '');
    el.querySelector('.cc-status').textContent = e.st.text;
    el.querySelector('.cc-facts').innerHTML = this.facts(e).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
    const sw = el.querySelector('[data-act="enabled"]');
    sw.checked = this.pending.has(e.id) ? this.pending.get(e.id) : e.prefs.enabled;
    sw.disabled = this.busy.has(e.id);
    const conn = el.querySelector('[data-act="conn"]');
    if (e.kind === 'companion') {
      setLabel(conn, CONN_LABELS, e.running ? 'Aufnahme anhalten' : 'Aufnahme starten');
      conn.disabled = !e.present || !e.prefs.enabled || this.busy.has(e.id);
      conn.title = !e.present ? 'Zusatzgerät nicht verbunden' : '';
    } else {
      setLabel(conn, CONN_LABELS, e.running ? 'Kamera trennen' : 'Kamera verbinden');
      conn.disabled = !e.prefs.enabled || this.busy.has(e.id);
      conn.title = !e.prefs.enabled ? 'Kamera ist in der App deaktiviert' : '';
    }
    setLabel(el.querySelector('[data-act="preview"]'), PREVIEW_LABELS, e.prefs.preview ? 'Vorschau pausieren' : 'Vorschau fortsetzen');
    el.querySelector('[data-act="big"]').disabled = !e.stream;
    this.setThumb(c, e);
  }

  /** Vorschau: gleiche Videospur wie die Erkennung (keine zweite Aufnahme). Pausiert = Bild aus, Kamera läuft weiter. */
  setThumb(c, e) {
    const show = e.prefs.enabled && e.prefs.preview && e.stream ? e.stream : null;
    if (c.stream !== show) {
      c.stream = show;
      c.video.srcObject = show;
      if (show) c.video.play?.().catch(() => {});
    }
    c.el.querySelector('.cc-thumb-label').textContent = this.thumbLabel(e);
    c.el.querySelector('.cc-thumb').classList.toggle('empty', !show);
  }

  thumbLabel(e) {
    if (!e.prefs.enabled) return 'Deaktiviert – kein Bild';
    if (!e.stream) return e.kind === 'companion' && e.present ? 'Kein Livebild vom Zusatzgerät' : 'Kein Livebild';
    if (!e.prefs.preview) return 'Vorschau pausiert – Kamera läuft weiter';
    if (e.st.video === 'unterbrochen') return 'Livebild steht – keine neuen Bilder';
    if (e.hidden) return 'Bild angehalten (Gerät im Hintergrund)';
    return 'Livebild';
  }

  facts(e) {
    const f = [];
    f.push(['Rolle', ROLES[e.prefs.role] + (e.prefs.live ? ' · Live-Kamera' : '')]);
    f.push(['Video', e.st.video]);
    // Gleiche Zeilen in jedem Zustand (fehlender Wert = „–“), damit die Karten beim Umschalten nicht springen
    if (e.st.control) f.push(['Steuerverbindung', e.st.control]);
    if (e.kind === 'companion') f.push(['Antwortzeit', e.rtt != null ? `${e.rtt} ms` : '–']);
    const img = [e.resText, e.fps ? `${e.fps} Bilder/s ausgewertet` : ''].filter(Boolean).join(' · ');
    f.push(['Bild', img || '–']);
    f.push(['Kalibrierung', this.calibText(e)]);
    f.push(['Wertung', e.used === 'score' ? 'zählt mit' : e.used === 'check' ? 'stimmt als Kontrolle mit' : this.notUsedReason(e)]);
    return f;
  }

  calibText(e) {
    if (!e.calibrated) return 'nicht kalibriert';
    const parts = ['kalibriert'];
    if (e.calib?.at) parts.push(`am ${fmtDate(e.calib.at)}`);
    if (e.calib?.size?.w) parts.push(`bei ${e.calib.size.w}×${e.calib.size.h}`);
    let t = parts.join(' ');
    if (e.moved) t += ' – Kamera verschoben';
    else if (e.resChanged) t += ' – Auflösung seitdem geändert';
    return t;
  }

  notUsedReason(e) {
    if (!e.prefs.enabled) return 'nein – in der App deaktiviert';
    if (e.prefs.role === 'view') return 'nein – Übersichtskamera';
    if (!e.calibrated || e.moved) return 'nein – Kalibrierung fehlt';
    return 'nein – kein Bild';
  }

  // ------------------------------------------------------------------ Bedienung
  async onClick(e) {
    const g = e.target.closest('[data-global]');
    if (g) return this.runGlobal(g.dataset.global);
    const add = e.target.closest('[data-add]');
    if (add) return this.onAdd(add.dataset.add);
    const btn = e.target.closest('[data-act]');
    if (btn && btn.tagName === 'BUTTON') {
      const id = btn.closest('.cc-card')?.dataset.id;
      if (!id) return undefined;
      const act = btn.dataset.act;
      if (act === 'settings') return this.openSettings(id);
      if (act === 'big') return this.openBig(id);
      if (act === 'preview') { this.reg.set(id, { preview: !this.reg.prefs(id).preview }); this.render(); return undefined; }
      if (act === 'conn') {
        const en = this.entry(id);
        return en && this.run(id, en.running ? 'stop' : 'start');
      }
    }
    const dlgBtn = e.target.closest('[data-dlg]');
    if (dlgBtn) { e.preventDefault(); return this.onDialog(dlgBtn.dataset.dlg); }
    return undefined;
  }

  async onChange(e) {
    const t = e.target;
    if (t.matches('.cc-card [data-act="enabled"]')) {
      const id = t.closest('.cc-card').dataset.id;
      return this.setEnabled(id, t.checked);
    }
    if (t.closest('#cc-dialog') && this.dlgId) return this.onDialogChange(t);
    return undefined;
  }

  /** Ein Befehl je Kamera gleichzeitig – schnelles Mehrfachtippen startet nichts doppelt. */
  async run(id, op, arg) {
    if (this.busy.has(id)) return false;
    this.busy.add(id);
    this.render();
    try {
      await this.src.act(id, op, arg);
      return true;
    } catch (err) {
      this.toast(err?.message || 'Aktion fehlgeschlagen', 4000);
      return false;
    } finally {
      this.busy.delete(id);
      this.render();
    }
  }

  /** Warten, bis für diese Kamera kein Befehl mehr läuft (höchstens timeoutMs). */
  async whenIdle(id, timeoutMs = 15000) {
    const t0 = Date.now();
    while (this.busy.has(id) && Date.now() - t0 < timeoutMs) await new Promise((r) => setTimeout(r, 100));
  }

  async setEnabled(id, on) {
    const e = this.entry(id);
    if (!e) return false;
    if (!on && e.kind === 'main' && !this.confirm('Kamera dieses Geräts deaktivieren? Sie wird dann gestoppt und wertet nicht mehr mit.')) {
      this.render();
      return false;
    }
    if (this.busy.has(id)) { this.render(); return false; }
    this.pending.set(id, on);
    try { return await this.run(id, on ? 'enable' : 'disable'); } finally { this.pending.delete(id); this.render(); }
  }

  async runGlobal(action) {
    if (action === 'rescan') {
      this.toast('Kameras werden gesucht …');
      await this.src.rescan();
      this.render();
      const n = this.entries().length;
      this.toast(`${n} ${n === 1 ? 'Kamera' : 'Kameras'} in der Liste`);
      return [];
    }
    const list = this.entries().map((e) => ({ id: e.id, kind: e.kind, enabled: e.prefs.enabled, running: e.running, exclude: e.prefs.exclude, present: e.present }));
    // Zusatzgeräte ohne Verbindung lassen sich vom iPad aus nicht starten
    const plan = planGlobal(action, list).filter((p) => !(p.op === 'start' && list.find((c) => c.id === p.id)?.kind === 'companion' && !list.find((c) => c.id === p.id)?.present));
    if (action === 'disconnectAll' && plan.length && !this.confirm(`${GLOBAL.disconnectAll}? ${plan.length} Kamera(s) werden gestoppt – auch die Kamera dieses Geräts, falls sie läuft. Sie bleiben aktiviert und lassen sich mit „Alle Kameras verbinden“ wieder starten.`)) return [];
    if (!plan.length) { this.toast('Nichts zu tun'); return plan; }
    const failedNames = [];
    for (const p of plan) {
      // nacheinander (manche Geräte vertragen keinen gleichzeitigen Kamerastart) – und erst, wenn für diese
      // Kamera kein anderer Befehl mehr läuft: eine Alle-Aktion überspringt nie still eine Kamera
      await this.whenIdle(p.id);
      const done = await this.run(p.id, p.op);
      // „Erledigt“ heißt bei den Kameras dieses Geräts: Sie läuft wirklich. Ein Start kann auch ohne Ausnahme scheitern
      // (Zugriff verweigert, nur eine Kamera gleichzeitig möglich) – die Karte zeigt dann den Grund.
      const e = this.entry(p.id);
      const dead = ['start', 'enable'].includes(p.op) && e && e.kind !== 'companion' && !e.present;
      if (!done || dead) failedNames.push(e?.label || p.id);
    }
    const failed = failedNames.length;
    const skipped = list.filter((c) => c.exclude).length;
    this.lastGlobal = { action, ok: plan.length - failed, failed: failedNames, skipped };
    this.toast(`${GLOBAL[action]}: ${plan.length - failed} ${plan.length - failed === 1 ? 'Kamera' : 'Kameras'} erledigt${failed ? ` · fehlgeschlagen: ${failedNames.join(', ')}` : ''}${skipped ? ` · ${skipped} ausgenommen` : ''}`, failed ? 6000 : 3500);
    return plan;
  }

  onAdd(kind) {
    if (kind === 'usb') { this.src.addUsb(); return; }
    if (kind === 'pair') { this.src.showPairing(); return; }
    if (kind === 'addr') {
      const r = checkAddress(this.root.querySelector('#cc-addr').value);
      const out = this.root.querySelector('#cc-addr-result');
      out.textContent = `Nicht hinzugefügt: ${r.reason}`;
      out.className = 'small cc-addr-bad';
    }
  }

  // ------------------------------------------------------------------ Einstellungen je Kamera
  openSettings(id) {
    const e = this.entry(id);
    if (!e) return;
    this.dlgId = id;
    const p = e.prefs;
    const caps = e.caps || {};
    const roles = Object.entries(ROLES).map(([k, t]) => `
      <label class="cc-radio"><input type="radio" name="cc-role" value="${k}"${p.role === k ? ' checked' : ''}>
        <span><b>Als ${t} verwenden</b><small class="muted">${esc(ROLE_HELP[k])}</small></span></label>`).join('');
    const body = this.dlg.querySelector('#cc-dlg-body');
    body.innerHTML = `
      <div class="cc-dlg-head"><b>Einstellungen: ${esc(e.label)}</b><button class="btn small ghost" value="close">Schließen</button></div>
      <p class="muted small">${esc(KINDS[e.kind])}</p>
      <p class="small cc-dlg-status" id="cc-dlg-status"></p>
      <label class="field">Name <span class="row"><input type="text" id="cc-name" maxlength="30" value="${esc(p.name || e.name)}"><button type="button" class="btn small" data-dlg="name">Speichern</button></span></label>
      <fieldset class="cc-roles"><legend>Kameraposition / Rolle</legend>${roles}</fieldset>
      <label class="cc-check"><input type="checkbox" id="cc-live"${p.live ? ' checked' : ''}> Als Live-Kamera verwenden (Bild für Gegner und Zuschauer)</label>
      <label class="cc-check"><input type="checkbox" id="cc-exclude"${p.exclude ? ' checked' : ''}> Von „Alle …“-Aktionen ausnehmen</label>
      ${caps.res ? `<label class="field">Bildauflösung <select id="cc-res">
          <option value="">${caps.resDefault ? `wie in den Einstellungen (${caps.resDefault === 'hd' ? 'Full HD' : '4K'})` : 'wie am Zusatzgerät eingestellt'}</option>
          <option value="4k"${p.res === '4k' ? ' selected' : ''}>4K – genauer</option>
          <option value="hd"${p.res === 'hd' ? ' selected' : ''}>Full HD – spart Akku</option></select></label>
        <p class="muted small">Gilt ab dem nächsten Start der Kamera (läuft sie, wird sie neu gestartet). Was die Kamera wirklich liefert, steht danach unter „Bild“. Nach einer Änderung die Kalibrierung prüfen.</p>` : ''}
      <h4>Kalibrierung</h4>
      <p class="small" id="cc-calib-text"></p>
      <div class="row wrap">
        ${caps.calibHere ? '<button type="button" class="btn small" data-dlg="calibrate">Kalibrieren</button>' : ''}
        ${caps.reref ? '<button type="button" class="btn small ghost" data-dlg="reref">Referenz neu (leere Scheibe)</button>' : ''}
        ${caps.lock ? '<button type="button" class="btn small ghost" data-dlg="lock">Belichtung/Fokus sperren</button>' : ''}
      </div>
      ${caps.calibRemote ? '<p class="muted small">Kalibriert wird am Zusatzgerät selbst (DartKamm → „Zusatzkamera“ → „Kalibrieren“), weil dort das volle Kamerabild zum Antippen der Punkte zur Verfügung steht. Jede Kamera hat ihre eigene Kalibrierung.</p>' : ''}
      <h4>Nicht verfügbar</h4>
      <p class="muted small">Bildrate und Drehung legt der Browser fest (ausgewertet werden etwa 15 Bilder/s). Akkustand und Signalstärke meldet der Browser für Kameras nicht – deshalb werden sie nicht angezeigt.${e.kind === 'companion' ? ' Bei Zusatzgeräten steht die gemessene Antwortzeit der Verbindung in der Karte.' : ''}${e.kind !== 'companion' ? ' Ein- und Ausschalten heißt hier: die App startet bzw. beendet die Aufnahme – die Kamera selbst wird nicht ausgeschaltet.' : ' „Deaktivieren“ hält die Aufnahme am Zusatzgerät an (das Gerät bestätigt das) – das Gerät selbst bleibt an.'}</p>
      ${caps.remove || caps.forget ? `<div class="row"><button type="button" class="btn small danger" data-dlg="${caps.remove ? 'remove' : 'forget'}">${caps.remove ? 'Kamera entfernen' : 'Aus der Liste entfernen'}</button></div>` : ''}`;
    this.refreshDialogStatus();
    if (!this.dlg.open) this.dlg.showModal();
  }

  refreshDialogStatus() {
    const e = this.entry(this.dlgId);
    if (!e) { this.dlg.close(); return; }
    const st = this.dlg.querySelector('#cc-dlg-status');
    if (st) st.textContent = e.st.text;
    const ct = this.dlg.querySelector('#cc-calib-text');
    if (ct) ct.textContent = `${this.calibText(e)}. Diese Kalibrierung gilt nur für diese Kamera.`;
  }

  async onDialogChange(t) {
    const id = this.dlgId;
    if (t.name === 'cc-role') this.reg.set(id, { role: t.value });
    else if (t.id === 'cc-live') this.reg.set(id, { live: t.checked });
    else if (t.id === 'cc-exclude') this.reg.set(id, { exclude: t.checked });
    else if (t.id === 'cc-res') { this.reg.set(id, { res: t.value }); await this.run(id, 'res', t.value || null); }
    else return;
    try { await this.src.act(id, 'prefsChanged'); } catch (err) { this.toast(err.message, 4000); } // Kamera inzwischen entfernt
    this.render();
  }

  async onDialog(op) {
    const id = this.dlgId;
    const e = this.entry(id);
    if (!e) return;
    if (op === 'name') {
      const name = this.dlg.querySelector('#cc-name').value;
      this.reg.set(id, { name });
      await this.run(id, 'rename', this.reg.prefs(id).name || e.name);
      this.openSettings(id);
      return;
    }
    if (op === 'remove' || op === 'forget') {
      if (!this.confirm(`„${e.label}“ entfernen? Einstellungen${op === 'remove' ? ' und Kalibrierung' : ''} dieser Kamera werden gelöscht.`)) return;
      this.dlg.close();
      await this.run(id, op);
      this.reg.forget(id);
      this.render();
      return;
    }
    if (op === 'calibrate') this.dlg.close(); // Kalibrier-Ansicht braucht den ganzen Bildschirm
    await this.run(id, op);
  }

  // ------------------------------------------------------------------ Große Ansicht
  openBig(id) {
    this.bigId = id;
    this.renderBig();
    if (!this.big.open) this.big.showModal();
  }

  renderBig() {
    const e = this.entry(this.bigId);
    if (!e) { this.big.close(); return; }
    const v = this.big.querySelector('video');
    const s = e.prefs.enabled ? e.stream || null : null;
    if (v.srcObject !== s) { v.srcObject = s; if (s) v.play?.().catch(() => {}); }
    this.big.querySelector('#cc-big-name').textContent = e.label;
    // die große Ansicht zeigt das Bild auch bei pausierter Vorschau – sie wurde ja ausdrücklich geöffnet
    this.big.querySelector('#cc-big-label').textContent = !s ? 'Kein Livebild' : e.st.video === 'unterbrochen' ? 'Livebild steht – keine neuen Bilder' : 'Livebild';
    this.big.querySelector('#cc-big-status').textContent = `${e.st.text} · ${this.calibText(e)}`;
  }
}
