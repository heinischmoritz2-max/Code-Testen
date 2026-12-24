// Alle Tests mit einem Befehl. Startet die nötigen Server selbst, erzeugt die Testvideos und räumt danach auf.
//
//   npm run test:alles                    alles (etwa 6 Minuten auf 4 Kernen, beim ersten Mal kommen die Testvideos dazu)
//   npm run test:alles -- schnell         nur Rechen-Tests und die wichtigsten Abläufe (etwa 1 Minute)
//   npm run test:alles -- normal cricket  nur Tests, deren Name so beginnt
//   npm run test:alles -- liste           zeigt alle Tests mit Beschreibung
//
// Ergebnis: Übersicht am Bildschirm, Bericht und einzelne Protokolle in test-ergebnisse/. Ende mit 1, wenn etwas fehlschlägt.
// Einmalig vorher: npm install · npm install --prefix bridge · npm run test:einrichten   (Anleitung: qa/TESTANLEITUNG.md)
//
// Die Tests berühren keine echten Daten: jeder Browser startet mit leerem Profil, die Server laufen nur auf diesem Rechner,
// und Verbindungen ins Internet sind für die Testbrowser gesperrt (tote Proxy-Adresse).
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { join } from 'node:path';
import { appServer } from '../scripts/server.mjs';

const ROOT = join(import.meta.dirname, '..');
const E2E = join(import.meta.dirname, 'e2e');
const VIDEOS = process.env.DARTKAMM_TESTVIDEOS || join(tmpdir(), 'dartkamm-e2e');
const OUT = join(ROOT, 'test-ergebnisse');
const LOGS = join(OUT, 'protokolle');

// Testvideos: Name → Erzeuger und Angaben (siehe test/e2e/README.md)
const VIDEO = {
  'board.y4m': ['gen-video-normal.cjs'],
  'board-einzeln.y4m': ['gen-video-normal.cjs', 'einzeln'],
  'board-fisch.y4m': ['gen-video-normal.cjs', 'fisch'],
  'board2.y4m': ['gen-video-schwierig.cjs'],
  'board3.y4m': ['gen-video-bulloff.cjs'],
  'boardB.y4m': ['gen-video-ansicht.cjs', '[1.05,0.28,0.12,0.82]', '[[-60,-55],[55,-65],[-60,-45]]'],
  'boardC.y4m': ['gen-video-ansicht.cjs', '[0.95,-0.25,-0.15,0.85]', '[[55,-60],[-50,-70],[60,-40]]'],
  'boardD.y4m': ['gen-video-ansicht.cjs', '[0.85,0,0,1.05]', '[[12,-70],[18,-68],[-14,-66]]'],
};
const ALLE = ['board.y4m', 'boardB.y4m', 'boardC.y4m', 'boardD.y4m'];

// gruppe: Tests einer Gruppe laufen nacheinander, Gruppen gleichzeitig. Wer die Bridge benutzt, steht in „ablauf“ –
// sonst hören die Tests die Ereignisse des anderen mit. „allein“ läuft zum Schluss ohne Nachbarn (misst Zeiten bzw. Lagen).
const T = (name, was, { datei = name, ...o } = {}) => ({ name, was, datei: `${datei}.cjs`, args: [], videos: [], gruppe: 'ablauf', ...o });
const altDa = spawnSync('git', ['cat-file', '-e', '2c3f27a^{commit}'], { cwd: ROOT, stdio: 'ignore' }).status === 0; // ohne Git-Geschichte (ZIP) entfällt der Update-Test
const TESTS = [
  { name: 'unit', was: 'Rechen- und Logik-Tests (Punkte, Regeln, Erkennung, Zugang, Übertragung …)', gruppe: 'ablauf', cmd: [process.execPath, '--test', ...readdirSync(import.meta.dirname).filter((f) => f.endsWith('.test.js')).map((f) => join('test', f))], schnell: true },
  T('manueller-modus', 'Manueller Dartmodus: 501 mit Bust, Checkout, Rückgängig, Neuladen, sechs Bildschirmgrößen', { schnell: true }),
  T('tastenfeld', 'Tastenfeld: Double, Triple, Bull, Korrektur'),
  T('weiterspielen', 'Mehrere Legs, wechselnder Beginner, Gesamtstand'),
  T('weitere-spiele', '121, Shanghai, Halve-It, Bob’s 27, Highscore'),
  T('checkout-trainer-verlauf', 'Checkout-Trainer und „Entwicklung über die Zeit“'),
  T('around-the-clock', 'Around the Clock gegen den Bot, Statistik, Profil'),
  T('cricket-heatmap-sicherung', 'Cricket, Heatmap, Sicherung speichern und laden', { schnell: true }),
  T('zaehler-bot', 'Spieler anlegen, Ausbullen, 101 gegen den Bot'),
  T('zaehlen-integritaet', 'Kein Dart zählt doppelt, Neuladen mitten in der Aufnahme', { schnell: true }),
  T('uebertragung-bestaetigung', 'Übertragung an eigene Programme: Bestätigung, Wiederholung, Abgleich'),
  T('eintrag-hilfe', 'Eintrag-Hilfe für DartCounter und Darts Scorer 180 (ohne die echten Apps)'),
  T('userscript', 'Browser-Skript für die eigene Seite'),
  T('hintergrund', 'App im Hintergrund, Kamera neu starten', { videos: ['board.y4m'] }),
  T('normal', 'Ganze Kette mit Kamerabild: Darts erkennen, Rückfrage, Ziehen, Wertung', { videos: ['board.y4m'] }),
  T('zugang', 'Zugangsschutz: Links, Einmal-Gültigkeit, Sperren, Zuschauer', { schnell: true }),
  T('sicherheit', 'Eingeschleuster Code und kaputte Nachrichten: Sicherung, Schnittstelle, Gegner, Kamera, Zuschauer, Adresse', { gruppe: 'verbindung' }),
  T('bedienhilfen', 'Barrierefreiheit: alle Ansichten nach WCAG 2.1 AA (axe), Tastatur, Fokus, Vorlesen', { gruppe: 'kamera', ohneOrdner: true }),
  T('bluetooth-ui', 'Bluetooth: Fußpedal, GoPro (nachgebaut)', { videos: ['board.y4m'] }),
  T('seite-bleibt-stehen', 'Seite springt beim Eintippen nicht'),
  T('schwierig', 'Dart am Draht, Abpraller, Kamera verschoben', { gruppe: 'kamera', videos: ['board2.y4m'] }),
  T('ausbullen-reihenfolge', 'Ausbullen: Der Gewinner steht vorne (2 bis 4 Spieler, Bot, Weiter spielen, Neuladen, Statistik)', { ohneOrdner: true }),
  T('bulloff', 'Ausbullen per Kamera', { gruppe: 'kamera', videos: ['board3.y4m'] }),
  T('weiter-vor-ziehen', '„Weiter“ vor dem Ziehen erzeugt keinen Phantom-Dart', { gruppe: 'kamera', videos: ['board.y4m'] }),
  T('weiter-vor-ziehen-einzeln', 'Dasselbe, Darts einzeln gezogen', { gruppe: 'kamera', datei: 'weiter-vor-ziehen', args: ['board-einzeln.y4m'], videos: ['board-einzeln.y4m'] }),
  T('mehrere-kameras-3', 'Drei Kameras gleichzeitig', { gruppe: 'kamera', datei: 'mehrere-kameras', args: ['3'], videos: ALLE }),
  T('mehrere-kameras-4', 'Vier Kameras gleichzeitig', { gruppe: 'kamera', datei: 'mehrere-kameras', args: ['4'], videos: ALLE }),
  T('mehrere-kameras-falsch', 'Vier Kameras, eine falsch kalibriert → wird überstimmt', { gruppe: 'kamera', datei: 'mehrere-kameras', args: ['4'], videos: ALLE, env: { BADCAM: '1' } }),
  T('timer-streifen', 'Korrekturfenster als grüner Streifen', { gruppe: 'kamera', videos: ['board.y4m'] }),
  T('live-video', 'Live-Bilder für Gegner und Zuschauer', { gruppe: 'verbindung', videos: ['board.y4m', 'boardB.y4m'] }),
  T('usb-hub', 'Drei USB-Kameras, Hub abziehen und anstecken', { gruppe: 'verbindung', videos: ['board.y4m'] }),
  T('fischauge', 'Fischauge-Korrektur für Actioncams', { gruppe: 'verbindung', videos: ['board-fisch.y4m'] }),
  T('kameraverwaltung', 'Alle Kameras: Ein/Aus, Rollen, Vorschau, Kabel gezogen', { gruppe: 'verbindung', videos: ['board.y4m', 'boardB.y4m'] }),
  T('online-zufall', 'Online-Spiel mit wahllosen, gleichzeitigen Eingaben: beide Geräte zeigen denselben Stand', { gruppe: 'verbindung', ohneOrdner: true }),
  T('netz-ausfall', 'WLAN weg, Vermittlung weg, Gerät neu gestartet', { gruppe: 'verbindung' }),
  T('kontrolle-fehler', 'Früher gefundene Fehler kommen nicht wieder', { gruppe: 'allein', ohneOrdner: true }),
  T('kaputte-daten', 'Beschädigte Daten auf dem Gerät: App startet und spielt in jedem Fall', { gruppe: 'verbindung', ohneOrdner: true }),
  ...(altDa ? [T('aktualisierung', 'Update von der ersten Veröffentlichung auf diesen Stand und zurück: nichts geht verloren', { gruppe: 'verbindung', ohneOrdner: true })] : []),
  T('geraeteprofile', 'Ein Spiel mit Fingertipps auf 19 nachgestellten Geräten: Tastengröße, Seitenbreite', { gruppe: 'verbindung', ohneOrdner: true }),
  T('speicher', 'Voller Speicher und zwei offene Fenster: keine Daten gehen still verloren', { gruppe: 'verbindung', ohneOrdner: true }),
  T('zufallstippen', 'Wahllos auf alles tippen (6 × 400): kein Absturz, kein Unsinn, keine Sackgasse', { gruppe: 'verbindung', ohneOrdner: true }),
  T('spielerwechsel', 'Manueller Modus: Name des nächsten Spielers, Eingabesperre, Rückgängig, Bot, alle Spielarten, 7 Größen', { gruppe: 'allein', ohneOrdner: true }),
  T('spielerwechsel-zufall', 'Spielerwechsel mit wahllosen Eingaben gegen eine zweite, unabhängige Rechnung (10 × 200)', { gruppe: 'verbindung', ohneOrdner: true }),
  T('dauerlast', 'Langer Spielabend: 45 Spiele, 120 Dialoge, 15 Kamerastarts – Speicher und Tempo bleiben gleich', { gruppe: 'allein', ohneOrdner: true }),
  T('darstellung', '13 Bildschirmgrößen, alle Spiele und Dialoge: nichts ragt heraus', { gruppe: 'allein', ohneOrdner: true }),
];

// ---------------------------------------------------------------- Auswahl
const wahl = process.argv.slice(2);
if (wahl[0] === 'liste') { for (const t of TESTS) console.log(`${t.schnell ? '⚡' : '  '} ${t.name.padEnd(28)} ${t.was}`); console.log('\n⚡ = auch in „schnell“'); process.exit(0); }
const tests = !wahl.length ? TESTS : wahl[0] === 'schnell' ? TESTS.filter((t) => t.schnell) : TESTS.filter((t) => wahl.some((w) => t.name.startsWith(w)));
if (!tests.length) { console.error(`Kein Test heißt „${wahl.join(' ')}“. Alle Namen: npm run test:alles -- liste`); process.exit(2); }
const browser = tests.some((t) => t.datei);

// ---------------------------------------------------------------- Voraussetzungen
const [major] = process.versions.node.split('.').map(Number);
if (major < 20) { console.error(`Node ${process.versions.node} ist zu alt, bitte Node 22 installieren (https://nodejs.org).`); process.exit(2); }
const req = createRequire(join(E2E, 'x.cjs'));
const find = (m) => { try { return req.resolve(m); } catch { return null; } };
const playwright = find('playwright'), peer = process.env.PEER || find('peer');
const fehlt = [];
if (browser && !playwright) fehlt.push('Playwright (Testbrowser) → npm run test:einrichten');
if (browser && !find('axe-core/axe.min.js')) fehlt.push('axe (Prüfung der Bedienhilfen) → npm run test:einrichten');
if (browser && !peer) fehlt.push('PeerJS-Testserver → npm run test:einrichten');
if (!existsSync(join(ROOT, 'bridge/node_modules/ws'))) fehlt.push('Bridge → npm install --prefix bridge');
if (fehlt.length) { console.error('Es fehlt noch etwas:\n  ' + fehlt.join('\n  ')); process.exit(2); }

// ---------------------------------------------------------------- Hilfen
const kinder = new Set(); const server = [];
function lauf(cmd, { log, env = {}, timeout = 0 } = {}) {
  return new Promise((done) => {
    const out = []; const t0 = Date.now();
    const p = spawn(cmd[0], cmd.slice(1), { cwd: ROOT, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    kinder.add(p); let zu = false;
    const timer = timeout ? setTimeout(() => { zu = true; p.kill('SIGKILL'); }, timeout) : null;
    p.stdout.on('data', (d) => out.push(d)); p.stderr.on('data', (d) => out.push(d));
    p.on('error', (e) => out.push(Buffer.from(String(e))));
    p.on('close', (code) => {
      clearTimeout(timer); kinder.delete(p);
      const text = Buffer.concat(out).toString('utf8') + (zu ? `\nFEHLER Zeit überschritten (${timeout / 1000} s)\n` : '');
      if (log) writeFileSync(log, text);
      done({ rc: zu ? 124 : code ?? 1, text, s: (Date.now() - t0) / 1000 });
    });
  });
}
const ende = () => { for (const k of kinder) k.kill(); for (const s of server) s.close?.(); };
process.on('exit', ende); process.on('SIGINT', () => { ende(); process.exit(130); }); process.on('SIGTERM', () => { ende(); process.exit(143); });

const antwort = (port) => fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(1500) }).then((r) => r.text()).catch(() => null);
async function brauche(port, name, erkennung, starten) {
  const da = await antwort(port);
  if (da !== null) {
    if (!erkennung.test(da)) throw new Error(`Port ${port} ist von einem anderen Programm belegt (gebraucht für: ${name}). Bitte beenden und neu starten.`);
    console.log(`  ${name}: läuft schon auf Port ${port}, wird mitbenutzt`); return;
  }
  await starten();
  for (let i = 0; i < 50; i++) { if (await antwort(port) !== null) return; await new Promise((r) => setTimeout(r, 200)); }
  throw new Error(`${name} startet nicht (Port ${port})`);
}
const kind = (cmd, env) => { const p = spawn(cmd[0], cmd.slice(1), { cwd: ROOT, env: { ...process.env, ...env }, stdio: 'ignore' }); kinder.add(p); p.on('close', () => kinder.delete(p)); };

// ---------------------------------------------------------------- Ablauf
const t0 = Date.now();
rmSync(OUT, { recursive: true, force: true }); mkdirSync(LOGS, { recursive: true }); mkdirSync(VIDEOS, { recursive: true });
const ergebnisse = [];
// Verbindungen ins Internet laufen in den Testbrowsern ins Leere; localhost geht immer direkt
const env = { PEER: peer || '', HTTPS_PROXY: 'http://127.0.0.1:9', https_proxy: 'http://127.0.0.1:9', HTTP_PROXY: 'http://127.0.0.1:9', http_proxy: 'http://127.0.0.1:9', NO_PROXY: 'localhost,127.0.0.1', no_proxy: 'localhost,127.0.0.1' };
try {
  if (browser) {
    console.log('Server');
    await brauche(8080, 'App', /DartKamm/, () => new Promise((r) => { const s = appServer().listen(8080, r); server.push(s); }));
    await brauche(8787, 'Bridge', /./, () => kind([process.execPath, 'bridge/server.js'], { PORT: '8787', DARTCAM_TOKEN: '' }));
    await brauche(9000, 'Verbindungsserver', /peer/i, () => kind([process.execPath, '-e', `require(${JSON.stringify(peer)}).PeerServer({port:9000,path:'/',host:'127.0.0.1'})`]));
    if (tests.some((t) => t.name === 'zugang')) await brauche(8090, 'Zugangsschutz (Nachbau)', /nicht gefunden/i, () => kind([process.execPath, 'test/e2e/zugang-server.mjs'], { PORT: '8090' }));

    // Testvideos: nur erzeugen, was fehlt oder zu einem geänderten Erzeuger gehört
    const stand = join(VIDEOS, 'stand.json'); let alt = {}; try { alt = JSON.parse(readFileSync(stand, 'utf8')); } catch { /* noch keine */ }
    const kennung = (v) => createHash('sha256').update(readFileSync(join(E2E, VIDEO[v][0]))).update(JSON.stringify(VIDEO[v])).digest('hex').slice(0, 16);
    const offen = [...new Set(tests.flatMap((t) => t.videos || []))].filter((v) => !existsSync(join(VIDEOS, v)) || alt[v] !== kennung(v));
    if (offen.length) {
      console.log(`Testvideos erzeugen: ${offen.join(', ')} (etwa ${Math.round(offen.length * 0.13 * 10) / 10} GB in ${VIDEOS})`);
      const rest = [...offen];
      await Promise.all(Array.from({ length: Math.min(3, cpus().length) }, async () => {
        while (rest.length) {
          const v = rest.shift(); const [skript, ...a] = VIDEO[v]; const tmp = join(VIDEOS, `${v}.teil`);
          const r = await lauf([process.execPath, join(E2E, skript), tmp, ...a], { timeout: 240000 });
          if (r.rc) throw new Error(`Testvideo ${v} ließ sich nicht erzeugen:\n${r.text.slice(-600)}`);
          renameSync(tmp, join(VIDEOS, v)); alt[v] = kennung(v); writeFileSync(stand, JSON.stringify(alt));
        }
      }));
    }
  }

  console.log(`\n${tests.length} Tests`);
  const einer = async (t) => {
    const cmd = t.cmd || [process.execPath, ...(process.env.DARTKAMM_BROWSER ? ['--require', join(E2E, 'browser-wahl.cjs')] : []), join(E2E, t.datei), ...(t.ohneOrdner ? [] : [VIDEOS]), ...t.args];
    const r = await lauf(cmd, { log: join(LOGS, `${t.name}.txt`), env: { ...env, ...t.env }, timeout: 420000 });
    const pass = r.text.match(/^(?:#|ℹ) pass (\d+)/m), fail = r.text.match(/^(?:#|ℹ) fail (\d+)/m), skip = r.text.match(/^(?:#|ℹ) skipped (\d+)/m);
    const okN = pass ? Number(pass[1]) : (r.text.match(/^\s*(?:OK|ok|✓|✔):?\s/gm) || []).length;
    const badN = fail ? Number(fail[1]) : (r.text.match(/^\s*(?:FEHLER|✗|✘):?\s/gm) || []).length;
    const e = { ...t, ...r, ok: r.rc === 0 && okN > 0 && !badN, okN, badN, skipN: skip ? Number(skip[1]) : 0 };
    ergebnisse.push(e);
    console.log(`${e.ok ? '✓' : '✗ FEHLER'} ${t.name.padEnd(28)} ${String(Math.round(r.s)).padStart(4)} s   ${okN ? `${okN} Prüfungen${e.skipN ? `, ${e.skipN} übersprungen` : ''}` : ''}`);
    if (!e.ok && !r.rc) console.log(okN ? '      meldet Fehler, endet aber ohne Fehlercode' : '      hat nichts geprüft');
    if (!e.ok) console.log(r.text.split('\n').filter((l) => /FEHLER|not ok|Error|✗/.test(l)).slice(0, 8).map((l) => `      ${l.slice(0, 200)}`).join('\n'));
  };
  const gruppen = ['ablauf', 'kamera', 'verbindung'].map((g) => tests.filter((t) => t.gruppe === g));
  const nacheinander = async (l) => { for (const t of l) await einer(t); };
  if (cpus().length >= 4) await Promise.all(gruppen.map(nacheinander)); else await nacheinander(gruppen.flat());
  await nacheinander(tests.filter((t) => t.gruppe === 'allein'));
} catch (e) { console.error(`\nAbbruch: ${e.message}`); ende(); process.exit(2); }

// ---------------------------------------------------------------- Bericht
const schlecht = ergebnisse.filter((e) => !e.ok);
ergebnisse.sort((a, b) => TESTS.findIndex((t) => t.name === a.name) - TESTS.findIndex((t) => t.name === b.name));
const summe = ergebnisse.reduce((s, e) => s + e.okN, 0);
const dauer = `${Math.floor((Date.now() - t0) / 60000)}:${String(Math.round((Date.now() - t0) / 1000) % 60).padStart(2, '0')} min`;
writeFileSync(join(OUT, 'bericht.md'), `# Testlauf vom ${new Date().toLocaleString('de-DE')}

**${schlecht.length ? `${schlecht.length} von ${ergebnisse.length} Tests fehlgeschlagen` : `Alle ${ergebnisse.length} Tests bestanden`}** · ${summe} Einzelprüfungen · ${dauer} · Node ${process.versions.node}, ${process.platform}

| Test | Ergebnis | Prüfungen | Dauer | Inhalt |
|---|---|---|---|---|
${ergebnisse.map((e) => `| ${e.name} | ${e.ok ? 'bestanden' : '**FEHLER**'} | ${e.okN}${e.badN ? ` (${e.badN} schlecht)` : ''} | ${Math.round(e.s)} s | ${e.was} |`).join('\n')}

Protokolle: \`test-ergebnisse/protokolle/\`. Kamera, Geräte und fremde Apps sind nachgebaut – der Spieltest am echten Board bleibt nötig (docs/SPIELTEST.md).
`);
console.log(`\n${schlecht.length ? `✗ ${schlecht.length} von ${ergebnisse.length} Tests fehlgeschlagen: ${schlecht.map((e) => e.name).join(', ')}` : `✓ Alle ${ergebnisse.length} Tests bestanden`} · ${summe} Einzelprüfungen · ${dauer}\nBericht: test-ergebnisse/bericht.md`);
ende(); process.exit(schlecht.length ? 1 : 0);
