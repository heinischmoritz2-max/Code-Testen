// Freigaben verwalten – ohne Hauptgerät, direkt mit dem Zugangsschlüssel (DARTKAMM_ZUGANG_SECRET).
//
//   node scripts/zugang.mjs link --name "iPad Wohnzimmer"            Einmal-Link für ein Gerät (7 Tage einlösbar)
//   node scripts/zugang.mjs link --name "Opa" --rolle zuschauer --ziel "/?watch=RAUM" --tage 1
//   node scripts/zugang.mjs link --name "iPad" --rolle hauptgeraet --max 3   Hauptlink: darf in der App selbst freigeben (für bis zu 3 Browser)
//   node scripts/zugang.mjs passwort --name "Tablet" [--rolle hauptgeraet]  Freigabe-Passwort (einzugeben unter …/freigabe)
//   node scripts/zugang.mjs geraete [--alle]                          freigegebene Geräte (mit --alle auch gesperrte)
//   node scripts/zugang.mjs sperren <kennung> | --alle                Gerät(e) sperren
//   node scripts/zugang.mjs umbenennen <kennung> --name "iPhone"      Gerät umbenennen
//
// Schlüssel: Umgebungsvariable DARTKAMM_ZUGANG_SECRET oder --schluessel-datei <pfad> (wird nie ausgegeben).
// „passwort“, „geraete“, „sperren“ und „umbenennen“ fragen die Live-Seite (--seite, Standard https://dartkamm-app.netlify.app);
// hinter einem Proxy mit NODE_USE_ENV_PROXY=1 starten.
import { readFileSync } from 'node:fs';
import { makeInvite, sign, randomId, COOKIE, ROLES } from '../netlify/zugang/core.js';

const args = process.argv.slice(2);
const cmd = args[0];
const opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i > 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback; };
const flag = (name) => args.includes(`--${name}`);
const SITE = opt('seite', 'https://dartkamm-app.netlify.app').replace(/\/+$/, '');
const ROLLE = { geraet: 'device', gerät: 'device', device: 'device', zuschauer: 'watch', watch: 'watch', hauptgeraet: 'admin', hauptgerät: 'admin' };

function secret() {
  const file = opt('schluessel-datei');
  const s = (file ? readFileSync(file, 'utf8') : process.env.DARTKAMM_ZUGANG_SECRET || '').trim();
  if (s.length < 32) { console.error('Kein gültiger Zugangsschlüssel (DARTKAMM_ZUGANG_SECRET oder --schluessel-datei).'); process.exit(2); }
  return s;
}

/** Kurzlebiger Verwalter-Zugang (10 Minuten) für die Verwaltungs-Schnittstelle der Seite. */
async function adminFetch(path, body) {
  const now = Date.now();
  const acc = { t: 'acc', id: `verwaltung-${randomId(6)}`, inv: 'skript', role: 'admin', name: 'Verwaltung (Skript)', iat: now, exp: now + 10 * 60e3 };
  const res = await fetch(`${SITE}/_zugang/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { cookie: `${COOKIE}=${await sign(acc, secret())}`, accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await res.json().catch(() => null);
  if (!res.ok || !j?.ok) throw new Error(j?.error || `Antwort ${res.status} – Schlüssel passt nicht zur Seite?`);
  return j;
}

const fmt = (t) => (t ? new Date(t).toLocaleString('de-DE', { timeZone: 'Europe/Berlin' }) : '–');

async function main() {
  if (cmd === 'link') {
    const role = ROLLE[(opt('rolle', 'geraet') || '').toLowerCase()];
    if (!role) throw new Error('Rolle: geraet, zuschauer oder hauptgeraet');
    const { token, invite } = await makeInvite({ role, name: opt('name', ''), days: opt('tage'), next: opt('ziel', '/'), max: Number(opt('max')) || undefined }, secret());
    console.log(`${SITE}/?freigabe=${token}`);
    console.error(`${ROLES[role]} „${invite.name}“ · ${!invite.once ? 'mehrfach einlösbar' : invite.max ? `${invite.max}-mal einlösbar` : 'einmal einlösbar'} · gültig bis ${fmt(invite.exp)}`);
  } else if (cmd === 'passwort') {
    const role = ROLLE[(opt('rolle', 'geraet') || '').toLowerCase()];
    if (role !== 'device' && role !== 'admin') throw new Error('Rolle: geraet oder hauptgeraet');
    const r = await adminFetch('passwort', { role, name: opt('name', ''), days: opt('tage') });
    console.log(`${r.passwort}   einzugeben unter ${r.seite}`);
    console.error(`${ROLES[role]} „${r.invite.name}“ · einmal einlösbar · gültig bis ${fmt(r.invite.exp)}`);
  } else if (cmd === 'geraete') {
    const { geraete } = await adminFetch('geraete');
    const list = flag('alle') ? geraete : geraete.filter((g) => !g.revoked);
    if (!list.length) console.log('Keine freigegebenen Geräte.');
    for (const g of list) {
      console.log(`${g.id}  ${ROLES[g.role] || g.role}  „${g.name}“  seit ${fmt(g.created)}${g.revoked ? `  GESPERRT ${fmt(g.revoked)}` : ''}${g.ua ? `  [${g.ua.slice(0, 60)}]` : ''}`);
    }
  } else if (cmd === 'sperren') {
    const { geraete } = await adminFetch('geraete');
    const ids = flag('alle') ? geraete.filter((g) => !g.revoked).map((g) => g.id) : [args[1]].filter((x) => x && !x.startsWith('--'));
    if (!ids.length) throw new Error('Welche Kennung? (oder --alle)');
    for (const id of ids) {
      await adminFetch('sperren', { id });
      console.log(`gesperrt: ${id} ${geraete.find((g) => g.id === id)?.name || ''}`);
    }
  } else if (cmd === 'umbenennen') {
    const id = args[1] && !args[1].startsWith('--') ? args[1] : '';
    const name = opt('name', '');
    if (!id || !name) throw new Error('Aufruf: umbenennen <kennung> --name "Neuer Name"');
    const r = await adminFetch('umbenennen', { id, name });
    console.log(`umbenannt: ${id} → „${r.name}“`);
  } else {
    console.log('Befehle: link | passwort | geraete | sperren | umbenennen   (Details im Kopf dieser Datei)');
    process.exit(cmd ? 1 : 0);
  }
}

main().catch((e) => { console.error(`Fehler: ${e.message}`); process.exit(1); });
