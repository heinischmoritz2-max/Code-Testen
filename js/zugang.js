// „Zugang & Freigaben“: Oberfläche für den Zugangsschutz am Netlify-Rand (netlify/zugang/core.js).
// Ohne Zugangsschutz (lokal, Tests) antwortet /_zugang/ich nicht → alles hier bleibt ausgeblendet bzw. zeigt „nicht aktiv“.

const ROLE_TEXT = { admin: 'Hauptgerät', device: 'Gerät', watch: 'Zuschauer' };
const TYPES = [
  { role: 'device', label: 'Gerät (dauerhaft)', help: 'Passwort oder Link gilt für genau ein Gerät und ist 7 Tage lang einlösbar. Das Gerät bleibt danach freigegeben, bis du es sperrst.' },
  { role: 'watch', label: 'Zuschauer (24 Stunden)', help: 'Nur als Link: mehrfach nutzbar, 24 Stunden gültig, nur die Zuschaueransicht. Einfacher: im Online-Bereich „Zuschauer-Link erstellen“ – der enthält die Freigabe schon.' },
  { role: 'admin', label: 'Hauptgerät', help: 'Wie ein Gerät, darf aber selbst Geräte freigeben und sperren. Nur für Geräte, denen du voll vertraust.' },
];

export const zugang = { aktiv: false, geprueft: false, role: null, name: '', id: null, exp: null };
export const isAdmin = () => zugang.aktiv && zugang.role === 'admin';

async function call(path, data) {
  const opt = { cache: 'no-store', credentials: 'same-origin' };
  if (data !== undefined) Object.assign(opt, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
  const res = await fetch(`/_zugang/${path}`, opt);
  let j = null;
  try { j = await res.json(); } catch { /* keine JSON-Antwort */ }
  if (!res.ok || !j?.ok) throw new Error(j?.error || `Fehler ${res.status}`);
  return j;
}

/** Fragt beim Start ab, ob der Zugangsschutz aktiv ist und welche Rolle dieses Gerät hat. */
export async function loadZugang() {
  try {
    const r = await fetch('/_zugang/ich', { cache: 'no-store', credentials: 'same-origin' });
    const ct = r.headers.get('content-type') || '';
    if (r.ok && ct.includes('json')) {
      const j = await r.json();
      if (j?.aktiv) Object.assign(zugang, { aktiv: true, role: j.role, name: j.name, id: j.id, exp: j.exp });
    }
  } catch { /* offline oder ohne Zugangsschutz */ }
  zugang.geprueft = true;
  return zugang;
}

export const createLink = (o) => call('link', o);
const createPassword = (o) => call('passwort', o);
const listDevices = () => call('geraete');
const revoke = (id) => call('sperren', { id });
const logout = () => call('abmelden', {});

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDate = (t) => (t ? new Date(t).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '–');

export async function copyText(text, input, toast, was = 'Link') {
  try { await navigator.clipboard.writeText(text); toast(`${was} kopiert`); } catch { input?.select(); toast(`${was} markiert – jetzt kopieren`); }
}

export async function shareLink(url, title, input, toast) {
  if (navigator.share) {
    try { await navigator.share({ title, text: 'Dein Freigabe-Link für DartKamm', url }); return; } catch (e) { if (e?.name === 'AbortError') return; }
  }
  copyText(url, input, toast);
}

async function sharePassword({ passwort, seite }, input, toast) {
  const text = `Freigabe für DartKamm: Öffne ${seite} und gib dieses Passwort ein: ${passwort}`;
  if (navigator.share) {
    try { await navigator.share({ text }); return; } catch (e) { if (e?.name === 'AbortError') return; }
  }
  copyText(text, input, toast, 'Nachricht');
}

function linkInfo(inv) {
  const bis = inv.exp ? `bis ${fmtDate(inv.exp)}` : 'ohne Ablauf';
  if (inv.role === 'watch') return `Zuschauer-Freigabe, mehrfach nutzbar, ${bis}. Schick den Link nur an Leute, die zusehen sollen.`;
  return `Gilt für genau ein Gerät, einlösbar ${bis}. Wer ihn zuerst öffnet, ist freigegeben – danach ist der Link verbraucht.`;
}

/**
 * Dialog öffnen. helpers: { renderQr(el, text), toast(text, ms) }
 */
export function openZugangDialog({ renderQr, toast }) {
  const dlg = document.getElementById('dlg-zugang');
  const body = document.getElementById('zg-body');
  document.getElementById('zg-close').onclick = () => dlg.close();

  if (!zugang.aktiv) {
    body.innerHTML = `<p>Der Zugangsschutz ist hier <b>nicht aktiv</b> (lokale Version, Test oder offline).</p>
      <p class="muted small">Auf der veröffentlichten Seite ist DartKamm nur für Geräte erreichbar, die ein Freigabe-Passwort oder einen Freigabe-Link bekommen haben.</p>`;
    dlg.showModal();
    return;
  }

  const admin = isAdmin();
  body.innerHTML = `
    <p>Dieses Gerät: <b>${esc(zugang.name)}</b> <span class="chip">${esc(ROLE_TEXT[zugang.role] || zugang.role)}</span></p>
    ${admin ? `
    <h4>Neues Gerät freigeben</h4>
    <div class="zg-form">
      <label class="field">Name des Geräts <input id="zg-name" maxlength="40" placeholder="z. B. iPhone Kamera links" autocomplete="off"></label>
      <label class="field">Art der Freigabe
        <select id="zg-role">${TYPES.map((t) => `<option value="${t.role}">${esc(t.label)}</option>`).join('')}</select>
      </label>
      <p class="muted small" id="zg-help">${esc(TYPES[0].help)}</p>
      <div class="row wrap"><button type="button" class="btn primary" id="zg-pw">Freigabe-Passwort erstellen</button>
      <button type="button" class="btn ghost" id="zg-make">Link erstellen</button></div>
    </div>
    <div id="zg-pw-result" class="zg-result" hidden>
      <p>1. Auf dem anderen Gerät öffnen: <b class="zg-adresse" id="zg-seite"></b></p>
      <p>2. Dort dieses Passwort eingeben:</p>
      <input id="zg-code" class="zg-code" readonly aria-label="Freigabe-Passwort">
      <div class="row wrap"><button type="button" class="btn small" id="zg-pw-copy">Passwort kopieren</button><button type="button" class="btn small" id="zg-pw-share">Teilen</button></div>
      <p class="muted small" id="zg-pw-info"></p>
      <details><summary>Adresse als QR-Code zeigen</summary><div class="qr" id="zg-pw-qr"></div></details>
    </div>
    <div id="zg-result" class="zg-result" hidden>
      <div class="row"><input id="zg-url" readonly aria-label="Freigabe-Link"><button type="button" class="btn small" id="zg-copy">Kopieren</button><button type="button" class="btn small" id="zg-share">Teilen</button></div>
      <div class="qr" id="zg-qr"></div>
      <p class="small" id="zg-info"></p>
    </div>
    <h4>Freigegebene Geräte</h4>
    <div id="zg-list" class="zg-list"><p class="muted small">Lade …</p></div>
    <p class="muted small">Alle Geräte auf einmal aussperren: bei Netlify den Schlüssel <code>DARTKAMM_ZUGANG_SECRET</code> ändern und neu veröffentlichen (siehe docs/ZUGANG.md). Danach brauchst auch du einen neuen Hauptlink.</p>
    ` : `<p class="muted small">Neue Geräte kannst du nur auf einem Hauptgerät freigeben.</p>`}
    <h4>Dieses Gerät</h4>
    <p class="muted small">${zugang.role === 'watch' ? `Zuschauer-Zugang bis ${fmtDate(zugang.exp)}.` : 'Die Freigabe verlängert sich bei jeder Benutzung automatisch.'}</p>
    <button type="button" class="btn small danger" id="zg-logout">Dieses Gerät abmelden</button>`;

  body.querySelector('#zg-logout').onclick = async () => {
    const warn = admin ? 'Wirklich abmelden? Dieses Gerät ist dann gesperrt. Zurück kommst du nur mit einem neuen Hauptlink oder einem Freigabe-Passwort von einem anderen Hauptgerät.'
      : 'Wirklich abmelden? Danach brauchst du ein neues Freigabe-Passwort oder einen neuen Link.';
    if (!window.confirm(warn)) return;
    try { await logout(); location.reload(); } catch (e) { toast(`Abmelden nicht möglich: ${e.message}`, 4000); }
  };

  if (admin) {
    const roleSel = body.querySelector('#zg-role');
    const make = body.querySelector('#zg-make');
    const pwBtn = body.querySelector('#zg-pw');
    const zeige = (id) => { for (const k of ['#zg-result', '#zg-pw-result']) body.querySelector(k).hidden = k !== id; };
    roleSel.onchange = () => {
      body.querySelector('#zg-help').textContent = TYPES.find((t) => t.role === roleSel.value).help;
      pwBtn.hidden = roleSel.value === 'watch'; // Zuschauer: nur als Link (mehrere Leute, führt direkt zum Spiel)
      zeige(null); // das vorige Ergebnis gehört zu einer anderen Art
    };
    let letztes = null;
    pwBtn.onclick = async () => {
      pwBtn.disabled = true;
      try {
        const j = letztes = await createPassword({ role: roleSel.value, name: body.querySelector('#zg-name').value.trim() });
        body.querySelector('#zg-seite').textContent = j.seite.replace(/^https:\/\//, '');
        body.querySelector('#zg-code').value = j.passwort;
        body.querySelector('#zg-pw-info').textContent = `„${j.invite.name}“ (${ROLE_TEXT[j.invite.role]}) · gilt für ein Gerät, einlösbar bis ${fmtDate(j.invite.exp)}. Groß oder klein geschrieben ist egal. Es wird nur jetzt angezeigt.`;
        renderQr(body.querySelector('#zg-pw-qr'), j.seite);
        zeige('#zg-pw-result');
        body.querySelector('#zg-pw-result').scrollIntoView({ block: 'nearest' });
      } catch (e) { toast(`Passwort nicht möglich: ${e.message}`, 4000); }
      pwBtn.disabled = false;
    };
    const codeEl = body.querySelector('#zg-code');
    codeEl.onclick = () => codeEl.select();
    body.querySelector('#zg-pw-copy').onclick = () => copyText(codeEl.value, codeEl, toast, 'Passwort');
    body.querySelector('#zg-pw-share').onclick = () => sharePassword(letztes, codeEl, toast);
    make.onclick = async () => {
      make.disabled = true;
      try {
        const role = body.querySelector('#zg-role').value;
        const name = body.querySelector('#zg-name').value.trim();
        const j = await createLink({ role, name });
        body.querySelector('#zg-url').value = j.url;
        renderQr(body.querySelector('#zg-qr'), j.url);
        body.querySelector('#zg-info').textContent = linkInfo(j.invite);
        zeige('#zg-result');
      } catch (e) { toast(`Link nicht möglich: ${e.message}`, 4000); }
      make.disabled = false;
    };
    const urlEl = () => body.querySelector('#zg-url');
    body.querySelector('#zg-copy').onclick = () => copyText(urlEl().value, urlEl(), toast);
    body.querySelector('#zg-share').onclick = () => shareLink(urlEl().value, 'DartKamm-Freigabe', urlEl(), toast);
    renderDevices(body.querySelector('#zg-list'), toast);
  }
  dlg.showModal();
}

async function renderDevices(el, toast) {
  let list;
  try { ({ geraete: list } = await listDevices()); } catch (e) { el.innerHTML = `<p class="muted small">Liste nicht abrufbar: ${esc(e.message)}</p>`; return; }
  if (!list.length) { el.innerHTML = '<p class="muted small">Noch keine Geräte.</p>'; return; }
  el.innerHTML = list.map((g) => `
    <div class="zg-dev${g.revoked ? ' revoked' : ''}">
      <div><b>${esc(g.name)}</b> <span class="chip">${esc(ROLE_TEXT[g.role] || g.role)}</span>${g.ich ? ' <span class="chip ok">dieses Gerät</span>' : ''}
        <div class="muted small">seit ${fmtDate(g.created)}${g.revoked ? ` · ${g.abgemeldet ? 'abgemeldet' : 'gesperrt'} am ${fmtDate(g.revoked)}` : ''}${g.ua ? ` · ${esc(uaShort(g.ua))}` : ''}</div></div>
      ${g.ich || g.revoked ? '' : `<button type="button" class="btn small danger" data-sperren="${esc(g.id)}">Sperren</button>`}
    </div>`).join('');
  el.querySelectorAll('[data-sperren]').forEach((b) => {
    b.onclick = async () => {
      const name = b.closest('.zg-dev').querySelector('b').textContent;
      if (!window.confirm(`„${name}“ sperren? Das Gerät kommt danach nicht mehr in die App.`)) return;
      b.disabled = true;
      try { await revoke(b.dataset.sperren); toast(`„${name}“ gesperrt`); } catch (e) { toast(`Sperren nicht möglich: ${e.message}`, 4000); }
      renderDevices(el, toast);
    };
  });
}

function uaShort(ua) {
  if (/iPad/.test(ua)) return 'iPad';
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/Android/.test(ua)) return 'Android';
  if (/Macintosh/.test(ua)) return 'Mac/iPad';
  if (/Windows/.test(ua)) return 'Windows';
  return 'Browser';
}
