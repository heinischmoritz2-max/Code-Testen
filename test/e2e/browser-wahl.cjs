// Lässt alle Playwright-Tests in einem anderen Chromium-Browser laufen (z. B. Microsoft Edge oder Google Chrome):
//   DARTKAMM_BROWSER=/pfad/zu/msedge npm run test:alles
// Das Testprogramm lädt diese Datei vor jedem Test; ohne DARTKAMM_BROWSER ändert sie nichts.
if (process.env.DARTKAMM_BROWSER) {
  const Module = require('node:module'); const laden = Module._load;
  Module._load = function wahl(name, ...rest) {
    const m = laden.call(this, name, ...rest);
    if (name === 'playwright' && !m.__wahl) {
      m.__wahl = true; const start = m.chromium.launch.bind(m.chromium);
      m.chromium.launch = async (o = {}) => { const b = await start({ ...o, executablePath: process.env.DARTKAMM_BROWSER }); if (!globalThis.__gezeigt) { globalThis.__gezeigt = true; console.log(`Browser: ${process.env.DARTKAMM_BROWSER.split('/').pop()} ${b.version()}`); } return b; };
    }
    return m;
  };
}
