// Zugangsschutz für DartKamm: Die App ist nur für freigegebene Geräte erreichbar.
//
// Ablauf
//   1. Ein Hauptgerät erstellt in der App ein Freigabe-Passwort (einzugeben unter …/freigabe) oder einen Link …/?freigabe=<Einladung>
//   2. Wer es einlöst, bekommt ein signiertes Zugangs-Cookie für dieses Gerät (HttpOnly, 400 Tage, verlängert sich).
//   3. Jede Anfrage (Seite UND jede Datei) wird am Netlify-Rand geprüft – ohne gültiges Cookie gibt es nur die Sperrseite.
//
// Einladungen und Cookies sind mit HMAC-SHA256 signiert (Schlüssel nur als Umgebungsvariable bei Netlify),
// lassen sich also nicht fälschen oder verändern. Passwörter sind kurze Stellvertreter für eine solche Einladung: zufällig, einmal gültig,
// im Speicher nur als Prüfwert abgelegt. Geräte-Links gelten einmal: Ein weitergeleiteter Link nützt
// nichts mehr, wenn er schon benutzt wurde. Freigegebene Geräte stehen in einem kleinen Speicher (Netlify Blobs)
// und können dort gesperrt werden.
//
// Dieses Modul ist reine Logik (Web Crypto, Request/Response) – getestet in test/zugang.test.js.
// Die Netlify-Anbindung steht in netlify/edge-functions/zugang.js.

export const COOKIE = '__Host-dk_zugang';
export const DEVICE_DAYS = 400;            // längste Laufzeit, die Browser für Cookies zulassen
export const REFRESH_AFTER_MS = 7 * 864e5; // Cookie bei Benutzung wöchentlich erneuern (gleitend)
export const ROLES = { admin: 'Hauptgerät', device: 'Gerät', watch: 'Zuschauer' };
const RANG = { watch: 0, device: 1, admin: 2 };
const DAY = 864e5;

// ------------------------------------------------------------------ Signatur
const enc = new TextEncoder();
const dec = new TextDecoder();
const b64u = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => {
  const t = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(t + '='.repeat((4 - (t.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};
const keys = new Map();
async function hmacKey(secret) {
  if (!keys.has(secret)) keys.set(secret, crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']));
  return keys.get(secret);
}

export function randomId(bytes = 9) { return b64u(crypto.getRandomValues(new Uint8Array(bytes))); }

/** Daten signieren → „<daten>.<signatur>“ (URL- und Cookie-tauglich). */
export async function sign(payload, secret) {
  const body = b64u(enc.encode(JSON.stringify(payload)));
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(body)));
  return `${body}.${b64u(sig)}`;
}

/** Signatur prüfen. Liefert die Daten oder null (gefälscht, verändert, kaputt). */
export async function verify(token, secret) {
  if (typeof token !== 'string' || token.length > 4096) return null;
  const [body, sig, extra] = token.split('.');
  if (!body || !sig || extra !== undefined) return null;
  try {
    const ok = await crypto.subtle.verify('HMAC', await hmacKey(secret), unb64u(sig), enc.encode(body));
    if (!ok) return null;
    const data = JSON.parse(dec.decode(unb64u(body)));
    return data && typeof data === 'object' ? data : null;
  } catch { return null; }
}

// ------------------------------------------------------------------ Einladungen und Zugänge
/** Nur Pfade dieser Seite als Ziel nach dem Einlösen (kein offener Weiterleiter). */
export function safeNext(next) {
  if (typeof next !== 'string' || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\') || next.length > 300) return '/';
  if (/[\u0000-\u001f]/.test(next)) return '/';
  return next;
}

const cleanName = (n, fallback) => String(n || '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40) || fallback;

/**
 * Einladung erzeugen.
 *   device: einmal einlösbar, Link 7 Tage gültig (einstellbar 1–30), Zugang danach dauerhaft
 *   watch:  mehrfach einlösbar (mehrere Zuschauer), Link und Zugang 1 Tag (einstellbar 1–7)
 *   admin:  wie device, aber mit Verwaltungsrechten; multi=true nur für den ersten „Hauptschlüssel“
 *   max:    für wie viele Geräte ein Einmal-Link reicht (1–5, z. B. Safari und Home-Bildschirm-App getrennt)
 */
export async function makeInvite({ role = 'device', name = '', days, next = '/', multi, max, now = Date.now() }, secret) {
  if (!ROLES[role]) throw new Error('Unbekannte Rolle');
  const d = role === 'watch' ? Math.min(7, Math.max(1, Number(days) || 1)) : Math.min(30, Math.max(1, Number(days) || 7));
  const inv = {
    t: 'inv', id: randomId(), role, name: cleanName(name, ROLES[role]),
    exp: now + d * DAY, once: multi === undefined ? role !== 'watch' : !multi, next: safeNext(next),
  };
  if (inv.once && max > 1) inv.max = Math.min(5, Math.floor(max));
  if (multi && role === 'admin') delete inv.exp; // Hauptschlüssel: ohne Ablauf (Widerruf nur durch neuen Schlüssel bei Netlify)
  return { token: await sign(inv, secret), invite: inv };
}

// ------------------------------------------------------------------ Freigabe-Passwörter
// 10 Zeichen ohne Verwechsler (kein I, L, O, 0, 1): 31^10 ≈ 8 · 10^14 Möglichkeiten. Selbst 1000 Versuche je Sekunde über die ganzen
// 7 Tage treffen eines mit weniger als 1 : 1 000 000 – deshalb braucht es keine Sperre nach Fehlversuchen, die auch dich aussperren könnte.
const PW_ZEICHEN = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const PW_LAENGE = 10;
export function randomPassword() {
  let s = '';
  while (s.length < PW_LAENGE) for (const b of crypto.getRandomValues(new Uint8Array(16))) if (b < 248 && s.length < PW_LAENGE) s += PW_ZEICHEN[b % 31]; // 248 = 8 · 31: jedes Zeichen gleich wahrscheinlich
  return `${s.slice(0, 5)}-${s.slice(5)}`;
}

/** Eingabe vereinheitlichen (klein, Leerzeichen, Striche egal). null = kann kein Passwort sein. */
export function cleanPassword(s) {
  const t = String(s ?? '').slice(0, 60).toUpperCase().replace(/[^A-Z0-9]/g, '');
  return t.length === PW_LAENGE && [...t].every((c) => PW_ZEICHEN.includes(c)) ? t : null;
}

/** Speicherplatz eines Passworts: nur ein Prüfwert, das Passwort selbst steht nirgends. */
async function passwordKey(clean, secret) {
  return `passwort/${b64u(new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(`passwort:${clean}`))))}`;
}

async function makePassword(o, { secret, store, now, log }) {
  const { token, invite } = await makeInvite({ ...o, multi: undefined, now }, secret);
  for (let i = 0; i < 3; i++) {
    const pw = randomPassword();
    const { modified } = await store.setJSON(await passwordKey(cleanPassword(pw), secret), { token, exp: invite.exp }, { onlyIfNew: true });
    if (!modified) continue; // schon vergeben (praktisch unmöglich) → neues würfeln
    try { // Abgelaufene wegräumen
      const { blobs } = await store.list({ prefix: 'passwort/' });
      await Promise.all(blobs.slice(0, 50).map(async (b) => { if ((await store.get(b.key, { type: 'json' }))?.exp < now) await store.delete(b.key); }));
    } catch (e) { log('Aufräumen nicht möglich', e); }
    return { pw, invite };
  }
  throw new Error('Kein freies Passwort');
}

/** Zugang (Cookie-Inhalt) für ein Gerät aus einer Einladung. */
export function accessFor(inv, now = Date.now()) {
  return {
    t: 'acc', id: randomId(), inv: inv.id, role: inv.role, name: inv.name, iat: now,
    exp: inv.role === 'watch' ? inv.exp : now + DEVICE_DAYS * DAY,
  };
}

export function cookieHeader(value, maxAgeSec) {
  return `${COOKIE}=${value}; Path=/; Max-Age=${Math.max(0, Math.floor(maxAgeSec))}; HttpOnly; Secure; SameSite=Lax`;
}

export function readCookie(request, name = COOKIE) {
  const raw = request.headers.get('cookie') || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

export function isNavigation(request) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return false;
  // Auch Seitenaufrufe, die der Service Worker weiterreicht (dort ist mode nicht mehr „navigate“, das Ziel aber „document“)
  if (request.headers.get('sec-fetch-dest') === 'document') return true;
  const mode = request.headers.get('sec-fetch-mode');
  if (mode) return mode === 'navigate';
  return (request.headers.get('accept') || '').includes('text/html');
}

// WhatsApp, iMessage, Telegram, Slack & Co. rufen verschickte Links für ihre Vorschau ab, bevor sie jemand antippt;
// Browser laden Seiten manchmal vorab. Beides darf einen Einmal-Link nicht verbrauchen. („CUBOT“ ist eine Handymarke.)
const PREVIEW_UA = /facebookexternalhit|whatsapp|uripreview|bingpreview|link ?preview|(?<!cu)bot\b|crawler|spider/i;
export function isPreview(request) {
  if (request.method === 'HEAD') return true;
  const purpose = ['sec-purpose', 'purpose', 'x-purpose', 'x-moz'].map((h) => request.headers.get(h) || '').join(' ');
  return /prefetch|prerender|preview/i.test(purpose) || PREVIEW_UA.test(request.headers.get('user-agent') || '');
}

// ------------------------------------------------------------------ Seiten
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Antworten, die „dieses Gerät hat keinen Zugang (mehr)“ bedeuten, tragen diesen Kopf.
// Der Service Worker löscht daraufhin die Offline-Kopie der App auf dem Gerät.
export const GATE_HEADER = 'x-dartkamm-zugang';
// Hülle (Symbole, Manifest, Userscript): ohne Zugang auch 404, aber OHNE Sperr-Kopfzeile. Browser holen diese Dateien
// teils ohne Cookie (z. B. das Manifest) – das darf auf einem freigegebenen Gerät nicht die Offline-Kopie löschen.
const SHELL = /^\/(?:manifest\.webmanifest|favicon\.ico|icons\/|bridge\/)/;

// Passwort oder eingefügten Link (auch mitten in einer Nachricht) einlösen
const EINFUEGEN = `<script>document.getElementById('f').addEventListener('submit',function(e){e.preventDefault();var v=this.k.value.trim();var m=v.match(/freigabe=([A-Za-z0-9_.-]+)/);var p=v.match(/\\b[A-HJKMNP-Z2-9]{5}-[A-HJKMNP-Z2-9]{5}\\b/);var t=m?m[1]:p?p[0]:v.replace(/\\s+/g,'');if(t)location.href='/?freigabe='+encodeURIComponent(t)});</script>`;

// Eigene Sicherheitsköpfe: Die Regeln aus netlify.toml gelten nur für Dateien, nicht für Antworten dieser Funktion.
// Die Sperrseiten laden nichts nach, dürfen nicht eingebettet werden und verraten ihre Adresse (mit Schlüssel) nicht weiter.
const SEITENSCHUTZ = {
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; script-src-attr 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
};

export function page(title, text, { status = 403, form = true, cookie, gate = false } = {}) {
  const html = `<!doctype html><html lang="de"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex,nofollow">
<meta name="theme-color" content="#0f1115"><title>${esc(title)}</title>
<style>
:root{color-scheme:dark}*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0f1115;color:#eef1f6;font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;padding:24px 16px}
main{width:min(460px,100%);background:#181b22;border:1px solid #2c313c;border-radius:14px;padding:24px}
h1{font-size:22px;margin:0 0 8px}p{color:#c3c9d4;margin:8px 0}.lock{font-size:40px}
form{display:flex;flex-direction:column;gap:8px;margin-top:16px}label{font-size:14px;color:#8c94a3}
input{font:inherit;color:#eef1f6;background:#0f1115;border:1px solid #2c313c;border-radius:12px;padding:12px;width:100%}
button{font:inherit;font-weight:600;color:#0f1115;background:#2ecc71;border:0;border-radius:12px;padding:12px;min-height:46px;cursor:pointer}
small{color:#8c94a3}
</style></head><body><main>
<div class="lock">🔒</div><h1>${esc(title)}</h1>${text.split('\n').map((t) => `<p>${esc(t)}</p>`).join('')}
${form ? `<form id="f">
<label for="k">Freigabe-Passwort eingeben (oder Freigabe-Link einfügen)</label>
<input id="k" name="k" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" maxlength="4000" placeholder="XXXXX-XXXXX">
<button>Freigeben</button></form>${EINFUEGEN}` : ''}
</main></body></html>`;
  const headers = { ...SEITENSCHUTZ, 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' };
  if (gate) headers[GATE_HEADER] = 'gesperrt';
  const res = new Response(html, { status, headers });
  if (cookie) res.headers.append('set-cookie', cookie);
  return res;
}

/**
 * Antwort für alle ohne Freigabe: sieht aus, als gäbe es hier nichts (kein Name, kein Schloss, Status 404).
 * Für die Home-Bildschirm-App (eigener Cookie-Speicher, keine Adresszeile) liegt ein Feld für Passwort oder Link versteckt
 * darunter. Dort erscheint es von selbst (wer das Symbol hat, kennt die App), im Browser erst nach 5 Tipps auf die Überschrift.
 */
export function notFound({ nav = true, cookie, gate = true } = {}) {
  const headers = { ...SEITENSCHUTZ, 'cache-control': 'no-store', 'x-robots-tag': 'noindex' };
  if (gate) headers[GATE_HEADER] = 'gesperrt';
  let res;
  if (!nav) res = new Response('Not Found', { status: 404, headers: { ...headers, 'content-type': 'text/plain; charset=utf-8' } });
  else {
    const html = `<!doctype html><html lang="de"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Seite nicht gefunden</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#333;background:#fff;padding:24px 16px}
h1{font-size:20px;font-weight:600;margin:0;-webkit-user-select:none;user-select:none}form{display:none;flex-direction:column;gap:8px;margin-top:24px;width:min(420px,90vw)}
input,button{font:inherit;padding:10px;border:1px solid #ccc;border-radius:8px}</style></head><body><main>
<h1 id="h">Seite nicht gefunden</h1>
<form id="f">
<input id="k" name="k" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" maxlength="4000" placeholder="Passwort oder Link" aria-label="Passwort oder Link"><button>Öffnen</button></form>
${EINFUEGEN}<script>var n=0,z=function(){document.getElementById('f').style.display='flex'};document.getElementById('h').addEventListener('click',function(){if(++n>=5)z()});if(navigator.standalone||matchMedia('(display-mode: standalone)').matches)z();</script>
</main></body></html>`;
    res = new Response(html, { status: 404, headers: { ...headers, 'content-type': 'text/html; charset=utf-8' } });
  }
  if (cookie) res.headers.append('set-cookie', cookie);
  return res;
}

const json = (data, status = 200, cookie) => {
  const res = new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
  if (cookie) res.headers.append('set-cookie', cookie);
  return res;
};

// ------------------------------------------------------------------ Anfrage prüfen
/**
 * @param {Request} request
 * @param {object} o
 *   secret · store (Blobs-ähnlich: get(key,{type:'json'}), setJSON(key,val,{onlyIfNew}) → {modified}, list({prefix}), delete)
 *   next() → Promise<Response> (die eigentliche Datei) · now
 * @returns {Promise<Response>}
 */
export async function handle(request, { secret, store, next, now = Date.now(), log = () => {} }) {
  const url = new URL(request.url);
  const nav = isNavigation(request);
  if (!secret) {
    return nav ? page('Vorübergehend nicht verfügbar', 'Bitte später noch einmal versuchen.', { status: 503, form: false })
      : new Response('Service Unavailable', { status: 503 });
  }

  // ---- Freigabe-Link einlösen
  if (url.searchParams.has('freigabe')) return redeem(request, url, { secret, store, now, log });

  const access = await currentAccess(request, secret, now);

  // ---- Verwaltung (Teil der App, nur mit Zugang – und nie mit einem gesperrten: sonst könnte ein gesperrtes
  // Verwalter-Gerät weiter Freigabe-Links erzeugen)
  if (url.pathname.startsWith('/_zugang/')) {
    if (access && await isRevoked(access, store, log)) return notFound({ nav: false, cookie: cookieHeader('', 0) });
    try { return await api(request, url, access, { secret, store, now, log }); } catch (e) {
      log('Verwaltung fehlgeschlagen', e);
      return json({ ok: false, error: 'Der Speicher ist gerade nicht erreichbar. Bitte in einer Minute noch einmal versuchen.' }, 503);
    }
  }

  // Seite zum Eingeben eines Passworts. Sie nennt keinen Namen; wer nur die Hauptadresse öffnet, sieht sie nicht.
  if (nav && /^\/freigabe\/?$/.test(url.pathname)) {
    if (access && access.role !== 'watch' && !(await isRevoked(access, store, log))) return redirect('/');
    return page('Freigabe', 'Gib hier das Freigabe-Passwort ein, das du bekommen hast.', { status: 200 });
  }

  // Ohne Freigabe: nichts verraten – auch nicht, dass es hier eine App gibt
  if (!access) return notFound({ nav, gate: !SHELL.test(url.pathname) });

  // Zuschauer dürfen nur die Zuschaueransicht öffnen
  if (access.role === 'watch' && nav && !url.searchParams.has('watch')) {
    return page('Nur Zuschauer-Zugang', 'Mit diesem Link kannst du nur das Spiel ansehen. Öffne den Zuschauer-Link, den du bekommen hast.');
  }

  // Gesperrt? (nur bei Seitenaufrufen nachsehen – spart Zeit bei den einzelnen Dateien)
  if (nav && await isRevoked(access, store, log)) return notFound({ cookie: cookieHeader('', 0) });

  const res = await next();
  // Gleitende Verlängerung: bei Seitenaufrufen spätestens wöchentlich ein frisches Cookie
  if (nav && access.role !== 'watch' && now - access.iat > REFRESH_AFTER_MS) {
    const fresh = { ...access, iat: now, exp: now + DEVICE_DAYS * DAY };
    const out = new Response(res.body, res);
    out.headers.append('set-cookie', cookieHeader(await sign(fresh, secret), DEVICE_DAYS * 86400));
    return out;
  }
  return res;
}

/** Wurde dieses Gerät gesperrt (oder abgemeldet)? Ist der Speicher nicht lesbar, gilt der Zugang weiter. */
async function isRevoked(access, store, log) {
  if (!store) return false;
  try { return !!(await store.get(`geraet/${access.id}`, { type: 'json' }))?.revoked; } catch (e) { log('Gerätespeicher nicht lesbar', e); return false; }
}

export async function currentAccess(request, secret, now = Date.now()) {
  const raw = readCookie(request);
  if (!raw) return null;
  const a = await verify(raw, secret);
  if (!a || a.t !== 'acc' || !ROLES[a.role] || !a.id) return null;
  if (a.exp && a.exp < now) return null;
  return a;
}

async function redeem(request, url, { secret, store, now, log }) {
  if (request.method !== 'GET' || isPreview(request)) return notFound({ gate: false });
  let token = url.searchParams.get('freigabe') || '';
  const perPasswort = !!token && !token.includes('.'); // signierte Einladungen enthalten immer einen Punkt
  const was = perPasswort ? 'Passwort' : 'Freigabe-Link';
  const speicherWeg = () => page('Freigabe gerade nicht möglich', 'Der Speicher für Freigaben ist nicht erreichbar. Bitte in einer Minute noch einmal versuchen.', { status: 503 });
  if (perPasswort) {
    const clean = cleanPassword(token);
    let rec = null;
    if (clean) {
      if (!store) return speicherWeg();
      try { rec = await store.get(await passwordKey(clean, secret), { type: 'json' }); } catch (e) { log('Passwort nicht lesbar', e); return speicherWeg(); }
    }
    if (!rec) return page('Passwort stimmt nicht', 'Bitte prüfe jedes Zeichen und versuch es noch einmal. Ein Passwort gilt nur einmal und nur für begrenzte Zeit.');
    token = rec.token;
  }
  const inv = await verify(token, secret);
  // Gefälscht/verändert/unvollständig: wie „gibt es nicht“ (ein freigegebenes Gerät behält seine Offline-Kopie)
  if (!inv || inv.t !== 'inv' || !ROLES[inv.role]) return notFound({ gate: false });
  if (inv.exp && inv.exp < now) {
    return page(`${was} abgelaufen`, `Die Zeit zum Einlösen ist vorbei. Bitte lass dir ${perPasswort ? 'ein neues Passwort' : 'einen neuen Link'} geben.`);
  }
  url.searchParams.delete('freigabe');
  // Ziel immer als Pfad dieser Seite (ein Aufruf wie „//andere-seite.de/?freigabe=…“ darf nicht wegleiten)
  const target = safeNext(inv.next && inv.next !== '/' ? inv.next : `${url.pathname}${url.search}`);
  let existing = await currentAccess(request, secret, now);
  if (existing && await isRevoked(existing, store, log)) existing = null; // gesperrt zählt nicht als freigegeben
  // Derselbe Link auf demselben Gerät noch einmal geöffnet → einfach weiter. Ebenso, wenn das Gerät schon mindestens so viel darf:
  // Es bleibt, was es ist (ein Hauptgerät wird durch einen Geräte- oder Zuschauer-Link nicht herabgestuft), und nichts wird verbraucht.
  if (existing && (existing.inv === inv.id || (existing.role !== 'watch' && RANG[existing.role] >= RANG[inv.role]))) return redirect(target);
  if (inv.once) {
    if (!store) return speicherWeg();
    const plaetze = Math.min(5, Math.max(1, Math.floor(inv.max) || 1));
    let modified = false;
    try {
      for (let i = 1; i <= plaetze && !modified; i++) {
        ({ modified } = await store.setJSON(`einladung/${inv.id}${i > 1 ? `~${i}` : ''}`, { at: now, role: inv.role, name: inv.name }, { onlyIfNew: true }));
      }
    } catch (e) {
      log('Einladung nicht speicherbar', e);
      return speicherWeg();
    }
    if (!modified) {
      return page(`${was} schon benutzt`, perPasswort ? 'Dieses Passwort wurde bereits eingelöst und gilt nur einmal. Bitte lass dir ein neues geben.'
        : 'Dieser Link wurde bereits auf einem anderen Gerät eingelöst. Bitte lass dir einen neuen Link geben.');
    }
  }
  const acc = accessFor(inv, now);
  if (existing && existing.role !== 'watch') acc.id = existing.id; // aufgestuft: dasselbe Gerät, kein zweiter Eintrag in der Liste
  if (store) {
    try { await store.setJSON(`geraet/${acc.id}`, { name: acc.name, role: acc.role, inv: inv.id, created: now, ua: (request.headers.get('user-agent') || '').slice(0, 160) }); } catch (e) { log('Gerät nicht speicherbar', e); }
  }
  const maxAge = (acc.exp - now) / 1000;
  return redirect(target, cookieHeader(await sign(acc, secret), maxAge));
}

function redirect(location, cookie) {
  const res = new Response(null, { status: 303, headers: { location, 'cache-control': 'no-store' } });
  if (cookie) res.headers.append('set-cookie', cookie);
  return res;
}

async function readBody(request) {
  try { return await request.json(); } catch { return {}; }
}

async function api(request, url, access, { secret, store, now, log }) {
  const route = url.pathname.slice('/_zugang/'.length);
  if (!access) return notFound({ nav: false });
  const me = { id: access.id, role: access.role, roleText: ROLES[access.role], name: access.name, exp: access.exp };
  if (route === 'ich' && request.method === 'GET') {
    // Name aus der Geräteliste (kann umbenannt worden sein), sonst der aus dem Cookie
    if (store) { try { const rec = await store.get(`geraet/${access.id}`, { type: 'json' }); if (rec?.name) me.name = rec.name; } catch (e) { log(e); } }
    return json({ ok: true, aktiv: true, ...me });
  }
  if (route === 'abmelden' && request.method === 'POST') {
    // Nicht löschen, sondern sperren: Eine Kopie des Cookies (z. B. aus einer Sicherung) gilt danach auch nicht mehr
    if (store) {
      try {
        const rec = await store.get(`geraet/${access.id}`, { type: 'json' });
        await store.setJSON(`geraet/${access.id}`, { ...(rec || { name: access.name, role: access.role, inv: access.inv }), revoked: now, abgemeldet: true });
      } catch (e) { log(e); }
    }
    return json({ ok: true }, 200, cookieHeader('', 0));
  }
  if (access.role !== 'admin') return json({ ok: false, error: 'Nur für den Verwalter' }, 403);
  // Schutz gegen fremde Seiten, die Anfragen im Namen des Verwalters schicken
  if (request.method === 'POST') {
    const origin = request.headers.get('origin');
    if (origin && origin !== url.origin) return json({ ok: false, error: 'Fremde Herkunft' }, 403);
    if (!(request.headers.get('content-type') || '').includes('application/json')) return json({ ok: false, error: 'Falsches Format' }, 415);
  }
  if (route === 'link' && request.method === 'POST') {
    const b = await readBody(request);
    const role = ROLES[b.role] ? b.role : 'device';
    const { token, invite } = await makeInvite({ role, name: b.name, days: b.days, next: b.next, max: b.max, now }, secret);
    return json({ ok: true, url: `${url.origin}/?freigabe=${token}`, invite: { role: invite.role, name: invite.name, exp: invite.exp, once: invite.once } });
  }
  if (route === 'passwort' && request.method === 'POST') {
    const b = await readBody(request);
    if (b.role === 'watch') return json({ ok: false, error: 'Zuschauer bekommen einen Link, kein Passwort' }, 400);
    if (!store) return json({ ok: false, error: 'Speicher nicht verfügbar' }, 503);
    const { pw, invite } = await makePassword({ role: b.role === 'admin' ? 'admin' : 'device', name: b.name, days: b.days }, { secret, store, now, log });
    return json({ ok: true, passwort: pw, seite: `${url.origin}/freigabe`, invite: { role: invite.role, name: invite.name, exp: invite.exp, once: true } });
  }
  if (route === 'geraete' && request.method === 'GET') {
    if (!store) return json({ ok: false, error: 'Speicher nicht verfügbar' }, 503);
    // Alle Geräte, auch gesperrte (sie dürfen nie gelöscht werden: ohne Eintrag gälte ihr Cookie wieder).
    // In Gruppen gleichzeitig lesen – nacheinander dauerte es mit jedem Gerät länger
    const { blobs } = await store.list({ prefix: 'geraet/' });
    const list = [];
    for (let i = 0; i < blobs.length; i += 25) {
      const recs = await Promise.all(blobs.slice(i, i + 25).map(async (b) => [b.key, await store.get(b.key, { type: 'json' })]));
      for (const [key, rec] of recs) if (rec) list.push({ id: key.slice('geraet/'.length), ...rec, ich: key === `geraet/${access.id}` });
    }
    list.sort((a, b) => (b.created || 0) - (a.created || 0));
    return json({ ok: true, geraete: list });
  }
  if (route === 'sperren' && request.method === 'POST') {
    const b = await readBody(request);
    const id = String(b.id || '');
    if (!/^[A-Za-z0-9_-]{6,40}$/.test(id)) return json({ ok: false, error: 'Ungültige Kennung' }, 400);
    if (id === access.id) return json({ ok: false, error: 'Das eigene Gerät kann nicht gesperrt werden' }, 400);
    if (!store) return json({ ok: false, error: 'Speicher nicht verfügbar' }, 503);
    const rec = await store.get(`geraet/${id}`, { type: 'json' });
    if (!rec) return json({ ok: false, error: 'Gerät nicht gefunden' }, 404);
    await store.setJSON(`geraet/${id}`, { ...rec, revoked: now });
    return json({ ok: true });
  }
  if (route === 'umbenennen' && request.method === 'POST') {
    const b = await readBody(request);
    const id = String(b.id || '');
    if (!/^[A-Za-z0-9_-]{6,40}$/.test(id)) return json({ ok: false, error: 'Ungültige Kennung' }, 400);
    const name = cleanName(b.name, '');
    if (!name) return json({ ok: false, error: 'Bitte einen Namen angeben' }, 400);
    if (!store) return json({ ok: false, error: 'Speicher nicht verfügbar' }, 503);
    const rec = await store.get(`geraet/${id}`, { type: 'json' });
    if (!rec) return json({ ok: false, error: 'Gerät nicht gefunden' }, 404);
    await store.setJSON(`geraet/${id}`, { ...rec, name });
    return json({ ok: true, name });
  }
  return json({ ok: false, error: 'Unbekannt' }, 404);
}
