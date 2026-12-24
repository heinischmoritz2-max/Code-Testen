// Tests für den Zugangsschutz (netlify/zugang/core.js) – ohne Netlify, mit einem Speicher im Arbeitsspeicher.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  sign, verify, makeInvite, safeNext, handle, readCookie, isNavigation, randomPassword, cleanPassword, COOKIE, REFRESH_AFTER_MS, GATE_HEADER,
} from '../netlify/zugang/core.js';

const SECRET = 'test-geheimnis-0123456789abcdef';
const ORIGIN = 'https://dartkamm.example';

function memStore() {
  const m = new Map();
  return {
    m,
    async get(k) { return m.has(k) ? structuredClone(m.get(k)) : null; },
    async setJSON(k, v, o = {}) { if (o.onlyIfNew && m.has(k)) return { modified: false }; m.set(k, structuredClone(v)); return { modified: true }; },
    async list({ prefix = '' } = {}) { return { blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }; },
    async delete(k) { m.delete(k); },
  };
}

const APP = () => new Response('<html>App</html>', { status: 200, headers: { 'content-type': 'text/html' } });

function req(path, { cookie, nav = true, method = 'GET', body, headers = {} } = {}) {
  const h = new Headers(headers);
  if (nav) { h.set('sec-fetch-mode', 'navigate'); h.set('sec-fetch-dest', 'document'); h.set('accept', 'text/html'); } else h.set('sec-fetch-mode', 'cors');
  if (cookie) h.set('cookie', cookie);
  return new Request(ORIGIN + path, { method, headers: h, body });
}

/** Set-Cookie → „name=wert“ für die nächste Anfrage. */
function cookieOf(res) {
  const sc = res.headers.get('set-cookie');
  return sc ? sc.split(';')[0] : null;
}

async function redeemAs(token, { store, now, cookie } = {}) {
  return handle(req(`/?freigabe=${token}`, { cookie }), { secret: SECRET, store, next: APP, now });
}

test('Signatur: echt wird erkannt, verändert/fremder Schlüssel nicht', async () => {
  const t = await sign({ a: 1, b: 'ä' }, SECRET);
  assert.deepEqual(await verify(t, SECRET), { a: 1, b: 'ä' });
  assert.equal(await verify(t, 'anderer-schluessel'), null);
  const [body, sig] = t.split('.');
  const fake = btoa(JSON.stringify({ a: 2, b: 'ä' })).replace(/=+$/, '');
  assert.equal(await verify(`${fake}.${sig}`, SECRET), null);
  assert.equal(await verify(`${body}.${sig}x`, SECRET), null);
  assert.equal(await verify(`${body}`, SECRET), null);
  assert.equal(await verify(`${t}.mehr`, SECRET), null);
  assert.equal(await verify(null, SECRET), null);
});

test('safeNext lässt nur eigene Pfade zu', () => {
  assert.equal(safeNext('/?join=ABC#camera'), '/?join=ABC#camera');
  for (const bad of ['https://boese.de', '//boese.de', '/\\boese.de', 'javascript:alert(1)', '/a\nb', '', null, 'x'.repeat(10)]) assert.equal(safeNext(bad), '/');
});

test('ohne Schlüssel: 503, keine App', async () => {
  let called = false;
  const res = await handle(req('/'), { secret: '', store: memStore(), next: () => { called = true; return APP(); } });
  assert.equal(res.status, 503);
  assert.equal(called, false);
  assert.match(await res.text(), /nicht verfügbar/);
});

test('ohne Freigabe: nur „Seite nicht gefunden“ (404) – kein Name, keine Sperrseite, keine App', async () => {
  const store = memStore();
  let called = false;
  const next = () => { called = true; return APP(); };
  const page = await handle(req('/'), { secret: SECRET, store, next });
  assert.equal(page.status, 404);
  assert.equal(page.headers.get(GATE_HEADER), 'gesperrt', 'Service Worker soll die Offline-Kopie löschen');
  assert.equal(page.headers.get('x-robots-tag'), 'noindex');
  const html = await page.text();
  assert.match(html, /<title>Seite nicht gefunden<\/title>/);
  assert.doesNotMatch(html, /DartKamm|Freigabe|freigegeben|🔒/, 'verrät nichts über die App');
  assert.match(html, /id="f"[^>]*>/, 'verstecktes Feld für die Home-Bildschirm-App');
  assert.match(html, /form\{display:none/);
  const file = await handle(req('/js/app.js', { nav: false }), { secret: SECRET, store, next });
  assert.equal(file.status, 404);
  assert.equal(await file.text(), 'Not Found');
  assert.equal(file.headers.get(GATE_HEADER), 'gesperrt');
  // Hülle (Manifest, Symbole, Userscript): auch 404, aber ohne Sperr-Kopfzeile (Browser holen sie teils ohne Cookie)
  for (const p of ['/manifest.webmanifest', '/icons/icon-180.png', '/favicon.ico', '/bridge/userscript.user.js']) {
    const h = await handle(req(p, { nav: false }), { secret: SECRET, store, next });
    assert.equal(h.status, 404, p);
    assert.equal(h.headers.get(GATE_HEADER), null, p);
  }
  const api = await handle(req('/_zugang/ich', { nav: false }), { secret: SECRET, store, next });
  assert.equal(api.status, 404);
  assert.equal(await api.text(), 'Not Found');
  const fake = await handle(req('/', { cookie: `${COOKIE}=abc.def` }), { secret: SECRET, store, next });
  assert.equal(fake.status, 404);
  // Link mit altem/fremdem Schlüssel (z. B. nach Schlüsselwechsel) → ebenfalls „gibt es nicht“
  const { token } = await makeInvite({ role: 'admin', multi: true }, 'alter-schluessel');
  const old = await handle(req(`/?freigabe=${token}`), { secret: SECRET, store, next });
  assert.equal(old.status, 404);
  assert.equal(old.headers.get('set-cookie'), null);
  assert.equal(called, false, 'App wird nie ausgeliefert');
});

test('Gerät: Link einmal einlösbar, danach Zugang zu Seite und Dateien', async () => {
  const store = memStore();
  const { token } = await makeInvite({ role: 'device', name: 'iPad Wohnzimmer' }, SECRET);
  const r1 = await redeemAs(token, { store });
  assert.equal(r1.status, 303);
  assert.equal(r1.headers.get('location'), '/');
  const sc = r1.headers.get('set-cookie');
  assert.match(sc, /^__Host-dk_zugang=/);
  assert.match(sc, /HttpOnly/); assert.match(sc, /Secure/); assert.match(sc, /SameSite=Lax/); assert.match(sc, /Path=\//);
  assert.match(sc, /Max-Age=34560000/);
  const cookie = cookieOf(r1);
  assert.equal((await handle(req('/', { cookie }), { secret: SECRET, store, next: APP })).status, 200);
  assert.equal((await handle(req('/js/app.js', { cookie, nav: false }), { secret: SECRET, store, next: APP })).status, 200);
  // Gerät im Speicher
  const devs = [...store.m.keys()].filter((k) => k.startsWith('geraet/'));
  assert.equal(devs.length, 1);
  assert.equal(store.m.get(devs[0]).name, 'iPad Wohnzimmer');
  // Derselbe Link auf demselben Gerät noch einmal → einfach weiter
  const again = await redeemAs(token, { store, cookie });
  assert.equal(again.status, 303);
  assert.equal(again.headers.get('set-cookie'), null);
  // Weitergeleitet an ein anderes Gerät → abgelehnt
  const other = await redeemAs(token, { store });
  assert.equal(other.status, 403);
  assert.match(await other.text(), /schon benutzt/);
  // … das freigegebene Gerät, das so einen Link öffnet, verliert dadurch nicht seine Offline-Kopie
  const usedOnGood = await redeemAs(token, { store, cookie: cookieOf(await redeemAs((await makeInvite({ role: 'device' }, SECRET)).token, { store })) });
  assert.equal(usedOnGood.headers.get(GATE_HEADER), null);
});

test('Einlösen: abgelaufen, verändert, Speicher kaputt', async () => {
  const store = memStore();
  const now = Date.now();
  const { token } = await makeInvite({ role: 'device', days: 2, now }, SECRET);
  const late = await redeemAs(token, { store, now: now + 3 * 864e5 });
  assert.equal(late.status, 403);
  assert.match(await late.text(), /abgelaufen/);
  const at = token.indexOf('.') + 5; // ein Zeichen der Signatur sicher ändern (am Ende könnte zufällig schon dasselbe stehen)
  const bad = await redeemAs(token.slice(0, at) + (token[at] === 'x' ? 'y' : 'x') + token.slice(at + 1), { store });
  assert.equal(bad.status, 404);
  assert.match(await bad.text(), /nicht gefunden/);
  assert.equal(bad.headers.get(GATE_HEADER), null, 'ein freigegebenes Gerät mit kaputtem Link behält seine Offline-Kopie');
  const broken = { ...memStore(), async setJSON() { throw new Error('weg'); } };
  const r = await redeemAs(token, { store: broken });
  assert.equal(r.status, 503);
  assert.equal(r.headers.get('set-cookie'), null);
  const none = await redeemAs(token, { store: null });
  assert.equal(none.status, 503);
});

test('Einlösen leitet auf das Ziel weiter (z. B. Kamera-Kopplung) und behält andere Parameter', async () => {
  const store = memStore();
  const { token } = await makeInvite({ role: 'device', next: '/?join=AB12#camera' }, SECRET);
  const r = await redeemAs(token, { store });
  assert.equal(r.headers.get('location'), '/?join=AB12#camera');
  const t2 = (await makeInvite({ role: 'device' }, SECRET)).token;
  const r2 = await handle(req(`/?watch=XYZ&freigabe=${t2}`), { secret: SECRET, store, next: APP });
  assert.equal(r2.headers.get('location'), '/?watch=XYZ');
  const evil = (await makeInvite({ role: 'device', next: '//boese.de' }, SECRET)).token;
  assert.equal((await redeemAs(evil, { store })).headers.get('location'), '/');
});

test('Zuschauer: mehrfach einlösbar, nur Zuschaueransicht, Zugang endet mit dem Link', async () => {
  const store = memStore();
  const now = Date.now();
  const { token, invite } = await makeInvite({ role: 'watch', next: '/?watch=ROOM1', now }, SECRET);
  assert.equal(invite.once, false);
  const a = await redeemAs(token, { store, now });
  const b = await redeemAs(token, { store, now });
  assert.equal(a.status, 303); assert.equal(b.status, 303);
  assert.equal(a.headers.get('location'), '/?watch=ROOM1');
  assert.match(a.headers.get('set-cookie'), /Max-Age=86400/);
  const cookie = cookieOf(a);
  assert.equal((await handle(req('/?watch=ROOM1', { cookie }), { secret: SECRET, store, next: APP, now })).status, 200);
  assert.equal((await handle(req('/js/app.js', { cookie, nav: false }), { secret: SECRET, store, next: APP, now })).status, 200);
  const home = await handle(req('/', { cookie }), { secret: SECRET, store, next: APP, now });
  assert.equal(home.status, 403);
  assert.match(await home.text(), /Nur Zuschauer-Zugang/);
  const tomorrow = await handle(req('/?watch=ROOM1', { cookie }), { secret: SECRET, store, next: APP, now: now + 2 * 864e5 });
  assert.equal(tomorrow.status, 404);
  // Zuschauer dürfen nichts verwalten
  const api = await handle(req('/_zugang/link', { cookie, nav: false, method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } }), { secret: SECRET, store, next: APP, now });
  assert.equal(api.status, 403);
});

async function adminCookie(store) {
  const { token } = await makeInvite({ role: 'admin', name: 'Verwalter (Hauptschlüssel)', multi: true }, SECRET);
  return cookieOf(await redeemAs(token, { store }));
}
const post = (path, cookie, data, headers = {}) => req(path, { cookie, nav: false, method: 'POST', body: JSON.stringify(data), headers: { 'content-type': 'application/json', origin: ORIGIN, ...headers } });

test('Hauptschlüssel: ohne Ablauf, mehrfach nutzbar', async () => {
  const { invite, token } = await makeInvite({ role: 'admin', multi: true }, SECRET);
  assert.equal(invite.exp, undefined);
  assert.equal(invite.once, false);
  const store = memStore();
  assert.equal((await redeemAs(token, { store, now: Date.now() + 1000 * 864e5 })).status, 303);
  assert.equal((await redeemAs(token, { store })).status, 303);
});

test('Verwaltung: ich, Link erstellen, Geräteliste, sperren, abmelden', async () => {
  const store = memStore();
  const admin = await adminCookie(store);
  const ich = await handle(req('/_zugang/ich', { cookie: admin, nav: false }), { secret: SECRET, store, next: APP });
  const me = await ich.json();
  assert.equal(me.role, 'admin'); assert.equal(me.roleText, 'Hauptgerät');

  const mk = await handle(post('/_zugang/link', admin, { role: 'device', name: 'iPhone <Kamera>', days: 3, next: '/?join=X#camera' }), { secret: SECRET, store, next: APP });
  assert.equal(mk.status, 200);
  const made = await mk.json();
  assert.ok(made.url.startsWith(`${ORIGIN}/?freigabe=`));
  assert.equal(made.invite.name, 'iPhone Kamera');
  assert.equal(made.invite.once, true);
  const token = new URL(made.url).searchParams.get('freigabe');
  const dev = cookieOf(await redeemAs(token, { store }));

  // Geräte sehen
  const list = await (await handle(req('/_zugang/geraete', { cookie: admin, nav: false }), { secret: SECRET, store, next: APP })).json();
  assert.equal(list.geraete.length, 2);
  const phone = list.geraete.find((g) => g.name === 'iPhone Kamera');
  assert.ok(phone && !phone.ich);
  const mine = list.geraete.find((g) => g.ich);
  assert.equal(mine.role, 'admin');

  // Normales Gerät darf nicht verwalten
  assert.equal((await handle(post('/_zugang/link', dev, { role: 'admin' }), { secret: SECRET, store, next: APP })).status, 403);
  assert.equal((await handle(req('/_zugang/geraete', { cookie: dev, nav: false }), { secret: SECRET, store, next: APP })).status, 403);
  // Fremde Herkunft / falsches Format
  assert.equal((await handle(post('/_zugang/link', admin, {}, { origin: 'https://boese.de' }), { secret: SECRET, store, next: APP })).status, 403);
  assert.equal((await handle(post('/_zugang/link', admin, {}, { 'content-type': 'text/plain' }), { secret: SECRET, store, next: APP })).status, 415);
  // Eigenes Gerät nicht sperrbar
  assert.equal((await handle(post('/_zugang/sperren', admin, { id: mine.id }), { secret: SECRET, store, next: APP })).status, 400);
  assert.equal((await handle(post('/_zugang/sperren', admin, { id: 'gibtsnicht1' }), { secret: SECRET, store, next: APP })).status, 404);
  // Sperren → Gerät ausgesperrt, Cookie wird gelöscht
  assert.equal((await handle(post('/_zugang/sperren', admin, { id: phone.id }), { secret: SECRET, store, next: APP })).status, 200);
  const blocked = await handle(req('/', { cookie: dev }), { secret: SECRET, store, next: APP });
  assert.equal(blocked.status, 404);
  assert.match(await blocked.text(), /Seite nicht gefunden/);
  assert.equal(blocked.headers.get(GATE_HEADER), 'gesperrt');
  assert.match(blocked.headers.get('set-cookie'), /Max-Age=0/);

  // Abmelden
  const out = await handle(req('/_zugang/abmelden', { cookie: admin, nav: false, method: 'POST' }), { secret: SECRET, store, next: APP });
  assert.equal(out.status, 200);
  assert.match(out.headers.get('set-cookie'), /Max-Age=0/);
  assert.ok(store.m.get(`geraet/${mine.id}`).revoked, 'abgemeldetes Gerät ist gesperrt');
  // eine aufbewahrte Kopie des Cookies hilft danach nicht mehr
  assert.equal((await handle(req('/', { cookie: admin }), { secret: SECRET, store, next: APP })).status, 404);
  // Ohne Zugang keine Verwaltung
  assert.equal((await handle(req('/_zugang/ich', { nav: false }), { secret: SECRET, store, next: APP })).status, 404);
});

test('Cookie verlängert sich bei Benutzung (gleitend), nicht bei jeder Datei', async () => {
  const store = memStore();
  const t0 = Date.now();
  const { token } = await makeInvite({ role: 'device', now: t0 }, SECRET);
  const cookie = cookieOf(await redeemAs(token, { store, now: t0 }));
  const soon = await handle(req('/', { cookie }), { secret: SECRET, store, next: APP, now: t0 + 864e5 });
  assert.equal(soon.headers.get('set-cookie'), null);
  const later = t0 + REFRESH_AFTER_MS + 1000;
  const file = await handle(req('/js/app.js', { cookie, nav: false }), { secret: SECRET, store, next: APP, now: later });
  assert.equal(file.headers.get('set-cookie'), null);
  const nav = await handle(req('/', { cookie }), { secret: SECRET, store, next: APP, now: later });
  assert.equal(nav.status, 200);
  assert.equal(await nav.text(), '<html>App</html>');
  assert.match(nav.headers.get('set-cookie'), /^__Host-dk_zugang=.*Max-Age=34560000/);
  // Nach 400 Tagen ohne Benutzung ist Schluss
  assert.equal((await handle(req('/', { cookie }), { secret: SECRET, store, next: APP, now: t0 + 401 * 864e5 })).status, 404);
});

test('Hilfsfunktionen: Cookie lesen, Seitenaufruf erkennen', () => {
  const r = new Request(ORIGIN, { headers: { cookie: `a=1; ${COOKIE}=x.y ; b=2` } });
  assert.equal(readCookie(r), 'x.y');
  assert.equal(readCookie(new Request(ORIGIN)), null);
  assert.equal(isNavigation(new Request(ORIGIN, { headers: { 'sec-fetch-mode': 'navigate' } })), true);
  assert.equal(isNavigation(new Request(ORIGIN, { headers: { 'sec-fetch-mode': 'same-origin', 'sec-fetch-dest': 'document' } })), true, 'vom Service Worker weitergereicht');
  assert.equal(isNavigation(new Request(ORIGIN, { headers: { 'sec-fetch-mode': 'cors', accept: 'text/html' } })), false);
  assert.equal(isNavigation(new Request(ORIGIN, { headers: { accept: 'text/html,*/*' } })), true);
  assert.equal(isNavigation(new Request(ORIGIN, { method: 'POST', headers: { 'sec-fetch-mode': 'navigate' } })), false);
});

test('Gesperrtes Verwalter-Gerät kann die Verwaltung nicht mehr benutzen (keine neuen Links)', async () => {
  const store = memStore();
  const admin1 = await adminCookie(store);
  const admin2 = await adminCookie(store);
  const list = await (await handle(req('/_zugang/geraete', { cookie: admin1, nav: false }), { secret: SECRET, store, next: APP })).json();
  const other = list.geraete.find((g) => !g.ich);
  assert.equal((await handle(post('/_zugang/sperren', admin1, { id: other.id }), { secret: SECRET, store, next: APP })).status, 200);
  // Kopie des gesperrten Verwalter-Cookies: weder Link erstellen noch Geräte sehen noch sperren
  const mk = await handle(post('/_zugang/link', admin2, { role: 'admin' }), { secret: SECRET, store, next: APP });
  assert.equal(mk.status, 404);
  assert.match(mk.headers.get('set-cookie'), /Max-Age=0/);
  assert.equal((await handle(req('/_zugang/geraete', { cookie: admin2, nav: false }), { secret: SECRET, store, next: APP })).status, 404);
  assert.equal((await handle(req('/_zugang/ich', { cookie: admin2, nav: false }), { secret: SECRET, store, next: APP })).status, 404);
  // der nicht gesperrte Verwalter darf weiter
  assert.equal((await handle(post('/_zugang/link', admin1, { role: 'device' }), { secret: SECRET, store, next: APP })).status, 200);
});

test('Einlösen leitet nie auf eine fremde Seite weiter (auch nicht über „//…“ im Pfad)', async () => {
  const store = memStore();
  const { token } = await makeInvite({ role: 'watch' }, SECRET);
  for (const path of ['//boese.example/', '/\\boese.example/']) {
    const res = await handle(req(`${path}?freigabe=${token}`), { secret: SECRET, store, next: APP });
    assert.equal(res.status, 303);
    const loc = res.headers.get('location');
    assert.ok(loc.startsWith('/') && !loc.startsWith('//') && !loc.startsWith('/\\'), `Ziel bleibt auf der Seite: ${loc}`);
  }
});

test('Verwaltung: Gerät umbenennen (nur Verwalter, Name bereinigt, „ich“ zeigt den neuen Namen)', async () => {
  const store = memStore();
  const admin = await adminCookie(store);
  const { token } = await makeInvite({ role: 'device', name: 'Neues Gerät' }, SECRET);
  const dev = cookieOf(await redeemAs(token, { store }));
  const list = await (await handle(req('/_zugang/geraete', { cookie: admin, nav: false }), { secret: SECRET, store, next: APP })).json();
  const g = list.geraete.find((x) => x.name === 'Neues Gerät');
  // normales Gerät darf nicht umbenennen
  assert.equal((await handle(post('/_zugang/umbenennen', dev, { id: g.id, name: 'X' }), { secret: SECRET, store, next: APP })).status, 403);
  assert.equal((await handle(post('/_zugang/umbenennen', admin, { id: g.id, name: '  ' }), { secret: SECRET, store, next: APP })).status, 400);
  assert.equal((await handle(post('/_zugang/umbenennen', admin, { id: 'gibtsnicht1', name: 'iPhone' }), { secret: SECRET, store, next: APP })).status, 404);
  const r = await handle(post('/_zugang/umbenennen', admin, { id: g.id, name: 'i<Phone>' }), { secret: SECRET, store, next: APP });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).name, 'iPhone');
  assert.equal(store.m.get(`geraet/${g.id}`).name, 'iPhone');
  const me = await (await handle(req('/_zugang/ich', { cookie: dev, nav: false }), { secret: SECRET, store, next: APP })).json();
  assert.equal(me.name, 'iPhone');
  // Zugang bleibt bestehen
  assert.equal((await handle(req('/', { cookie: dev }), { secret: SECRET, store, next: APP })).status, 200);
});

test('Link-Vorschau, HEAD und Vorabladen verbrauchen einen Einmal-Link nicht', async () => {
  const store = memStore();
  const { token } = await makeInvite({ role: 'device', name: 'iPhone' }, SECRET);
  const open = (headers, method = 'GET') => handle(req(`/?freigabe=${token}`, { headers, method }), { secret: SECRET, store, next: APP });
  const bots = [
    'WhatsApp/2.24.6.77 i', // auch Signal meldet sich so
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_11_1) AppleWebKit/601.2.4 (KHTML, like Gecko) Version/9.0.1 Safari/601.2.4 facebookexternalhit/1.1 Facebot Twitterbot/1.0', // iMessage
    'TelegramBot (like TwitterBot)', 'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)', 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)',
    'LinkedInBot/1.0 (compatible; Mozilla/5.0)', 'Mozilla/5.0 (Windows NT 6.1; WOW64) SkypeUriPreview Preview/0.5 skype-url-preview@microsoft.com', 'Mozilla/5.0 (compatible; Googlebot/2.1)', 'Mozilla/5.0 (compatible; bingbot/2.0)',
  ];
  const tries = [...bots.map((ua) => [{ 'user-agent': ua }]), [{}, 'HEAD'], [{ 'sec-purpose': 'prefetch;prerender' }], [{ purpose: 'prefetch' }], [{ 'x-purpose': 'preview' }]];
  for (const [headers, method] of tries) {
    const res = await open(headers, method);
    const what = JSON.stringify([headers, method]);
    assert.equal(res.status, 404, what);
    assert.equal(res.headers.get('set-cookie'), null, what);
    assert.equal(res.headers.get(GATE_HEADER), null, what);
  }
  assert.equal(store.m.size, 0, 'nichts eingelöst, kein Geist-Gerät in der Liste');
  // danach öffnet das echte Gerät den Link
  const real = await open({ 'user-agent': 'Mozilla/5.0 (Linux; Android 13; CUBOT X70) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36' });
  assert.equal(real.status, 303);
  assert.ok(cookieOf(real));
});

test('Geräteliste: vollständig auch bei vielen Geräten; Speicherfehler wird verständlich gemeldet', async () => {
  const store = memStore();
  const { token } = await makeInvite({ role: 'admin', name: 'Chef' }, SECRET);
  const cookie = cookieOf(await redeemAs(token, { store }));
  for (let i = 0; i < 260; i++) store.m.set(`geraet/alt-${i}`, { name: `Gerät ${i}`, role: 'device', created: i, ...(i % 2 ? { revoked: 1 } : {}) });
  let open = 0, max = 0;
  const get = store.get.bind(store);
  store.get = async (k) => { max = Math.max(max, ++open); await new Promise((r) => { setTimeout(r, 1); }); open--; return get(k); };
  const list = () => handle(req('/_zugang/geraete', { cookie, nav: false }), { secret: SECRET, store, next: APP });
  const { geraete } = await (await list()).json();
  assert.equal(geraete.length, 261);
  assert.equal(geraete.at(-1).name, 'Gerät 0', 'neueste zuerst');
  assert.ok(max > 1 && max <= 25, `gleichzeitig gelesen: ${max}`);
  store.list = async () => { throw new Error('Speicher weg'); };
  const res = await list();
  assert.equal(res.status, 503);
  assert.match((await res.json()).error, /nicht erreichbar/);
});

test('Ein Geräte-Cookie ist kein Freigabe-Link und umgekehrt; dreiteilige Schlüssel gelten nicht', async () => {
  const store = memStore();
  const { token } = await makeInvite({ role: 'device', name: 'iPad' }, SECRET);
  const cookie = cookieOf(await redeemAs(token, { store }));
  const wert = cookie.split('=').slice(1).join('=');
  const r = await redeemAs(wert, { store });
  assert.equal(r.status, 404, 'das Cookie eines Geräts darf keine weiteren Geräte freischalten');
  assert.equal(r.headers.get('set-cookie'), null);
  const o = { secret: SECRET, store, next: APP };
  assert.equal((await handle(req('/', { cookie: `${COOKIE}=${token}` }), o)).status, 404, 'eine Einladung ist noch kein Zugang');
  assert.equal(await verify(`${wert}.x`, SECRET), null);
  for (const kaputt of ['', '.', 'a.', '.b', 'x'.repeat(5000), null]) assert.equal(await verify(kaputt, SECRET), null);
  for (const t of [{ t: 'inv', id: 'x', role: 'chef' }, { t: 'acc', id: 'x', role: 'chef' }, { t: 'acc', role: 'admin' }]) {
    const s = await sign(t, SECRET);
    assert.equal((await redeemAs(s, { store })).headers.get('set-cookie'), null);
    assert.equal((await handle(req('/', { cookie: `${COOKIE}=${s}` }), o)).status, 404, JSON.stringify(t));
  }
});

test('Speicher gestört: freigegebene Geräte kommen weiter hinein, Fremde nie', async () => {
  const { token } = await makeInvite({ role: 'device' }, SECRET);
  const cookie = cookieOf(await redeemAs(token, { store: memStore() }));
  for (const store of [null, { ...memStore(), async get() { throw new Error('weg'); } }]) {
    const o = { secret: SECRET, store, next: APP };
    assert.equal((await handle(req('/', { cookie }), o)).status, 200);
    assert.equal((await handle(req('/'), o)).status, 404);
  }
  // Abmelden sperrt das Cookie auch dann, wenn das Gerät nie in der Liste stand
  const store = memStore(); const o = { secret: SECRET, store, next: APP };
  assert.equal((await handle(req('/_zugang/abmelden', { cookie, nav: false, method: 'POST' }), o)).status, 200);
  assert.equal((await handle(req('/', { cookie }), o)).status, 404);
});

test('Gültigkeit von Freigaben bleibt in den Grenzen', async () => {
  const tage = async (role, days) => { const now = 1e12; return ((await makeInvite({ role, days, now }, SECRET)).invite.exp - now) / 864e5; };
  assert.deepEqual([await tage('watch'), await tage('watch', 3), await tage('watch', 99), await tage('watch', -5)], [1, 3, 7, 1]);
  assert.deepEqual([await tage('device'), await tage('device', 3), await tage('device', 99), await tage('device', -5)], [7, 3, 30, 1]);
  await assert.rejects(makeInvite({ role: 'chef' }, SECRET), /Unbekannte Rolle/);
});

test('Sperrseiten haben eigene strenge Sicherheitsköpfe und keine Ereignis-Attribute', async () => {
  const o = { secret: SECRET, store: memStore(), next: APP };
  const { token } = await makeInvite({ role: 'device', days: 1, now: 1000 }, SECRET);
  const { token: zuschauer } = await makeInvite({ role: 'watch' }, SECRET);
  const cookie = cookieOf(await redeemAs(zuschauer, o));
  for (const res of [await handle(req('/'), o), await redeemAs(token, o), await handle(req('/', { cookie }), o)]) {
    assert.ok(res.status >= 400);
    const csp = res.headers.get('content-security-policy');
    for (const teil of ["default-src 'none'", "frame-ancestors 'none'", "script-src-attr 'none'"]) assert.ok(csp.includes(teil), teil);
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
    assert.doesNotMatch(await res.text(), /\son[a-z]+=/);
  }
});

// ------------------------------------------------------------------ Freigabe-Passwörter und Hauptgeräte
async function geraet(role, store, extra = {}) {
  const { token } = await makeInvite({ role, name: role, ...extra }, SECRET);
  return cookieOf(await redeemAs(token, { store }));
}
const sende = (route, cookie, body, o) => handle(req(`/_zugang/${route}`, { cookie, nav: false, method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN }, body: JSON.stringify(body) }), o);
const werBin = async (cookie, o) => (await handle(req('/_zugang/ich', { cookie, nav: false }), o)).json();

test('Passwort: Zeichen gleichmäßig verteilt, keine Verwechsler; Eingabe großzügig, Falsches nie gültig', () => {
  const zaehler = new Map(); const n = 4000; const alle = new Set();
  for (let i = 0; i < n; i++) {
    const pw = randomPassword(); alle.add(pw);
    assert.match(pw, /^[A-HJKMNP-Z2-9]{5}-[A-HJKMNP-Z2-9]{5}$/);
    for (const c of pw.replace('-', '')) zaehler.set(c, (zaehler.get(c) || 0) + 1);
  }
  assert.equal(alle.size, n);
  assert.equal(zaehler.size, 31);
  const soll = n * 10 / 31; // ≈ 1290, Streuung ≈ 35
  for (const [c, k] of zaehler) assert.ok(Math.abs(k - soll) < 6 * Math.sqrt(soll), `${c}: ${k} statt etwa ${soll.toFixed(0)}`);
  for (const t of ['K7MX4-TQ9HP', 'k7mx4tq9hp', ' K7MX4 – TQ9HP ', 'k7mx4_tq9hp.']) assert.equal(cleanPassword(t), 'K7MX4TQ9HP', t);
  for (const t of ['', null, undefined, 'K7MX4-TQ9H', 'K7MX4-TQ9HPP', 'K7MX4-TQ9H0', 'K7MX4-TQ9HI', 'x'.repeat(9999), 'Ä7MX4-TQ9HP']) assert.equal(cleanPassword(t), null, String(t));
});

test('Hauptgerät erstellt ein Passwort: auf einem anderen Gerät einmal gültig, danach verbraucht', async () => {
  const store = memStore(); const o = { secret: SECRET, store, next: APP };
  const chef = await geraet('admin', store);
  const r = await (await sende('passwort', chef, { name: 'Tablet' }, o)).json();
  assert.equal(r.ok, true);
  assert.equal(r.seite, `${ORIGIN}/freigabe`);
  assert.deepEqual([r.invite.role, r.invite.name, r.invite.once], ['device', 'Tablet', true]);
  assert.ok(Math.abs(r.invite.exp - Date.now() - 7 * 864e5) < 5000, '7 Tage');
  const roh = r.passwort.replace('-', '');
  for (const [k, v] of store.m) assert.ok(!`${k}${JSON.stringify(v)}`.toUpperCase().includes(roh), 'das Passwort steht nirgends im Speicher');
  // Vorschau und HEAD verbrauchen es nicht
  assert.equal((await handle(req(`/?freigabe=${r.passwort}`, { headers: { 'user-agent': 'WhatsApp/2.0' } }), o)).status, 404);
  const ein = await redeemAs(r.passwort.toLowerCase().replace('-', '%20'), { store });
  assert.equal(ein.status, 303);
  assert.equal(ein.headers.get('location'), '/');
  const tablet = cookieOf(ein);
  assert.equal((await handle(req('/', { cookie: tablet }), o)).status, 200);
  assert.deepEqual([(await werBin(tablet, o)).role, (await werBin(tablet, o)).name], ['device', 'Tablet']);
  const nochmal = await redeemAs(r.passwort, { store });
  assert.equal(nochmal.status, 403);
  assert.match(await nochmal.text(), /Passwort schon benutzt/);
  assert.equal(nochmal.headers.get('set-cookie'), null);
  // Das neue Gerät steht in der Liste und lässt sich sperren
  const { geraete } = await (await handle(req('/_zugang/geraete', { cookie: chef, nav: false }), o)).json();
  const eintrag = geraete.find((g) => g.name === 'Tablet');
  assert.equal((await sende('sperren', chef, { id: eintrag.id }, o)).status, 200);
  assert.equal((await handle(req('/', { cookie: tablet }), o)).status, 404);
  assert.equal((await redeemAs(r.passwort, { store, cookie: tablet })).status, 403, 'mit dem alten Passwort kommt es nicht zurück');
});

test('Passwort erstellen dürfen nur Hauptgeräte; Zuschauer bekommen keines', async () => {
  const store = memStore(); const o = { secret: SECRET, store, next: APP };
  const chef = await geraet('admin', store), normal = await geraet('device', store), gast = await geraet('watch', store);
  const vorher = store.m.size;
  assert.equal((await sende('passwort', normal, {}, o)).status, 403);
  assert.equal((await sende('passwort', gast, {}, o)).status, 403);
  assert.equal((await sende('passwort', null, {}, o)).status, 404);
  assert.equal((await sende('passwort', chef, { role: 'watch' }, o)).status, 400);
  const fremd = await handle(req('/_zugang/passwort', { cookie: chef, nav: false, method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://boese.example' }, body: '{}' }), o);
  assert.equal(fremd.status, 403);
  assert.equal(store.m.size, vorher, 'nichts angelegt');
  const zweiter = await (await sende('passwort', chef, { role: 'admin', name: 'iPhone' }, o)).json();
  const c = cookieOf(await redeemAs(zweiter.passwort, { store }));
  assert.equal((await werBin(c, o)).role, 'admin');
  assert.equal((await sende('passwort', c, { name: 'x' }, o)).status, 200, 'das neue Hauptgerät darf selbst freigeben');
  assert.equal((await sende('passwort', chef, { role: 'chef' }, o)).status, 200);
});

test('Falsches, abgelaufenes oder fremdes Passwort; Speicher gestört', async () => {
  const store = memStore(); const o = { secret: SECRET, store, next: APP }; const now = Date.now();
  const chef = await geraet('admin', store);
  const { passwort } = await (await sende('passwort', chef, {}, o)).json();
  const falsch = passwort.slice(0, -1) + (passwort.endsWith('A') ? 'B' : 'A');
  for (const t of [falsch, 'hallo', 'AAAAA-AAAAA', 'passwort/x']) {
    const r = await redeemAs(encodeURIComponent(t), { store });
    assert.equal(r.status, 403, t);
    const html = await r.text();
    assert.match(html, /Passwort stimmt nicht/); assert.match(html, /id="k"/, 'gleich noch einmal versuchen');
    assert.doesNotMatch(html, /DartKamm/); assert.equal(r.headers.get('set-cookie'), null);
    assert.equal(r.headers.get(GATE_HEADER), null);
  }
  const spaet = await redeemAs(passwort, { store, now: now + 8 * 864e5 });
  assert.match(await spaet.text(), /Passwort abgelaufen/);
  assert.equal((await handle(req(`/?freigabe=${passwort}`), { secret: 'ein-anderer-schluessel', store, next: APP })).status, 403, 'nach Schlüsselwechsel ungültig');
  assert.equal((await redeemAs(passwort, { store: null })).status, 503);
  assert.equal((await redeemAs(passwort, { store: { ...store, async get() { throw new Error('weg'); } } })).status, 503);
  assert.equal((await redeemAs(passwort, { store: { ...store, async setJSON() { throw new Error('weg'); } } })).status, 503);
  assert.equal((await redeemAs(passwort, { store })).status, 303, 'die Fehlversuche haben es nicht verbraucht');
  // Abgelaufene Passwörter werden beim nächsten Erstellen weggeräumt, gültige bleiben
  await sende('passwort', chef, {}, o);
  const spaeter = { ...o, now: now + 8 * 864e5 };
  await sende('passwort', chef, {}, spaeter);
  assert.equal([...store.m.keys()].filter((k) => k.startsWith('passwort/')).length, 1);
});

test('Seite /freigabe: fragt nach dem Passwort, nennt keinen Namen; freigegebene Geräte landen in der App', async () => {
  const store = memStore(); const o = { secret: SECRET, store, next: APP };
  for (const p of ['/freigabe', '/freigabe/']) {
    const r = await handle(req(p), o);
    assert.equal(r.status, 200);
    const html = await r.text();
    assert.match(html, /Freigabe-Passwort/); assert.doesNotMatch(html, /DartKamm|Dart/i);
    assert.equal(r.headers.get('x-robots-tag'), 'noindex'); assert.ok(r.headers.get('content-security-policy').includes("default-src 'none'"));
  }
  assert.equal((await handle(req('/freigabe', { nav: false }), o)).status, 404);
  assert.equal((await handle(req('/freigabex'), o)).status, 404);
  const cookie = await geraet('device', store);
  const da = await handle(req('/freigabe', { cookie }), o);
  assert.deepEqual([da.status, da.headers.get('location')], [303, '/']);
  const gast = await geraet('watch', store);
  assert.equal((await handle(req('/freigabe', { cookie: gast }), o)).status, 200, 'ein Zuschauer darf ein Passwort eingeben');
});

test('Hauptgerät bleibt Hauptgerät: Geräte- und Zuschauer-Links stufen nicht herab und werden nicht verbraucht', async () => {
  const store = memStore(); const o = { secret: SECRET, store, next: APP };
  const chef = await geraet('admin', store), normal = await geraet('device', store);
  const { token: einmal } = await makeInvite({ role: 'device', name: 'Oma', next: '/?join=ABC#camera' }, SECRET);
  const { token: gast } = await makeInvite({ role: 'watch', next: '/?watch=RAUM#watch' }, SECRET);
  for (const c of [chef, normal]) {
    const a = await redeemAs(einmal, { store, cookie: c });
    assert.deepEqual([a.status, a.headers.get('location'), a.headers.get('set-cookie')], [303, '/?join=ABC#camera', null]);
    const b = await redeemAs(gast, { store, cookie: c });
    assert.deepEqual([b.status, b.headers.get('location'), b.headers.get('set-cookie')], [303, '/?watch=RAUM#watch', null]);
  }
  assert.equal((await werBin(chef, o)).role, 'admin');
  assert.ok(cookieOf(await redeemAs(einmal, { store })), 'der Einmal-Link ist noch frei für Oma');
});

test('Freigegebenes Gerät wird mit einem Hauptlink aufgestuft – ein Eintrag, kein zweiter', async () => {
  const store = memStore(); const o = { secret: SECRET, store, next: APP };
  const alt = await geraet('device', store);
  const id = (await werBin(alt, o)).id;
  const { token } = await makeInvite({ role: 'admin', name: 'iPad' }, SECRET);
  const neu = cookieOf(await redeemAs(token, { store, cookie: alt }));
  const me = await werBin(neu, o);
  assert.deepEqual([me.id, me.role, me.name], [id, 'admin', 'iPad']);
  assert.equal([...store.m.keys()].filter((k) => k.startsWith('geraet/')).length, 1);
  // gesperrtes Gerät: wird nicht mit seiner alten Kennung wieder freigeschaltet, sondern neu eingetragen
  const chef = await geraet('admin', store);
  await sende('sperren', chef, { id }, o);
  const { token: t2 } = await makeInvite({ role: 'device', name: 'iPad neu' }, SECRET);
  const wieder = cookieOf(await redeemAs(t2, { store, cookie: neu }));
  assert.notEqual((await werBin(wieder, o)).id, id);
  assert.ok(store.m.get(`geraet/${id}`).revoked, 'der gesperrte Eintrag bleibt gesperrt');
  // Zuschauer wird zum Gerät
  const gast = await geraet('watch', store);
  const { token: t3 } = await makeInvite({ role: 'device' }, SECRET);
  assert.equal((await werBin(cookieOf(await redeemAs(t3, { store, cookie: gast })), o)).role, 'device');
});

test('Link mit begrenzter Zahl von Geräten (max)', async () => {
  const store = memStore();
  const { token, invite } = await makeInvite({ role: 'admin', name: 'iPad', max: 3 }, SECRET);
  assert.deepEqual([invite.once, invite.max], [true, 3]);
  const st = []; for (let i = 0; i < 5; i++) st.push((await redeemAs(token, { store })).status);
  assert.deepEqual(st, [303, 303, 303, 403, 403]);
  const gleichzeitig = memStore(); // gleichzeitig: trotzdem nie mehr als drei
  const alle = await Promise.all(Array.from({ length: 8 }, () => redeemAs(token, { store: gleichzeitig })));
  assert.equal(alle.filter((r) => r.status === 303).length, 3);
  const max = async (m) => (await makeInvite({ max: m }, SECRET)).invite.max;
  assert.deepEqual([await max(0), await max(1), await max(2.9), await max(99), await max('x')], [undefined, undefined, 2, 5, undefined]);
  assert.equal((await makeInvite({ role: 'watch', max: 3 }, SECRET)).invite.max, undefined);
});
