// Stellt die Web-App für das Hosting zusammen (Ordner dist/). Kein Build-Schritt nötig –
// es werden nur die Dateien kopiert, die der Browser braucht.
import { cpSync, rmSync, mkdirSync } from 'node:fs';

const OUT = 'dist';
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT);
for (const f of ['index.html', 'styles.css', 'manifest.webmanifest', 'sw.js', 'robots.txt']) cpSync(f, `${OUT}/${f}`);
for (const d of ['js', 'vendor', 'icons', 'docs']) cpSync(d, `${OUT}/${d}`, { recursive: true });
mkdirSync(`${OUT}/bridge`);
cpSync('bridge/userscript.user.js', `${OUT}/bridge/userscript.user.js`);
console.log('Web-App in dist/ zusammengestellt');
