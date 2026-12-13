// NUR FÜR TESTS: lokaler Nachbau des Netlify-Rands – dieselbe Zugangslogik (netlify/zugang/core.js) vor den statischen Dateien,
// Speicher im Arbeitsspeicher statt Netlify Blobs, fester Testschlüssel. Aufruf: node test/e2e/zugang-server.mjs (Port 8090)
// /__test/admin liefert einen Hauptschlüssel-Link, /__test/reset leert den Speicher (beides nur hier, nicht auf Netlify).
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { handle, makeInvite } from "../../netlify/zugang/core.js";
const ROOT = new URL("../..", import.meta.url).pathname.replace(/\/$/, "");
const SECRET = 'lokaler-test-schluessel-1234567890';
const PORT = Number(process.env.PORT || 8090);
const m = new Map();
const store = {
  async get(k) { return m.has(k) ? structuredClone(m.get(k)) : null; },
  async setJSON(k, v, o = {}) { if (o.onlyIfNew && m.has(k)) return { modified: false }; m.set(k, structuredClone(v)); return { modified: true }; },
  async list({ prefix = '' } = {}) { return { blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }; },
  async delete(k) { m.delete(k); },
};
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.md': 'text/markdown' };
async function serveStatic(pathname) {
  let p = decodeURIComponent(pathname);
  if (p.endsWith('/')) p += 'index.html';
  const f = join(ROOT, p);
  if (!f.startsWith(ROOT)) return new Response('nein', { status: 400 });
  try { await stat(f); return new Response(await readFile(f), { headers: { 'content-type': TYPES[extname(f)] || 'application/octet-stream' } }); }
  catch { return new Response('Nicht gefunden', { status: 404 }); }
}
const EXCL = [/^\/bridge\//, /^\/favicon\.ico$/, /^\/robots\.txt$/, /^\/manifest\.webmanifest$/, /^\/icons\//];
http.createServer(async (req, res) => {
  const url = `http://localhost:${PORT}${req.url}`;
  const chunks = []; for await (const c of req) chunks.push(c);
  const request = new Request(url, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks) });
  const u = new URL(url);
  if (u.pathname === '/__test/reset') { m.clear(); res.end('ok'); return; }
  if (u.pathname === '/__test/admin') {
    const { token } = await makeInvite({ role: 'admin', name: 'Verwalter (Hauptschlüssel)', multi: true }, SECRET);
    res.end(`/?freigabe=${token}`); return;
  }
  const out = EXCL.some((r) => r.test(u.pathname)) ? await serveStatic(u.pathname) : await handle(request, { secret: SECRET, store, next: () => serveStatic(u.pathname) });
  const headers = {};
  out.headers.forEach((v, k) => { if (k !== 'set-cookie') headers[k] = v; });
  const sc = out.headers.getSetCookie?.() || [];
  if (sc.length) headers['set-cookie'] = sc;
  res.writeHead(out.status, headers);
  res.end(Buffer.from(await out.arrayBuffer()));
}).listen(PORT, () => console.log('Gate-Server auf', PORT));
