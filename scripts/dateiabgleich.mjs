// Schreibt die Dateiliste mit SHA-256 (qa/DATEILISTE.sha256) und den Abgleich „Projekt ↔ veröffentlichte Seite“ (qa/DATEIABGLEICH.md).
//
//   node scripts/pruefe-live.mjs --schluessel-datei <pfad> --bericht live.json     zuerst: jede Datei von der Seite holen
//   node scripts/dateiabgleich.mjs live.json [--seit <commit>]                      dann: Bericht schreiben
//
// Nachprüfen ohne dieses Skript:  sha256sum -c qa/DATEILISTE.sha256
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const live = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const seit = process.argv.includes('--seit') ? process.argv[process.argv.indexOf('--seit') + 1] : null;
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 1e8 });
const EIGENE = new Set(['qa/DATEILISTE.sha256', 'qa/DATEIABGLEICH.md', 'qa/ABNAHME.md', 'qa/LEISTUNG.md']); // entstehen erst beim Bericht selbst
const dateien = git('ls-files', '-z', '-co', '--exclude-standard').split('\0').filter((f) => f && !EIGENE.has(f)).sort();
const geändert = new Set(seit ? git('-c', 'core.quotepath=off', 'diff', '--name-only', seit).split('\n').filter(Boolean) : []);
const neu = new Set(seit ? git('-c', 'core.quotepath=off', 'diff', '--name-only', '--diff-filter=A', seit).split('\n').filter(Boolean) : []);
const online = new Map(live.dateien.map((d) => [d.datei.replace(/^\//, '') || 'index.html', d]));

const GRUND = [
  [/^(netlify\.toml|netlify\/)/, 'fern', 'Einstellungen und Zugangsschutz: Netlify verarbeitet sie, liefert sie aber nicht aus. Ihre Wirkung ist geprüft, nicht die Datei selbst.'],
  [/^(test|sim|qa)\//, 'nein', 'Tests, Simulation, Prüfberichte'],
  [/^bridge\//, 'nein', 'Bridge: läuft auf dem eigenen Computer'],
  [/^(scripts\/|\.github\/|package(-lock)?\.json|\.gitignore|README\.md|LICENSE)/, 'nein', 'Werkzeuge und Projektbeschreibung'],
];
const zeilen = []; const zahl = {};
for (const f of dateien) {
  const b = readFileSync(join(root, f)); const sha = createHash('sha256').update(b).digest('hex'); const o = online.get(f); let art, info = '';
  if (o) { online.delete(f); art = o.live !== sha || !o.gleich ? 'Abweichend' : geändert.has(f) || neu.has(f) ? 'Geändert, übertragen und geprüft' : 'Unverändert, übertragen und geprüft'; if (o.netlifyZusatz) info = 'Netlify fügt Kommentar und Abzeichen ein'; } else {
    const g = GRUND.find(([m]) => m.test(f)); art = !g ? 'Fehlt auf der Seite' : g[1] === 'fern' ? 'Übertragen, nicht einzeln vergleichbar' : 'Bewusst nicht veröffentlicht'; info = g?.[2] || '';
  }
  zahl[art] = (zahl[art] || 0) + 1; zeilen.push({ f, b: b.length, sha, art, info });
}
const übrig = [...online.keys()];
writeFileSync(join(root, 'qa/DATEILISTE.sha256'), zeilen.map((z) => `${z.sha}  ${z.f}\n`).join(''));
const ARTEN = ['Unverändert, übertragen und geprüft', 'Geändert, übertragen und geprüft', 'Übertragen, nicht einzeln vergleichbar', 'Bewusst nicht veröffentlicht', 'Fehlt auf der Seite', 'Abweichend'];
const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
const out = ['# Dateiabgleich', '', `Seite: ${live.seite} · geprüft ${live.geprueft} · erzeugt mit \`scripts/dateiabgleich.mjs\`${seit ? ` · „geändert“ meint: seit Stand ${seit}` : ''}`, '',
  '| Klasse | Dateien |', '|---|---|', ...ARTEN.map((a) => `| ${a} | ${zahl[a] || 0} |`), `| Auf der Seite, aber nicht im Projekt | ${übrig.length} |`, `| **Zusammen im Projekt** | **${zeilen.length}** |`, '',
  `Alle Prüfsummen (SHA-256): [DATEILISTE.sha256](DATEILISTE.sha256), nachprüfbar mit \`sha256sum -c qa/DATEILISTE.sha256\`. Nicht in der Liste sind nur die Berichte, die erst danach entstehen (${[...EIGENE].map((x) => x.replace('qa/', '')).join(', ')}).`, '',
  '**Was „geprüft“ heißt:** Jede Datei wurde von der veröffentlichten Seite heruntergeladen und ihre Prüfsumme mit der Datei im Projekt verglichen.', ''];
for (const a of ARTEN) {
  const z = zeilen.filter((x) => x.art === a); if (!z.length) continue;
  out.push(`## ${a} (${z.length})`, '');
  if (a === 'Bewusst nicht veröffentlicht') { for (const g of new Set(z.map((x) => x.info))) { const t = z.filter((x) => x.info === g); out.push(`- **${g}** (${t.length}): ${[...new Set(t.map((x) => (x.f.includes('/') ? `\`${x.f.split('/').slice(0, -1).join('/')}/\`` : `\`${x.f}\``)))].join(', ')}`); } out.push(''); continue; }
  out.push('| Datei | Größe | SHA-256 (Anfang) | Hinweis |', '|---|---|---|---|', ...z.map((x) => `| \`${x.f}\` | ${kb(x.b)} | \`${x.sha.slice(0, 16)}\` | ${x.info} |`), '');
}
if (übrig.length) out.push('## Auf der Seite, aber nicht im Projekt', '', ...übrig.map((f) => `- \`${f}\``), '');
writeFileSync(join(root, 'qa/DATEIABGLEICH.md'), out.join('\n'));
console.log(zahl, übrig.length ? `übrig: ${übrig}` : '');
if (zahl.Abweichend || zahl['Fehlt auf der Seite'] || übrig.length || live.fehler) process.exitCode = 1;
