// Stimmen die Anleitungen noch? Jeder Verweis, jeder genannte Dateiname und jeder npm-Befehl in den .md-Dateien muss existieren.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';

const root = join(import.meta.dirname, '..');
const lies = (f) => readFileSync(join(root, f), 'utf8');
const ordner = ['.', 'docs', 'qa', 'test/e2e'];
const dateien = ordner.flatMap((o) => readdirSync(join(root, o)).filter((f) => f.endsWith('.md')).map((f) => join(o, f)));
const befehle = JSON.parse(lies('package.json')).scripts;
/** Überschrift → Sprungmarke wie auf GitHub */
const marke = (t) => t.trim().toLowerCase().replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-');

test('Anleitungen: Verweise, Dateinamen und Befehle stimmen', () => {
  assert.ok(dateien.length > 15, `nur ${dateien.length} Dateien gefunden`);
  const falsch = [];
  for (const f of dateien) {
    const text = lies(f).replace(/```[\s\S]*?```/g, '');
    for (const [, ziel] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^(https?|mailto):/.test(ziel)) continue;
      const [pfad, anker] = decodeURI(ziel).split('#'); const voll = pfad ? join(dirname(f), pfad) : f;
      if (!existsSync(join(root, voll))) falsch.push(`${f}: ${ziel} fehlt`);
      else if (anker && voll.endsWith('.md') && !lies(voll).split('\n').some((z) => /^#+ /.test(z) && marke(z.replace(/^#+ /, '')) === anker)) falsch.push(`${f}: Abschnitt ${ziel} fehlt`);
    }
    for (const [, datei] of text.matchAll(/`((?:js|scripts|test|netlify|docs|qa|bridge|vendor)\/[\w./-]+\.\w+)`/g)) if (!existsSync(join(root, datei))) falsch.push(`${f}: Datei ${datei} gibt es nicht`);
    for (const [, b] of lies(f).matchAll(/npm run ([\w:-]+)/g)) if (!befehle[b]) falsch.push(`${f}: Befehl „npm run ${b}“ gibt es nicht`);
  }
  assert.deepEqual(falsch, []);
});
