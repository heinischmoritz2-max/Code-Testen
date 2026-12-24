// Passen die Dateilisten der App zum wirklichen Code? Eine vergessene Datei fiele sonst erst ohne Internet auf.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname, normalize } from 'node:path';

const root = join(import.meta.dirname, '..');
const lies = (f) => readFileSync(join(root, f), 'utf8');
const html = lies('index.html');

/** Alle Programmdateien, die app.js direkt oder über andere lädt. */
function programmdateien({ spaeter = false } = {}) {
  const alle = ['js/app.js'];
  for (const f of alle) {
    const code = lies(f).replace(/\/\*[^]*?\*\//g, ''); // import('…') in Typ-Kommentaren zählt nicht
    const muster = [/^\s*(?:import|export)\b[^'";]*?\bfrom\s*'(\.[^']+)'/gm, /^import\s*'(\.[^']+)'/gm, ...(spaeter ? [/\bimport\('(\.[^']+)'\)/g] : [])];
    for (const m of muster) for (const [, ziel] of code.matchAll(m)) { const p = normalize(join(dirname(f), ziel)); if (!alle.includes(p)) alle.push(p); }
  }
  return alle;
}

test('Vorab-Liste in index.html: genau die Programmdateien, die beim Start gebraucht werden', () => {
  const liste = [...html.matchAll(/<link rel="modulepreload" href="([^"]+)">/g)].map((m) => m[1]);
  assert.ok(liste.length > 30);
  assert.equal(new Set(liste).size, liste.length, 'doppelte Einträge');
  assert.deepEqual([...liste].sort(), programmdateien().sort());
});

test('Offline-Liste in sw.js: jede Datei vorhanden, keine Programmdatei vergessen', () => {
  const liste = lies('sw.js').match(/const ASSETS = \[([^]*?)\];/)[1].match(/'([^']+)'/g).map((x) => x.slice(1, -1));
  assert.deepEqual(liste.filter((f) => f !== './' && !existsSync(join(root, f))), []);
  const aus = [...html.matchAll(/<(?:script|link)[^>]+(?:src|href)="([^"]+)"/g)].map((m) => m[1]).filter((f) => !/^https?:|\.png$/.test(f));
  assert.deepEqual([...new Set([...programmdateien({ spaeter: true }), ...aus])].filter((f) => !liste.includes(f)), []);
});

test('Veröffentlichung: alles, was index.html, sw.js und das Manifest nennen, wird mitkopiert', () => {
  const bau = lies('scripts/build-web.mjs');
  const einzeln = bau.match(/for \(const f of \[([^\]]+)\]/)[1].match(/'([^']+)'/g).map((x) => x.slice(1, -1));
  const ordner = bau.match(/for \(const d of \[([^\]]+)\]/)[1].match(/'([^']+)'/g).map((x) => x.slice(1, -1));
  const noetig = [...lies('sw.js').match(/const ASSETS = \[([^]*?)\];/)[1].matchAll(/'([^']+)'/g), ...html.matchAll(/<(?:script|link)[^>]+(?:src|href)="([^"]+)"/g)].map((m) => m[1]).filter((f) => f !== './');
  for (const i of JSON.parse(lies('manifest.webmanifest')).icons) noetig.push(i.src);
  for (const f of new Set(noetig)) assert.ok(existsSync(join(root, f)) && (einzeln.includes(f) || ordner.includes(f.split('/')[0])), f);
});

test('Offline: jede Version nimmt nur ihre eigene Kopie, auch wenn die alte noch daneben liegt', async () => {
  const code = lies('sw.js'); const name = code.match(/const CACHE = '([^']+)'/)[1];
  const kopien = new Map([['dartcam-v1', 'ALT'], [name, 'NEU']]); const horcher = {};
  const caches = { open: async (n) => ({ match: async () => kopien.get(n), put: async () => {} }), match: async () => [...kopien.values()][0], keys: async () => [...kopien.keys()], delete: async (n) => kopien.delete(n) };
  const self = { addEventListener: (t, f) => { horcher[t] = f; }, registration: {}, clients: {} };
  new Function('self', 'caches', 'fetch', 'location', code)(self, caches, async () => { throw new Error('offline'); }, new URL('https://x.test/'));
  let antwort; horcher.fetch({ request: { method: 'GET', url: 'https://x.test/js/app.js' }, respondWith: (p) => { antwort = p; }, waitUntil: () => {} });
  assert.equal(await antwort, 'NEU');
});
