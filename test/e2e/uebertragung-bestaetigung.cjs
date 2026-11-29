// Punkteübertragung über die eigene Schnittstelle (Bridge) mit Bestätigung, Wiederholung und Abgleich.
// TESTEMPFÄNGER: ein WebSocket-Client an der Bridge spielt das empfangende Programm (kein echtes Fremd-Programm).
// Voraussetzung: App auf :8080, Bridge auf :8787 (siehe test/e2e/README.md).
const { chromium } = require('playwright');
const WebSocket = require('../../bridge/node_modules/ws');

(async () => {
  const mode = { ack: true }; // Verhalten des Testempfängers
  const got = [];
  const rx = new WebSocket('ws://localhost:8787/ws?role=client');
  rx.on('message', (raw) => {
    const m = JSON.parse(raw);
    if (!m.type || m.type === 'score_updated') return;
    got.push(`${m.type}${m.attempt > 1 ? `#${m.attempt}` : ''}`);
    if (m.type === 'turn_completed' && mode.ack) rx.send(JSON.stringify({ cmd: 'ack', eventId: m.eventId, status: 'accepted', matchId: m.matchId }));
  });
  await new Promise((r) => rx.on('open', r));

  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 1180, height: 900 } })).newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.addInitScript(() => {
    if (sessionStorage.getItem('i')) return; sessionStorage.setItem('i', 1);
    localStorage.setItem('dartcam.settings', JSON.stringify({ speech: false, commitDelay: false, wsUrl: 'ws://localhost:8787/ws', target: 'dartkamm_api', game: { participants: [{ name: 'Anna' }, { name: 'Ben' }], starter: 'order' } }));
  });
  await p.goto('http://localhost:8080/#master');
  await p.waitForFunction(() => /verbunden/.test(document.querySelector('#api-status').textContent), null, { timeout: 10000 });
  const status = () => p.evaluate(() => [...document.querySelectorAll('#status-panel > div')].map((d) => `${d.querySelector('small').textContent}: ${d.querySelector('span').textContent} [${d.className}]`));
  const target = () => p.evaluate(() => document.querySelector('[data-st=target] span').textContent);
  const turn = (n) => p.evaluate((n) => { const m = window.dartcam.master; for (let i = 0; i < 3; i++) m.manualDart({ number: n, multiplier: 1, score: n, name: 'S' + n }); }, n);
  console.log('Status am Anfang:\n  ' + (await status()).join('\n  '));

  // 1) Empfänger bestätigt
  await turn(20);
  await p.waitForFunction(() => /erfolgreich/.test(document.querySelector('[data-st=target] span').textContent), null, { timeout: 8000 });
  console.log('1) mit Bestätigung →', await target());

  // 2) Empfänger schweigt → Wiederholungen (gleiche eventId), dann fehlgeschlagen
  mode.ack = false;
  await p.waitForTimeout(6000); // automatischer Spielerwechsel nach dem Korrekturfenster
  await turn(5);
  await p.waitForTimeout(800);
  console.log('2) ohne Bestätigung, sofort →', await target());
  await p.waitForFunction(() => /fehlgeschlagen/.test(document.querySelector('[data-st=target] span').textContent), null, { timeout: 45000 });
  console.log('   nach den Wiederholungen →', await target(), '| beim Empfänger angekommen:', got.filter((x) => x.startsWith('turn_completed')).join(', '));

  // 3) Empfänger meldet einen anderen Spielstand → Konflikt, Übertragung angehalten
  mode.ack = true;
  const mid = await p.evaluate(() => window.dartcam.master.game.config.id);
  rx.send(JSON.stringify({ cmd: 'state', matchId: mid, players: [{ name: 'Anna', score: 501 }, { name: 'Ben', score: 486 }] }));
  await p.waitForSelector('#sync-conflict:not([hidden])', { timeout: 5000 });
  console.log('3) Konflikt:', (await p.textContent('#sync-conflict-text')).trim(), '|', await target());
  const before = got.filter((x) => x.startsWith('turn_completed')).length;
  await p.waitForTimeout(6000);
  await turn(1);
  await p.waitForTimeout(1500);
  console.log('   neue Aufnahme während Konflikt gesendet?', got.filter((x) => x.startsWith('turn_completed')).length > before ? 'JA (Fehler)' : 'nein – angehalten');
  await p.click('#sync-conflict [data-resolve=resend]');
  await p.waitForTimeout(1500);
  console.log('   nach „DartKamm-Stand erneut senden“:', got.slice(-3).join(', '), '| Konflikt sichtbar:', await p.isVisible('#sync-conflict'));
  console.log('   Protokoll:', (await p.textContent('#api-log')).split('\n').filter((l) => /Abweichung|fehlgeschlagen|Versuch/.test(l)).slice(0, 4).join(' | '));

  // 4) DartCounter als Ziel: ehrlich nicht verfügbar
  await p.click('.tab[data-tab=api]');
  await p.selectOption('#api-target', 'dartcounter');
  console.log('4) Ziel DartCounter →', await target(), '|', (await p.textContent('#target-info')).slice(0, 120).replace(/\s+/g, ' '));
  console.log('Seitenfehler:', errs.length ? errs : 'keine');
  await b.close(); rx.close();
})();
