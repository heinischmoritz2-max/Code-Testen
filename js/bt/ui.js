// Oberfläche „Bluetooth-Geräte“ in der Kameraverwaltung. Wird von app.js erst nachgeladen (dynamischer Import);
// scheitert das, laufen Kameras, Erkennung und Spiel unverändert weiter.

import { BluetoothManager, newCommandId } from './manager.js';
import { detectBackend } from './backends.js';
import { PedalController, keyLabel } from './hid.js';
import { STATUS, ROLES, FEATURES, PEDAL_ACTIONS, MSG } from './strings.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const CONN_CLASS = { connected: 'ok', connecting: 'busy', found: 'busy', lost: 'warn', pairing: 'warn', disconnected: '', unsupported: 'bad' };

/**
 * @param {object} o
 * @param {HTMLElement} o.root Container in der Kameraverwaltung
 * @param {{get:(k:string,d:any)=>any, set:(k:string,v:any)=>void}} o.store
 * @param {(msg:string, ms?:number)=>void} o.toast
 * @param {()=>{id:string,name:string}[]} o.getCams vorhandene Videoquellen (nur zum Zuordnen/Anzeigen)
 * @param {{next:Function, undo:Function, commit:Function}} o.actions Spielaktionen für Tasten/Fußpedale
 * @param {()=>boolean} [o.isBlocked] Tasten gerade nicht auswerten (z. B. Dialog offen)
 */
export async function mountBluetooth({ root, store, toast, getCams = () => [], actions = {}, isBlocked = () => false, win = globalThis }) {
  const backend = detectBackend(win);
  const m = new BluetoothManager({
    backend,
    storage: { load: () => store.get('bluetooth', null), save: (d) => store.set('bluetooth', d) },
    isHidden: () => win.document?.visibilityState === 'hidden',
  });
  const seenPress = new Set();
  const pedal = new PedalController(m, (action, info) => {
    if (seenPress.has(info.pressId)) return; // derselbe Druck nie zweimal
    seenPress.add(info.pressId);
    if (seenPress.size > 100) seenPress.delete(seenPress.values().next().value);
    if (action === 'recordToggle') m.toggleRecording(info.pressId).then((r) => report(r, 'Aufnahme')).catch(() => {});
    else if (action === 'highlight') m.highlight(info.pressId).then((r) => report(r, 'Highlight')).catch(() => {});
    else actions[action]?.();
  }, { target: win, isBlocked });

  const report = (results, what) => {
    if (!results.length) { toast(`${what}: keine verbundene Kamera mit Rolle „${ROLES.shutter}“`); return; }
    const bad = results.filter((r) => !r.ok && !r.duplicate);
    toast(bad.length ? `${what}: ${bad[0].text}` : `${what}: erledigt`, bad.length ? 4000 : 1800);
  };

  root.innerHTML = `
    <h3 class="bt-title">Bluetooth-Geräte <small>Steuerung und Zubehör – kein Videobild</small></h3>
    <p class="muted small">${esc(MSG.explainPermission)}</p>
    <p class="small bt-avail" id="bt-avail"></p>
    <div class="row wrap">
      <button class="btn small" id="bt-search-gopro">GoPro suchen</button>
      <button class="btn small ghost" id="bt-search-other">Anderes Bluetooth-Gerät suchen</button>
      <button class="btn small ghost" id="bt-add-pedal">Taste/Fußpedal hinzufügen</button>
    </div>
    <p class="small bt-msg" id="bt-msg" role="status" aria-live="polite"></p>
    <ul class="bt-list" id="bt-list"></ul>`;
  const $ = (s) => root.querySelector(s);
  const learning = { id: null, action: null, no: 0 };
  const openDetails = new Set();

  function availText(s) {
    if (!s.backend) return `<b>${STATUS.unsupported}:</b> ${esc(MSG.noWebBluetooth)}`;
    if (!s.available.ok) return `<b>${STATUS.unsupported}:</b> ${esc(MSG.adapterOff)}`;
    return `Bluetooth verfügbar (${esc(s.backend)}). Verbunden wird nur mit Geräten, die du in der Auswahl selbst antippst.`;
  }

  function featureList(d) {
    const f = (d.features || []).map((k) => FEATURES[k]).filter(Boolean);
    return f.length ? f.join(' · ') : (d.conn === 'connected' ? 'keine besonderen Funktionen gemeldet' : 'erst nach dem Verbinden bekannt');
  }

  function videoLine(d) {
    const cam = d.config.videoCamId ? getCams().find((c) => c.id === d.config.videoCamId) : null;
    if (cam) return `Videobild: über „${esc(cam.name)}“ (getrennte Videoverbindung)`;
    if (d.kind === 'hid') return '';
    return `Videobild: <b>${STATUS.videoSeparate}</b>`;
  }

  function roleBoxes(d) {
    const allowed = d.kind === 'hid' ? ['button'] : d.driver === 'gopro' ? ['control', 'status', 'shutter', 'video'] : ['sensor', 'status', 'video'];
    return allowed.map((r) => {
      const blocked = r === 'video' && !d.video;
      return `<label class="check small" ${blocked ? `title="${esc(MSG.videoRoleBlocked)}"` : ''}><input type="checkbox" data-role="${r}" ${d.roles.includes(r) ? 'checked' : ''} ${blocked ? 'disabled' : ''}> ${esc(ROLES[r])}${blocked ? ' (nur mit echter Videoverbindung)' : ''}</label>`;
    }).join('');
  }

  function hidRows(d) {
    const byAction = Object.fromEntries(Object.entries(d.keys || {}).map(([code, a]) => [a, code]));
    return `<table class="bt-keys"><tbody>${Object.entries(PEDAL_ACTIONS).map(([a, label]) => {
      const code = byAction[a];
      const isLearning = learning.id === d.id && learning.action === a;
      return `<tr><td>${esc(label)}</td><td>${isLearning ? '<i>Taste am Pedal drücken … (Esc bricht ab)</i>' : code ? `<b>${esc(keyLabel(code))}</b>` : '–'}</td>
        <td><button class="btn small ghost" data-act="learn" data-action="${a}">${code ? 'Ändern' : 'Taste lernen'}</button>${code ? ` <button class="btn small ghost" data-act="unkey" data-code="${esc(code)}">Entfernen</button>` : ''}</td></tr>`;
    }).join('')}</tbody></table>`;
  }

  function controls(d) {
    const b = [];
    if (d.kind === 'ble') {
      if (d.conn === 'connected') {
        if (d.features.includes('shutter')) b.push(d.recording ? '<button class="btn small" data-act="rec-off">Aufnahme stoppen</button>' : '<button class="btn small" data-act="rec-on">Aufnahme starten</button>');
        if (d.features.includes('highlight')) b.push('<button class="btn small ghost" data-act="highlight">Highlight setzen</button>');
        if (d.features.includes('sleep')) b.push('<button class="btn small ghost" data-act="sleep">Kamera schlafen legen</button>');
        b.push('<button class="btn small ghost" data-act="refresh">Status aktualisieren</button>');
        b.push('<button class="btn small ghost" data-act="disconnect">Trennen</button>');
      } else if (d.conn === 'connecting') {
        b.push('<button class="btn small ghost" data-act="disconnect">Abbrechen</button>');
      } else {
        b.push(`<button class="btn small" data-act="connect">${d.conn === 'lost' || d.conn === 'pairing' ? 'Neu verbinden' : 'Verbinden'}</button>`);
      }
    }
    b.push('<button class="btn small danger" data-act="forget">Vergessen</button>');
    return b.join(' ');
  }

  function itemHtml(d) {
    const meta = [d.model, d.firmware ? `Firmware ${d.firmware}` : null, d.advertisedName && d.customName ? `Gerätename „${d.advertisedName}“` : null].filter(Boolean).map(esc).join(' · ');
    const camState = d.conn === 'connected' && d.features.includes('cameraStatus')
      ? ` · Aufnahme: ${d.recording ? 'läuft' : 'aus'}${d.ready === false ? ' · Kamera beschäftigt' : ''}` : '';
    const hidInfo = d.kind === 'hid'
      ? `<p class="small muted">${esc(MSG.hidPairing)} ${d.lastPressAt ? `Zuletzt gedrückt: ${new Date(d.lastPressAt).toLocaleTimeString('de-DE')}.` : 'Zum Prüfen eine zugeordnete Taste drücken.'}</p>` : '';
    const cams = getCams();
    return `<li class="bt-dev" data-id="${esc(d.id)}">
      <div class="bt-head"><b>${esc(d.name)}</b>
        <span class="bt-chip ${CONN_CLASS[d.conn] || ''}">${esc(d.statusText)}</span>
        ${d.reconnecting ? '<span class="bt-chip busy">versucht neu zu verbinden …</span>' : ''}
        ${d.badges.map((x) => `<span class="bt-chip info">${esc(x)}</span>`).join('')}
      </div>
      ${meta ? `<div class="small muted">${meta}</div>` : ''}
      ${d.kind === 'ble' ? `<div class="small">Akku: ${esc(d.batteryText)} · Signal: ${esc(d.signalText)}${camState}</div>` : ''}
      <div class="small">Funktionen: ${esc(featureList(d))}</div>
      ${d.kind === 'ble' ? `<div class="small">${videoLine(d)}</div>` : ''}
      ${hidInfo}
      ${d.error ? `<div class="small bt-error">${esc(d.error)}</div>` : ''}
      <div class="row wrap bt-ctl">${controls(d)}</div>
      <details class="bt-more" ${openDetails.has(d.id) ? 'open' : ''}><summary>Einstellungen</summary>
        <label class="field small">Name in der App <span class="row"><input data-field="name" maxlength="40" value="${esc(d.customName)}" placeholder="${esc(d.advertisedName || d.name)}"><button class="btn small ghost" data-act="rename">Speichern</button></span></label>
        <fieldset class="bt-roles"><legend class="small">Rolle</legend>${roleBoxes(d)}</fieldset>
        ${d.kind === 'ble' ? `
          ${d.driver === 'gopro' ? `<label class="check small"><input type="checkbox" data-cfg="keepAlive" ${d.config.keepAlive ? 'checked' : ''}> ${esc(FEATURES.keepAlive)} (alle 3 s, verhindert Abschalten der Verbindung; kostet etwas Kamera-Akku)</label>
          <label class="check small"><input type="checkbox" data-cfg="autoRecord" ${d.config.autoRecord ? 'checked' : ''}> Aufnahme mit Spielbeginn starten und mit Spielende stoppen</label>` : ''}
          <label class="check small"><input type="checkbox" data-cfg="autoReconnect" ${d.config.autoReconnect ? 'checked' : ''}> Nach Verbindungsabbruch automatisch neu verbinden</label>
          <label class="field small">Zugehörige Videoquelle (nur Zuordnung – das Bild kommt nicht über Bluetooth)
            <select data-cfg-select="videoCamId"><option value="">keine</option>${cams.map((c) => `<option value="${esc(c.id)}" ${c.id === d.config.videoCamId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
          </label>` : hidRows(d)}
      </details>
    </li>`;
  }

  function render(s = m.snapshot()) {
    $('#bt-avail').innerHTML = availText(s);
    $('#bt-search-gopro').disabled = !s.backend || !s.available.ok || s.scanning;
    $('#bt-search-other').disabled = !s.backend || !s.available.ok || s.scanning;
    $('#bt-search-gopro').textContent = s.scanning ? STATUS.scanning : 'GoPro suchen';
    $('#bt-msg').textContent = s.message || '';
    // Eingaben, in denen gerade getippt wird, nicht überschreiben
    const active = root.ownerDocument?.activeElement;
    if (active && root.contains(active) && active.matches('input[data-field]')) return;
    $('#bt-list').innerHTML = s.devices.length ? s.devices.map(itemHtml).join('') : '<li class="muted small">Noch keine Bluetooth-Geräte. Kameras liefern ihr Bild weiter über die Kamera dieses Geräts, Zusatzkameras, USB oder WLAN.</li>';
  }

  m.onChange(render);

  root.addEventListener('toggle', (e) => {
    const li = e.target.closest?.('.bt-dev');
    if (li && e.target.matches('details')) (e.target.open ? openDetails.add(li.dataset.id) : openDetails.delete(li.dataset.id));
  }, true);

  root.addEventListener('click', async (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    try {
      if (btn.id === 'bt-search-gopro') return void await m.search('gopro');
      if (btn.id === 'bt-search-other') return void await m.search('other');
      if (btn.id === 'bt-add-pedal') { const id = m.addHid('Fußpedal'); openDetails.add(id); render(); return; }
      const li = btn.closest('.bt-dev');
      if (!li) return;
      const id = li.dataset.id;
      const act = btn.dataset.act;
      const cmd = async (type, params) => { const r = await m.command(id, type, params, { cmdId: newCommandId('ui') }); toast(r.ok ? 'Erledigt' : r.text, r.ok ? 1500 : 4000); };
      if (act === 'connect') await m.connect(id);
      else if (act === 'disconnect') m.disconnect(id);
      else if (act === 'forget') { if (confirm('Gerät aus der Liste entfernen? Name und Einstellungen gehen verloren.')) await m.forget(id); }
      else if (act === 'rec-on') await cmd('shutter', { on: true });
      else if (act === 'rec-off') await cmd('shutter', { on: false });
      else if (act === 'highlight') await cmd('highlight');
      else if (act === 'sleep') await cmd('sleep');
      else if (act === 'refresh') await cmd('refreshStatus');
      else if (act === 'rename') {
        const field = li.querySelector('input[data-field="name"]'), name = field.value;
        field.blur(); // solange der Cursor im Feld steht, wird die Liste nicht neu gezeichnet – die Karte behielte den alten Namen
        m.rename(id, name);
        toast('Name gespeichert');
      }
      else if (act === 'learn') {
        const no = ++learning.no;
        learning.id = id; learning.action = btn.dataset.action; render();
        const code = await pedal.learnKey(id, btn.dataset.action);
        if (no !== learning.no) return; // inzwischen wird eine andere Taste gelernt – deren Anzeige stehen lassen
        learning.id = learning.action = null; render();
        toast(code ? `Zugeordnet: ${keyLabel(code)}` : 'Zuordnung abgebrochen');
      } else if (act === 'unkey') m.clearHidKey(id, btn.dataset.code);
    } catch (err) {
      // Bluetooth-Fehler bleiben hier – nie ein Abbruch der App
      toast(`Bluetooth: ${err?.message || err}`, 4000);
    }
  });

  root.addEventListener('change', (e) => {
    const li = e.target.closest('.bt-dev');
    if (!li) return;
    const id = li.dataset.id;
    if (e.target.dataset.role) {
      const roles = [...li.querySelectorAll('input[data-role]:checked')].map((x) => x.dataset.role);
      const r = m.setRoles(id, roles);
      if (!r.ok && r.reason === 'video') toast(MSG.videoRoleBlocked, 5000);
    } else if (e.target.dataset.cfg) m.setConfig(id, { [e.target.dataset.cfg]: e.target.checked });
    else if (e.target.dataset.cfgSelect) m.setConfig(id, { [e.target.dataset.cfgSelect]: e.target.value });
  });

  render();
  await m.init();
  return {
    manager: m,
    pedal,
    render,
    /** Spielbeginn/-ende an Kameras mit „Aufnahme mit dem Spiel“ melden (Fehler bleiben in der Bluetooth-Schicht). */
    matchEvent: (kind, matchId) => m.matchEvent(kind, matchId).catch(() => []),
    destroy: () => { pedal.destroy(); m.destroy(); },
  };
}
