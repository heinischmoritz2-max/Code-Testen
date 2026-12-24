// Kleine Fernsteuerung für Browser, die Playwright nicht im Original startet: Firefox (geckodriver), WebKit unter Linux
// (WebKitWebDriver) und das echte Safari auf dem Mac oder im iPad-/iPhone-Simulator (safaridriver). Bietet nur die paar Playwright-Befehle, die ansichten.cjs und andere-browser.cjs brauchen.
const { spawn } = require('node:child_process');
const EL = 'element-6066-11e4-a52e-4f735466cecf';
const warte = (ms) => new Promise((r) => { setTimeout(r, ms); });

const SAFARI = { 'webkit:WebRTC': { DisableInsecureMediaCapture: true } }; // Kamera-Testbild auch ohne https
const FAEHIGKEITEN = {
  firefox: (browser) => ({ browserName: 'firefox', 'moz:firefoxOptions': { binary: browser, args: ['-headless'], prefs: { 'media.navigator.streams.fake': true, 'media.navigator.permission.disabled': true, 'media.getusermedia.insecure.enabled': true, 'app.update.enabled': false, 'datareporting.policy.dataSubmissionEnabled': false } } }),
  webkit: (browser) => ({ 'webkitgtk:browserOptions': { binary: browser, args: ['--automation', '--enable-media-stream=true', '--enable-mock-capture-devices=true', '--enable-webrtc=true'] } }),
  safari: () => ({ browserName: 'safari', ...SAFARI }),
  ipad: () => ({ browserName: 'safari', platformName: 'iOS', 'safari:useSimulator': true, 'safari:deviceType': 'iPad', ...SAFARI }),
  iphone: () => ({ browserName: 'safari', platformName: 'iOS', 'safari:useSimulator': true, 'safari:deviceType': 'iPhone', ...SAFARI }),
};

exports.starten = async function starten({ treiber, art, browser, port = 4599, log = 'ignore' }) {
  const p = spawn(treiber, /safaridriver$/.test(treiber) ? ['-p', String(port)] : [`--port=${port}`], { stdio: ['ignore', log, log] });
  const ruf = async (method, path, body) => {
    const r = await fetch(`http://127.0.0.1:${port}${path}`, { method, headers: { 'content-type': 'application/json' }, body: method === 'POST' ? JSON.stringify(body || {}) : undefined, signal: AbortSignal.timeout(path === '/session' ? 600000 : 60000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.value?.error) throw new Error(`${j.value?.error || r.status}: ${j.value?.message || ''}`);
    return j.value;
  };
  for (let i = 0; ; i++) { try { await ruf('GET', '/status'); break; } catch (e) { if (i > 50) throw new Error(`Treiber startet nicht: ${e.message}`, { cause: e }); await warte(200); } }
  const s = await ruf('POST', '/session', { capabilities: { alwaysMatch: { ...FAEHIGKEITEN[art](browser), unhandledPromptBehavior: 'accept' } } });
  const b = `/session/${s.sessionId}`;
  const evaluate = (fn, arg) => ruf('POST', `${b}/execute/async`, { script: `const cb = arguments[arguments.length - 1]; Promise.resolve().then(() => (${fn})(arguments[0])).then((v) => cb({ v: v === undefined ? null : v }), (e) => cb({ e: String(e && e.message || e) }));`, args: [arg ?? null] })
    .then((r) => { if (r.e) throw new Error(r.e); return r.v; });
  const element = async (sel) => (await ruf('POST', `${b}/element`, { using: 'css selector', value: sel }))[EL];
  const page = {
    info: s.capabilities, evaluate,
    // Firefox meldet manchmal „fertig“, bevor die neue Seite überhaupt begonnen hat → warten, bis sie wirklich da ist
    goto: async (url) => {
      const vorher = await evaluate(() => performance.timeOrigin).catch(() => 0);
      await ruf('POST', `${b}/url`, { url });
      for (let i = 0; i < 60; i++) { if (await evaluate((v) => performance.timeOrigin !== v && document.readyState === 'complete', vorher).catch(() => false)) return; await warte(50); }
    },
    reload: () => ruf('POST', `${b}/refresh`),
    click: async (sel) => { const id = await element(sel); await ruf('POST', `${b}/element/${id}/click`); },
    fill: async (sel, text) => { const id = await element(sel); await ruf('POST', `${b}/element/${id}/clear`); await ruf('POST', `${b}/element/${id}/value`, { text }); },
    textContent: (sel) => evaluate((x) => document.querySelector(x).textContent, sel),
    waitForTimeout: warte,
    waitForFunction: async (fn, arg, { timeout = 15000 } = {}) => { const t = Date.now(); for (;;) { const v = await evaluate(fn, arg).catch(() => null); if (v) return v; if (Date.now() - t > timeout) throw new Error(`Zeit überschritten: ${String(fn).slice(0, 90)}`); await warte(100); } },
    waitForSelector: (sel) => page.waitForFunction((x) => { const e = document.querySelector(x); return !!e && !!e.getClientRects().length; }, sel),
    setViewportSize: async ({ width, height }) => { // Fenstergröße so nachstellen, dass der Inhalt genau passt
      for (let i = 0; i < 3; i++) { const [w, h] = await evaluate(() => [window.outerWidth - window.innerWidth, window.outerHeight - window.innerHeight]); await ruf('POST', `${b}/window/rect`, { width: width + w, height: height + h }); await warte(150); }
      return evaluate(() => [window.innerWidth, window.innerHeight]);
    },
    screenshot: async ({ path }) => { require('node:fs').writeFileSync(path, Buffer.from(await ruf('GET', `${b}/screenshot`), 'base64')); },
    close: async () => { await ruf('DELETE', b).catch(() => {}); p.kill(); },
  };
  return page;
};
