// Gemeinsamer Prüfer der Browser-Tests: sammelt Ergebnisse, druckt sie und beendet mit 1, sobald etwas nicht stimmt.
//   const { ok, ende, fehlerVon } = require('./pruefer.cjs')();
//   const errs = fehlerVon(page);  ok('Name', bedingung, 'was zu sehen war');  …  ende(errs);
module.exports = (name = require('path').basename(process.argv[1], '.cjs')) => {
  const res = [];
  const ok = (n, c, i = '') => { res.push(!!c); console.log(`${c ? 'OK    ' : 'FEHLER'} ${n}${i !== '' ? ' – ' + String(i).replace(/\s+/g, ' ').slice(0, 240) : ''}`); return !!c; };
  /** Unbehandelte Fehler einer Seite sammeln (jede Seite, die ein Test öffnet). */
  const fehlerVon = (page, liste = []) => { page.on('pageerror', (e) => liste.push(e.message)); return liste; };
  const ende = (...listen) => {
    const errs = listen.flat();
    ok('Keine Seitenfehler', !errs.length, errs.slice(0, 5).join(' | '));
    const bad = res.filter((x) => !x).length;
    console.log(`${name}: ${res.length - bad} / ${res.length} bestanden`);
    process.exit(bad ? 1 : 0);
  };
  return { ok, ende, fehlerVon };
};
