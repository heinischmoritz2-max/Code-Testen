// Oberfläche der Punkteübertragung: Karten im Spiel (Eintrag-Hilfe, Rückfragen) und die Einstellungen im Tab „Dart-Apps“.
// Nur Anzeige und Bedienung – entschieden wird in den Adaptern.
import { TARGETS, checkConnection } from './config.js';
import { describe } from './adapter.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const time = (ms) => new Date(ms).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const KIND = { info: '·', detail: '·', queued: '＋', sent: '→', ack: '✓', entered: '✓', dry: '○', error: '✗', conflict: '≠', resolved: '✓' };
const btn = (act, text, cls = '') => `<button type="button" class="btn small ${cls}" data-t="${act}">${text}</button>`;

/** Karte einer Eintrag-Hilfe. asking = gerade wird der dort angezeigte Stand abgefragt. */
export function companionCard(c, asking = false) {
  const app = esc(c.name);
  const more = c.open > 1 ? `<span class="tcard-more">danach noch ${c.open - 1}</span>` : '';
  const head = `<header><b>${app}</b><span class="tcard-tag">Eintrag-Hilfe</span>${more}<button type="button" class="tcard-off" data-t="off" aria-label="Eintrag-Hilfe ${app} ausschalten">aus</button></header>`;
  if (c.conflict) {
    const k = c.conflict;
    return `${head}<div class="tcard-problem"><b>Stand weicht ab – angehalten</b>
      <p class="tcard-compare">${k.name ? `${esc(k.name)}: ` : ''}hier <b>${k.expected}</b>, dort <b>${k.shown}</b></p>
      <p>${esc(k.text)}</p>${k.code === 'missing' ? '' : `<p class="muted">${esc(c.fix)}</p>`}</div>
      <div class="row wrap">${k.code === 'missing' ? btn('open', 'Trage ich jetzt ein', 'primary') : ''}
      ${btn('fixed', `Dort berichtigt – zeigt ${k.expected}`, k.code === 'missing' ? '' : 'primary')}
      ${k.canAdopt ? btn('adopt', `${app} stimmt – ${k.shown} hier übernehmen`) : ''}
      ${k.code === 'missing' ? '' : btn('open', 'Vertippt – zurück', 'ghost')}</div>`;
  }
  const h = c.head;
  const ask = (who) => `<form class="tcard-ask" data-t="ask"><label>Was zeigt ${app}${who ? ` für ${esc(who)}` : ''}?
      <input type="text" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off" data-shown></label>
      ${btn('check', 'Vergleichen', 'primary')}${btn('cancel', 'Abbrechen', 'ghost')}</form>`;
  if (!h) {
    const l = c.last;
    const text = l ? `${l.state === 'entered' ? '✓' : '·'} ${esc(l.text)}${l.state === 'entered' && l.remaining != null ? ` – Stand ${l.remaining} bestätigt` : l.state === 'assumed' ? ' – nicht bestätigt' : ''}` : 'Nach jeder Aufnahme steht hier, was du dort einträgst.';
    return `${head}<div class="tcard-idle"><span>${text}</span>${asking ? '' : btn('other', 'Stand vergleichen', 'ghost')}</div>${asking ? ask(asking.name) : ''}`;
  }
  return `${head}<div class="tcard-main"><div class="tcard-big${h.big.length > 4 ? ' long' : ''}">${esc(h.big)}</div>
      <div class="tcard-text"><div>${h.who ? `<b>${esc(h.who)}</b> – ` : ''}${esc(h.label)}</div>
      ${h.darts && h.darts !== h.big ? `<small>${esc(h.darts)}</small>` : ''}${h.sub ? `<small>${esc(h.sub)}</small>` : ''}
      ${h.after != null ? `<div>danach zeigt ${app} <b>${h.after}</b></div>` : ''}</div></div>
      ${h.warn ? `<p class="tcard-warn">${esc(h.warn)}</p>` : ''}
      ${asking ? ask(h.who) : `<div class="row wrap">${btn('confirm', h.after != null ? `✓ Eingetragen – zeigt ${h.after}` : '✓ Eingetragen', 'primary')}${h.after != null ? btn('other', 'Zeigt etwas anderes', 'ghost') : ''}</div>`}`;
}

/** Karte der eigenen Schnittstelle: nur wenn der Spieler etwas entscheiden muss. */
export function apiCard(a) {
  const e = a.head;
  const head = `<header><b>${esc(a.name)}</b>${a.queue.length > 1 ? `<span class="tcard-more">danach noch ${a.queue.length - 1}</span>` : ''}</header>`;
  if (a.conflict) {
    return `${head}<div class="tcard-problem"><b>Abweichung beim Spielstand – angehalten</b><p>${esc(a.conflict.text)}</p></div>
      <div class="row wrap">${btn('resend', 'DartKamm-Stand erneut senden', 'primary')}${btn('accept', 'Geprüft – DartKamm stimmt, weiter')}</div>`;
  }
  if (e?.state === 'failed' || e?.state === 'rejected') {
    return `${head}<div class="tcard-problem"><b>Nicht übertragen: ${esc(describe(e))}</b><p>${esc(e.reason)}. Weitere Aufnahmen warten, damit die Reihenfolge stimmt.</p></div>
      <div class="row wrap">${btn('retry', 'Erneut senden', 'primary')}${btn('skip', 'Dort von Hand erledigt – weiter')}</div>`;
  }
  if (e?.state === 'held') {
    return `${head}<div class="tcard-idle"><span><b>${esc(describe(e))}</b><br>${esc(e.reason)}</span></div>
      <div class="row wrap">${btn('release', 'Senden', 'primary')}${btn('skip', 'Nicht senden', 'ghost')}</div>`;
  }
  return '';
}

/**
 * cards: Behälter im Spiel · root: Behälter im Tab · manager/api: Übertragungskern
 * save(config): Einstellungen speichern und anwenden · live(): Zusammenfassung des Spiels · externals(): Gegner in anderer App
 */
export function mountIntegration({ cards, root, manager, api, toast, deliverFile, getConnection, save, live, externals, onExternalLeg }) {
  let asking = null;  // { id, name, player } – Karte, in der gerade nach dem Stand gefragt wird
  let onlyErrors = false;
  let confirmedAt = 0; // Doppeltipp auf „✓ Eingetragen“ darf nicht gleich die nächste Aufnahme mit abhaken
  const cache = new Map(); // Behälter → zuletzt gezeichneter Inhalt (nur bei Änderungen neu zeichnen, sonst ginge der Tastaturfokus verloren)
  const draw = (el, html) => { if (el && cache.get(el) !== html) { cache.set(el, html); el.innerHTML = html; return true; } return false; };

  // ------------------------------------------------------------------ Karten im Spiel

  function renderCards() {
    const boxes = [];
    for (const a of manager.active()) {
      const ask = asking?.id === a.id ? asking : null;
      const html = a.kind === 'companion' ? companionCard(a.card(), ask) : apiCard(a);
      if (html) boxes.push({ id: a.id, html, bad: !!a.conflict || ['failed', 'rejected'].includes(a.head?.state), todo: a.kind === 'companion' && !!a.head });
    }
    const ext = externals();
    let html = boxes.map((b) => `<section class="tcard${b.bad ? ' bad' : b.todo ? ' todo' : ''}" data-id="${b.id}">${b.html}</section>`).join('');
    if (ext.length) html += `<div class="row wrap tcard-ext">${ext.map((p) => `<button type="button" class="btn small" data-ext="${p.i}">${esc(p.name)} hat das Leg gewonnen</button>`).join('')}</div>`;
    cards.hidden = !html;
    const typed = cards.querySelector('[data-shown]')?.value;
    if (draw(cards, html) && asking) {
      const input = cards.querySelector('[data-shown]');
      if (input) { if (typed) input.value = typed; input.focus(); }
    }
  }

  const ask = (a) => {
    const s = live();
    if (!a.head && !(s?.players?.length)) { toast('Kein Spiel zum Vergleichen'); return; }
    // ohne offenen Auftrag geht es um den, der zuletzt geworfen hat
    const last = s?.players?.findIndex((p) => p.name === a.last?.player) ?? -1;
    const player = last >= 0 ? last : 0;
    asking = { id: a.id, name: a.head ? a.head.payload.player?.name : s.players[player]?.name, player };
    renderCards();
  };

  const compare = (a) => {
    const shown = cards.querySelector('[data-shown]')?.value ?? '';
    const r = a.report(shown, asking?.player);
    if (r === 'invalid') { toast('Bitte die Zahl eintragen, die dort als Rest steht'); return; }
    asking = null;
    if (r === 'same') toast('Gleicher Stand – weiter geht’s');
    manager.changed();
  };

  cards.addEventListener('submit', (e) => { e.preventDefault(); const a = manager.get(e.target.closest('[data-id]')?.dataset.id); if (a) compare(a); });
  cards.addEventListener('click', (e) => {
    const x = e.target.closest('[data-ext]');
    if (x) { onExternalLeg(Number(x.dataset.ext)); return; }
    const b = e.target.closest('button[data-t]');
    const a = b && manager.get(b.closest('[data-id]')?.dataset.id);
    if (!a) return;
    const act = {
      confirm: () => { if (Date.now() - confirmedAt > 600) { confirmedAt = Date.now(); a.confirm(); } },
      other: () => ask(a),
      cancel: () => { asking = null; },
      check: () => compare(a),
      fixed: () => a.resolve('fixed'),
      open: () => a.resolve('open'),
      adopt: () => { if (!a.resolve('adopt')) toast('Stand konnte nicht übernommen werden – erst die laufende Aufnahme beenden', 5000); },
      resend: () => a.resolve('resend'),
      accept: () => a.resolve('accept'),
      retry: () => a.retryHead(),
      skip: () => a.skipHead(),
      release: () => a.release(),
      off: () => { if (confirm(`Eintrag-Hilfe für ${a.name} ausschalten? Wieder einschalten: unter ⚙ Einstellungen.`)) set((c) => { c[a.id].on = false; }); },
    }[b.dataset.t];
    if (b.dataset.t !== 'check' && b.dataset.t !== 'other') asking = null;
    act?.();
    renderCards();
  });

  // ------------------------------------------------------------------ Einstellungen

  const set = (fn) => { const c = structuredClone(manager.config); fn(c); save(c); fill(); };

  const companionSettings = (t) => `
    <ol class="small">
      <li>Spiel in ${t.name} und in DartKamm mit gleichen Punkten starten (z. B. 501, Double Out).</li>
      <li>Werfen. DartKamm zeigt und sagt die Punkte der Aufnahme.</li>
      <li>Diese Zahl in ${t.name} eintippen und hier „✓ Eingetragen“ antippen. Steht dort ein anderer Rest, „Zeigt etwas anderes“ wählen.</li>
    </ol>
    <p class="small">Online gegen jemanden: unter „Neues Spiel“ „+ Gegner in der anderen App“ hinzufügen. Dann zählst du hier nur deine Punkte und tippst an, wenn er ein Leg gewinnt.</p>
    <label class="check"><input type="checkbox" data-c="${t.id}.ask"> <span>Jede Aufnahme bestätigen<br><small class="muted">Aus: Sie gilt mit der nächsten Aufnahme als eingetragen – weniger tippen, aber Abweichungen fallen später auf.</small></span></label>`;

  const apiSettings = `
    <label class="field">Vor dem Senden <select data-c="release">
      <option value="auto">automatisch nach der Korrekturzeit</option>
      <option value="confidence">nachfragen, wenn die Kamera unsicher war</option>
      <option value="manual">jede Aufnahme selbst freigeben</option></select></label>
    <label class="field" data-only="confidence">Nachfragen unter (Prozent) <input type="number" min="1" max="100" data-c="minConfidence"></label>
    <label class="field">Korrekturen und „Rückgängig“ <select data-c="undo"><option value="auto">automatisch nachsenden</option><option value="ask">erst nach Freigabe</option></select></label>
    <div class="grid2"><label class="field">Auf Bestätigung warten (Sekunden) <input type="number" min="1" max="30" data-c="timeoutSec"></label>
    <label class="field">Wiederholungen <input type="number" min="0" max="10" data-c="retries"></label></div>
    <label class="check"><input type="checkbox" data-c="reconnect"> Nach einem Abbruch selbst neu verbinden</label>
    <label class="check"><input type="checkbox" data-c="dryRun"> Probelauf – alles prüfen, nichts senden</label>`;

  root.innerHTML = `
    <h3 class="small-h">Dart-Apps</h3>
    <p class="small muted">DartKamm zählt immer selbst. Zusätzlich kannst du andere Apps einschalten, auch mehrere.</p>
    ${TARGETS.map((t) => `<section class="itarget" data-target="${t.id}">
      <label class="check"><input type="checkbox" data-c="${t.id}.on"> <span><b>${t.name}</b><br><small class="muted">${t.kind === 'companion' ? 'Eintrag-Hilfe: DartKamm zählt, du tippst ein' : 'überträgt selbst an eigene oder erlaubte Programme'}</small></span></label>
      <p class="small itarget-status" data-status></p>
      <details><summary class="small">${t.kind === 'companion' ? 'So geht es' : 'Übertragung einstellen'}</summary>
      ${t.kind === 'companion' ? `${companionSettings(t)}<div class="small muted" data-why></div>` : apiSettings}</details>
    </section>`).join('')}
    <div class="row wrap"><button type="button" class="btn small" data-a="test">Verbindung testen</button></div>
    <ul class="small itest" data-test hidden></ul>
    <details data-live><summary>Live-Status</summary><div class="table-wrap" data-live-box></div></details>
    <details data-history><summary>Verlauf der Übertragungen <span class="muted small" data-count></span></summary>
      <div class="row wrap"><label class="check"><input type="checkbox" data-errors> nur Probleme</label>
      <label class="check"><input type="checkbox" data-c="detailed"> ausführlich aufzeichnen</label></div>
      <ul class="ilog small" data-log></ul>
      <div class="row wrap"><button type="button" class="btn small" data-a="export">Als Datei sichern</button><button type="button" class="btn small danger" data-a="clear">Verlauf löschen</button></div>
    </details>`;

  const q = (sel) => root.querySelector(sel);
  const path = (c, p) => p.split('.').reduce((o, k) => o?.[k], c);

  function fill() {
    for (const el of root.querySelectorAll('[data-c]')) {
      const v = path(manager.config, el.dataset.c);
      if (el.type === 'checkbox') el.checked = !!v; else if (document.activeElement !== el) el.value = String(v);
    }
    q('[data-only=confidence]').hidden = manager.config.release !== 'confidence';
  }

  root.addEventListener('change', (e) => {
    if (e.target.matches('[data-errors]')) { onlyErrors = e.target.checked; renderSettings(); return; }
    const p = e.target.dataset.c;
    if (!p) return;
    const keys = p.split('.');
    set((c) => { const o = keys.length > 1 ? c[keys[0]] : c; o[keys.at(-1)] = e.target.type === 'checkbox' ? e.target.checked : e.target.type === 'number' ? Number(e.target.value || NaN) : e.target.value; });
    if (e.target.type === 'number') e.target.value = String(path(manager.config, p)); // auf den erlaubten Bereich gebracht
  });
  root.addEventListener('toggle', () => renderSettings(), true);
  root.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'test') runTest(e.target);
    if (a === 'export') deliverFile(manager.history.text(), `dartkamm-uebertragung-${new Date().toISOString().slice(0, 10)}.txt`, 'text/plain');
    if (a === 'clear' && confirm('Verlauf der Übertragungen auf diesem Gerät löschen?')) { manager.history.clear(); renderSettings(); }
  });

  /** „Verbindung testen“: prüft nur, was sich wirklich prüfen lässt, und sendet nie Punkte. */
  async function runTest(button) {
    const out = [];
    const show = (ok, text) => { out.push(`<li class="st-${ok}">${esc(text)}</li>`); q('[data-test]').hidden = false; q('[data-test]').innerHTML = out.join(''); };
    button.disabled = true;
    try {
      if (!manager.active().length) show('off', 'Kein Ziel eingeschaltet – DartKamm zählt nur selbst.');
      for (const a of manager.companions) show(a.conflict ? 'error' : 'ok', `${a.name}: Eintrag-Hilfe ${a.conflict ? 'angehalten, Stand weicht ab' : 'bereit'}. Eine Verbindung gibt es hier nicht – ob ${a.name} läuft, siehst nur du.`);
      const con = getConnection();
      const { problems, hints } = checkConnection(con, { pageHttps: location.protocol === 'https:' });
      if (manager.get('dartkamm_api') || con.wsUrl || con.webhookUrl) {
        for (const p of problems) show('error', p);
        for (const h of hints) show('warn', h);
        if (con.wsUrl !== (api.cfg.wsUrl || '') || con.webhookUrl !== (api.cfg.webhookUrl || '')) show('warn', 'Die Adressen sind geändert, aber noch nicht mit „Übernehmen“ gespeichert.');
        if (!api.cfg.wsUrl) show(api.cfg.webhookUrl ? 'warn' : 'off', api.cfg.webhookUrl ? 'Nur Webhook: Erreichbarkeit zeigt sich erst beim Senden.' : 'Keine WebSocket-Adresse eingetragen.');
        else if (!api.connected()) show('error', 'Schnittstelle: nicht verbunden. Läuft das Programm bzw. die Bridge, und stimmt die Adresse?');
        else {
          const r = await api.ping(3000);
          if (!r) show('warn', 'Verbunden, aber die Gegenstelle beantwortet keinen Test (ältere Bridge?).');
          else show(r.clients === 0 ? 'warn' : 'ok', `Verbunden, Antwort nach ${r.ms} ms${r.clients == null ? '' : r.clients === 0 ? ' – aber kein empfangendes Programm angemeldet' : ` – ${r.clients} empfangende${r.clients === 1 ? 's Programm' : ' Programme'}`}`);
        }
      }
    } finally { button.disabled = false; }
  }

  function liveTable() {
    const s = live();
    const rows = (a) => {
      const st = a.status();
      const cur = s?.players?.[s.current];
      const l = a.last;
      return [
        ['App', a.name],
        ['Verbindung', a.kind === 'companion' ? 'keine – du trägst ein' : api.connected() ? 'verbunden' : a.transport.oneWay() ? 'nur Senden (Webhook)' : 'nicht verbunden'],
        ['Status', st.text],
        ['Spiel', s?.players?.length ? `${s.config.startScore ?? ''} · Leg ${s.legNo}${s.finished ? ' · beendet' : ''}` : '–'],
        ['Am Wurf', cur && !s.finished ? `${cur.name}${cur.display ? '' : ` · Rest ${cur.score}`}` : '–'],
        ['Aufnahme', s ? `Nr. ${s.turn.seq}, ${s.turn.darts.length} von 3 Darts` : '–'],
        ['Zuletzt übertragen', l ? `${l.text} (${time(l.at)})` : '–'],
        ['Letzte Bestätigung', a.lastAck ? `${a.lastAck.text} (${time(a.lastAck.at)})` : '–'],
        ['Offen', String(a.queue.length)],
        ['Abgleich', a.conflict ? 'weicht ab – angehalten' : a.queue.length ? 'wartet auf offene Aufnahmen' : l?.state === 'accepted' || l?.state === 'entered' ? (a.kind === 'companion' ? 'von dir bestätigt' : l.state === 'accepted' ? 'vom Empfänger bestätigt' : 'nicht prüfbar') : 'noch nicht geprüft'],
      ];
    };
    const all = manager.active();
    if (!all.length) return '<p class="small muted">Kein Ziel eingeschaltet.</p>';
    return all.map((a) => `<table class="ilive">${rows(a).map(([k, v]) => `<tr><th>${k}</th><td>${esc(v)}</td></tr>`).join('')}</table>`).join('');
  }

  function renderSettings() {
    for (const t of TARGETS) {
      const a = manager.get(t.id);
      const box = q(`[data-target=${t.id}]`);
      const s = a?.status();
      draw(box.querySelector('[data-status]'), a ? `<span class="st-${s.state}">${esc(s.text)}</span>` : '');
      box.classList.toggle('on', !!a);
      const why = box.querySelector('[data-why]');
      if (why && a?.info) draw(why, `<p><b>Warum nicht automatisch?</b> ${esc(a.info.why)} <a href="${esc(a.info.source)}" target="_blank" rel="noopener">${esc(a.info.sourceName)}</a></p>`);
    }
    const errors = manager.history.problems().length;
    draw(q('[data-count]'), manager.history.entries.length ? `${manager.history.entries.length} Einträge${errors ? `, ${errors} Problem${errors === 1 ? '' : 'e'}` : ''}` : '');
    if (q('[data-live]').open) draw(q('[data-live-box]'), liveTable());
    if (q('[data-history]').open) {
      const list = (onlyErrors ? manager.history.problems() : manager.history.entries).slice(0, 80);
      const name = (id) => TARGETS.find((t) => t.id === id)?.name || '';
      draw(q('[data-log]'), list.map((x) => `<li class="k-${x.kind}"><span>${time(x.at)}</span> ${KIND[x.kind]} ${esc(name(x.target))}${x.attempt > 1 ? ` (Versuch ${x.attempt})` : ''}: ${esc(x.text)}</li>`).join('') || '<li class="muted">Noch keine Einträge</li>');
    }
  }

  fill();
  const render = () => { if (asking && !manager.get(asking.id)) asking = null; renderCards(); renderSettings(); };
  render();
  return { render, fill };
}
