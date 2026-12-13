/* global Netlify */
// Netlify Edge Function: Türsteher vor der ganzen App (Seiten UND Dateien).
// Logik in ../zugang/core.js (getestet in test/zugang.test.js). Schlüssel: Umgebungsvariable DARTKAMM_ZUGANG_SECRET.
import { getStore } from '@netlify/blobs';
import { handle } from '../zugang/core.js';

export default async (request, context) => {
  let store = null;
  try { store = getStore({ name: 'dartkamm-zugang', consistency: 'strong' }); } catch (e) { console.log('Blobs nicht verfügbar', e?.message); }
  return handle(request, {
    secret: Netlify.env.get('DARTKAMM_ZUGANG_SECRET'),
    store,
    next: () => context.next(),
    log: (...a) => console.log(...a.map((x) => x?.message || x)),
  });
};

// Alles schützen – außer dem Verbindungs-Skript für fremde Zähler-Seiten (enthält nichts Privates,
// wird von dort aus geladen und aktualisiert) und den Seiten-Symbolen.
export const config = {
  path: '/*',
  excludedPath: ['/bridge/*', '/favicon.ico', '/robots.txt', '/manifest.webmanifest', '/icons/*'],
};
