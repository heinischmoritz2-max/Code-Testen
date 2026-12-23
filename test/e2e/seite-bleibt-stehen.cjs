// Beim Eintippen bewegt sich die Seite nicht (Safari-Verhalten nachgestellt: keine Scroll-Verankerung).
// Eigenes Scrollen bleibt frei und wird als neue Lage übernommen.
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:8080';
(async () => {
  const b = await chromium.launch();
  let fails = 0;
  const check = (name, ok, info = '') => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${info ? ' – ' + info : ''}`); if (!ok) fails++; };
  for (const vp of [{ width: 820, height: 1180, name: 'iPad hochkant' }, { width: 1180, height: 820, name: 'iPad quer' }, { width: 390, height: 844, name: 'iPhone' }]) {
    const p = await (await b.newContext({ viewport: { width: vp.width, height: vp.height } })).newPage();
    p.on('pageerror', (e) => { console.log('pageerror', e.message); fails++; });
    await p.addInitScript(() => {
      localStorage.setItem('dartcam.settings', JSON.stringify({ speech: false })); // Korrekturfenster „Wertung in 5 s“ an
      document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = '*{overflow-anchor:none!important}'; document.head.appendChild(s); });
    });
    await p.goto(BASE + '/#master'); await p.waitForTimeout(600);
    await p.evaluate(() => document.querySelector('#dart-pad').scrollIntoView({ block: 'center' }));
    await p.waitForTimeout(200);
    const y = () => p.evaluate(() => Math.round(document.querySelector('#dart-pad [data-key="20"]').getBoundingClientRect().top));
    const y0 = await y();
    let maxDev = 0;
    for (const k of ['T', '20', '19', '18', '5', '1', '20', '25', 'B', '0', '0', '0', 'D', '20', '20', '20']) {
      await p.click(`#dart-pad [data-key="${k}"]`);
      maxDev = Math.max(maxDev, Math.abs((await y()) - y0));
      await p.waitForTimeout(150);
      maxDev = Math.max(maxDev, Math.abs((await y()) - y0));
    }
    await p.waitForTimeout(6000); // Korrekturfenster läuft ab, Leiste verschwindet
    maxDev = Math.max(maxDev, Math.abs((await y()) - y0));
    check(`${vp.name}: Tastenfeld bleibt stehen`, maxDev <= 1, `größte Abweichung ${maxDev} px`);
    // Selbst scrollen: neue Lage wird übernommen, nicht zurückgezogen
    await p.mouse.move(vp.width / 2, vp.height / 2);
    await p.mouse.wheel(0, -150); await p.waitForTimeout(300);
    const y1 = await y();
    check(`${vp.name}: eigenes Scrollen wirkt`, Math.abs(y1 - y0) > 50, `vorher ${y0}, nachher ${y1}`);
    await p.click('#dart-pad [data-key="7"]'); await p.waitForTimeout(200);
    check(`${vp.name}: nach dem Scrollen bleibt die neue Lage`, Math.abs((await y()) - y1) <= 1, `${await y()} statt ${y1}`);
    // Ausgelastetes Gerät: mehrere Änderungen zwischen zwei Bildern → der Browser meldet mehrere Ausgleiche als EIN
    // scroll-Ereignis. Danach muss eigenes Scrollen trotzdem weiter gelten.
    await p.evaluate(async () => {
      const el = document.createElement('div');
      const pad = document.querySelector('#dart-pad').closest('section, .card, #dart-pad-wrap') || document.querySelector('#dart-pad');
      pad.parentElement.insertBefore(el, pad);
      for (let k = 0; k < 30; k++) {
        await new Promise(requestAnimationFrame);
        for (const h of [24, 8, 40, 0]) { el.style.height = `${h}px`; await null; await null; }
      }
      el.remove();
    });
    await p.waitForTimeout(100);
    const y2 = await y();
    await p.mouse.wheel(0, 120); await p.waitForTimeout(300);
    const y3 = await y();
    await p.click('#dart-pad [data-key="0"]', { position: { x: 5, y: 5 } }).catch(() => {});
    await p.waitForTimeout(6000);
    check(`${vp.name}: nach vielen Änderungen springt die Seite beim Scrollen nicht zurück`, Math.abs(y3 - y2) > 40 && Math.abs((await y()) - y3) <= 1, `vor dem Scrollen ${y2}, danach ${y3}, am Ende ${await y()}`);
    await p.close();
  }
  console.log(fails ? `${fails} Fehler` : 'alles OK');
  await b.close();
  process.exit(fails ? 1 : 0);
})();
