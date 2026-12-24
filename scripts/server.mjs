// Kleiner Webserver für die eigene App auf diesem Rechner (npm start) und für die Tests.
// Schickt dieselben Kopfzeilen wie Netlify (aus netlify.toml) – sonst fiele z. B. eine zu strenge Sicherheitsregel erst
// nach dem Veröffentlichen auf. Den Zugangsschutz gibt es hier nicht.
//
//   npm start            http://localhost:8080
//   npm start -- 8090    anderer Port
import { createServer } from 'node:http';
import { readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8' };

/** Die [[headers]]-Blöcke aus netlify.toml: [{ für, werte }] */
export function netlifyHeaders(toml) {
  const out = [];
  for (const block of toml.split(/^\[\[headers\]\]\s*$/m).slice(1)) {
    const für = /^\s*for\s*=\s*"([^"]+)"/m.exec(block)?.[1];
    const werte = {};
    const teil = block.split(/^\s*\[headers\.values\]\s*$/m)[1]?.split(/^\s*\[/m)[0] || '';
    for (const m of teil.matchAll(/^\s*([A-Za-z-]+)\s*=\s*"([^"]*)"\s*$/gm)) werte[m[1].toLowerCase()] = m[2];
    if (für) out.push({ für, werte });
  }
  return out;
}

const passt = (für, pfad) => (für.endsWith('*') ? pfad.startsWith(für.slice(0, -1)) : für === pfad);

export function appServer(root = ROOT) {
  const regeln = netlifyHeaders(readFileSync(join(ROOT, 'netlify.toml'), 'utf8'));
  return createServer((rq, rs) => {
    let pfad;
    try { pfad = decodeURIComponent(new URL(rq.url, 'http://x').pathname); } catch { rs.writeHead(400); rs.end(); return; }
    const datei = normalize(join(root, pfad.endsWith('/') ? `${pfad}index.html` : pfad));
    try {
      if (!datei.startsWith(root + sep) || !statSync(datei).isFile()) throw new Error('fehlt');
      const inhalt = readFileSync(datei);
      const kopf = { 'content-type': TYPES[extname(datei)] || 'application/octet-stream', 'cache-control': 'no-store' };
      for (const r of regeln) if (passt(r.für, pfad)) Object.assign(kopf, r.werte);
      rs.writeHead(200, kopf); rs.end(rq.method === 'HEAD' ? undefined : inhalt);
    } catch { rs.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); rs.end('Nicht gefunden'); }
  });
}

if (import.meta.main ?? process.argv[1] === import.meta.filename) {
  const port = Number(process.argv[2]) || 8080;
  appServer().on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `Port ${port} ist schon belegt.` : e.message); process.exit(1); })
    .listen(port, () => console.log(`DartKamm läuft auf http://localhost:${port}  (beenden mit Strg+C)`));
}
