// Prüft die veröffentlichte Seite: Ist alles gesperrt, und ist jede Datei genau die aus diesem Projekt?
//
//   node scripts/pruefe-live.mjs                                      nur von außen: Ist wirklich alles zu?
//   node scripts/pruefe-live.mjs --schluessel-datei <pfad>            dazu jede Datei per SHA-256 mit dist/ vergleichen
//   … --seite https://andere-adresse   --bericht bericht.json
//
// Schlüssel: DARTKAMM_ZUGANG_SECRET oder --schluessel-datei (wird nie ausgegeben). Es wird kein Gerät angelegt:
// Das Skript unterschreibt sich selbst einen Geräte-Zugang, der nach 10 Minuten endet, und liest nur.
// Hinter einem Proxy mit NODE_USE_ENV_PROXY=1 starten. Endet mit 1, wenn etwas nicht stimmt.
import { readFileSync, readdirSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative, sep } from 'node:path';
import { execFileSync } from 'node:child_process';
import { sign, randomId, COOKIE, GATE_HEADER } from '../netlify/zugang/core.js';
import { netlifyHeaders } from './server.mjs';

const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback; };
const SITE = opt('seite', 'https://dartkamm-app.netlify.app').replace(/\/+$/, '');
const ROOT = join(import.meta.dirname, '..');
const DIST = join(ROOT, 'dist');
const sha = (buf) => createHash('sha256').update(buf).digest('hex');
const TYPES = { js: /javascript/, css: /text\/css/, html: /text\/html/, svg: /image\/svg/, png: /image\/png/, webmanifest: /application\/manifest\+json/, txt: /text\/plain/, md: /text\/markdown|text\/plain|octet-stream/ };

// Im kostenlosen Tarif fügt Netlify beim Ausliefern jeder HTML-Seite zwei Dinge hinzu: einen Kommentar im Kopf und sein
// Abzeichen-Skript am Ende. Genau diese beiden Stücke werden vor dem Vergleich entfernt – alles andere muss stimmen.
const NETLIFY_ZUSATZ = [
  /<!-- This site is hosted on Netlify\.[^]*?-->\n?/,
  /<script async src="\/\.netlify\/scripts\/hud\?[^"<>]*"(?: data-[a-z-]+="[^"<>]*")*><\/script>\n?/,
];
function ohneZusatz(buf) {
  let t = buf.toString('utf8'), n = 0;
  for (const re of NETLIFY_ZUSATZ) t = t.replace(re, () => { n++; return ''; });
  return { buf: n ? Buffer.from(t) : buf, n };
}

let bad = 0;
const say = (ok, text) => { if (!ok) bad++; console.log(`${ok ? 'ok    ' : 'FEHLER'} ${text}`); };

/** Mehrere Anfragen gleichzeitig, aber höchstens n auf einmal. */
async function pool(list, n, fn) {
  const out = new Array(list.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) { const k = i++; out[k] = await fn(list[k]); } }));
  return out;
}
async function get(path, headers = {}) {
  for (let versuch = 1; ; versuch++) {
    try {
      const res = await fetch(SITE + path, { headers, redirect: 'manual', signal: AbortSignal.timeout(20000) });
      return { status: res.status, headers: res.headers, body: Buffer.from(await res.arrayBuffer()) };
    } catch (e) { if (versuch >= 3) throw new Error(`${path}: ${e.cause?.message || e.message}`); }
  }
}
const files = (dir) => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? files(p) : [p]; });

execFileSync(process.execPath, ['scripts/build-web.mjs'], { cwd: ROOT, stdio: 'ignore' });
const list = files(DIST).map((p) => ({ path: '/' + relative(DIST, p).split(sep).join('/'), buf: readFileSync(p) }));
console.log(`${SITE} · ${list.length} Dateien im Projekt (dist/)\n`);

// 1. Von außen: nichts darf zu sehen sein
const zu = ['/', '/?watch=TEST', '/_zugang/ich', '/_zugang/geraete', '/gibt-es-nicht', ...list.map((f) => f.path).filter((p) => p !== '/robots.txt')];
const ohne = await pool(zu, 8, async (p) => ({ p, r: await get(p, { accept: 'text/html' }) }));
const offen = ohne.filter(({ r }) => r.status !== 404 || /dart/i.test(r.body.toString('utf8')));
say(!offen.length, `Ohne Freigabe: ${zu.length - offen.length} von ${zu.length} Adressen antworten mit 404 und verraten nichts${offen.length ? ` – offen: ${offen.map((o) => `${o.p} (${o.r.status})`).join(', ')}` : ''}`);
const start = ohne[0].r;
say(start.headers.get(GATE_HEADER) === 'gesperrt', 'Der Zugangsschutz der App antwortet (nicht nur eine leere Seite)');
say(/noindex/.test(start.headers.get('x-robots-tag') || ''), 'Suchmaschinen ausgesperrt (x-robots-tag)');
say(/max-age=\d{7,}/.test(start.headers.get('strict-transport-security') || ''), 'Nur verschlüsselt erreichbar (HSTS)');
// wie ein Browser, der die Seite öffnet (fetch allein gilt als Datei-Abruf und bekommt nur „Not Found“)
const alsBrowser = { accept: 'text/html', 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' };
const haupt = await get('/', alsBrowser);
say(haupt.status === 404 && /Seite nicht gefunden/.test(haupt.body.toString()) && !/dart/i.test(haupt.body.toString()), 'Hauptadresse im Browser: nur „Seite nicht gefunden“, kein Name');
const eingabe = await get('/freigabe', alsBrowser);
say(eingabe.status === 200 && /id="k"/.test(eingabe.body.toString()) && !/dart/i.test(eingabe.body.toString()), 'Eingabeseite /freigabe fragt nach dem Passwort und nennt keinen Namen');
const geraten = await get('/?freigabe=AAAAA-BBBBB', alsBrowser);
say(geraten.status === 403 && !geraten.headers.get('set-cookie') && !/dart/i.test(geraten.body.toString()), `Geratenes Passwort wird abgelehnt (${geraten.status})`);
const robots = await get('/robots.txt');
say(robots.status === 200 && /Disallow: \//.test(robots.body.toString()), 'robots.txt verbietet Suchmaschinen alles');
const falsch = await get('/', { cookie: `${COOKIE}=${await sign({ t: 'acc', id: randomId(), role: 'device', name: 'x', iat: Date.now(), exp: Date.now() + 6e5 }, 'falscher-schluessel-falscher-schluessel')}`, accept: 'text/html' });
say(falsch.status === 404, 'Gefälschter Zugang wird abgelehnt');
if (SITE.startsWith('https:') && !/localhost|127\.0\.0\.1/.test(SITE)) {
  const http = await fetch(SITE.replace('https:', 'http:') + '/', { redirect: 'manual', signal: AbortSignal.timeout(20000) }).catch((e) => ({ status: e.cause?.code || 'nicht erreichbar', headers: new Headers() }));
  say(/^30[1278]$/.test(String(http.status)) && (http.headers.get('location') || '').startsWith('https://'), `http:// leitet auf https:// um (${http.status})`);
}

// 2. Mit Zugang: jede Datei vergleichen
const file = opt('schluessel-datei');
const secret = (file ? (existsSync(file) ? readFileSync(file, 'utf8') : '') : process.env.DARTKAMM_ZUGANG_SECRET || '').trim();
let vergleich = null;
if (secret.length < 32) console.log('\n(ohne Schlüssel: Dateivergleich übersprungen)');
else {
  const now = Date.now();
  const cookie = `${COOKIE}=${await sign({ t: 'acc', id: `pruefung-${randomId(6)}`, inv: 'skript', role: 'device', name: 'Prüfung (Skript)', iat: now, exp: now + 10 * 60e3 }, secret)}`;
  vergleich = await pool(list, 8, async (f) => {
    const r = await get(f.path, { cookie });
    const ext = f.path.split('.').pop();
    const { buf: live, n: zusatz } = ext === 'html' ? ohneZusatz(r.body) : { buf: r.body, n: 0 };
    return { datei: f.path, groesse: f.buf.length, sha256: sha(f.buf), live: sha(live), ...(zusatz ? { netlifyZusatz: zusatz } : {}), status: r.status, gleich: r.status === 200 && sha(live) === sha(f.buf), typ: r.headers.get('content-type') || '', typOk: !TYPES[ext] || TYPES[ext].test(r.headers.get('content-type') || ''), cache: r.headers.get('cache-control') || '' };
  });
  const ungleich = vergleich.filter((v) => !v.gleich);
  console.log('');
  say(!ungleich.length, `Dateivergleich (SHA-256): ${vergleich.length - ungleich.length} von ${vergleich.length} gleich, ${vergleich.reduce((s, v) => s + v.groesse, 0)} Bytes`);
  for (const u of ungleich) console.log(`       ${u.datei}: Status ${u.status}, ${u.gleich ? '' : 'Inhalt anders'}`);
  for (const v of vergleich.filter((x) => x.netlifyZusatz)) console.log(`       ${v.datei}: gleich bis auf ${v.netlifyZusatz} Zusätze von Netlify (Kommentar, Abzeichen des kostenlosen Tarifs)`);
  const typ = vergleich.filter((v) => !v.typOk);
  say(!typ.length, `Dateiarten richtig ausgeliefert${typ.length ? `: ${typ.map((t) => `${t.datei} (${t.typ})`).join(', ')}` : ''}`);
  const s = await get('/', { cookie, accept: 'text/html' });
  say(s.status === 200 && sha(ohneZusatz(s.body).buf) === sha(list.find((f) => f.path === '/index.html').buf), 'Startadresse „/“ liefert index.html');
  // Kopfzeilen müssen genau die aus netlify.toml sein (dieselben, mit denen auch lokal getestet wird)
  for (const [h, soll] of Object.entries(netlifyHeaders(readFileSync(join(ROOT, 'netlify.toml'), 'utf8')).find((r) => r.für === '/*').werte)) { const ist = s.headers.get(h); say(ist === soll, `Kopfzeile ${h} wie in netlify.toml${ist === soll ? '' : `: ${ist || 'fehlt'}`}`); }
  const sw = await get('/sw.js', { cookie });
  say(/no-cache|max-age=0/.test(sw.headers.get('cache-control') || ''), `Service Worker wird immer frisch geladen (${sw.headers.get('cache-control')})`);
  const weg = await get('/gibt-es-nicht.js', { cookie });
  say(weg.status === 404, `Unbekannte Datei: ${weg.status}`);
}
if (opt('bericht')) writeFileSync(opt('bericht'), JSON.stringify({ seite: SITE, geprueft: new Date().toISOString(), fehler: bad, dateien: vergleich }, null, 1));
console.log(`\n${bad ? `${bad} FEHLER` : 'Alles in Ordnung'}`);
process.exit(bad ? 1 : 0);
