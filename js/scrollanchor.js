// Hält das zuletzt angetippte Bedienelement (z. B. das Tastenfeld) an seiner Stelle auf dem
// Bildschirm, wenn darüber etwas erscheint oder verschwindet (Leiste „Wertung in 5 s“,
// Checkout-Hinweis, Statistik …). Safari kennt keine automatische Scroll-Verankerung, dort
// würde die Seite sonst springen. Scrollt man selbst, gilt ab dann die neue Position.

/**
 * @param {{selector:string, win?:Window, doc?:Document, observe?:Element[]}} opts
 *   selector: Bereiche, die beim Antippen zum Anker werden (der nächstgelegene passende Vorfahr).
 */
export function installScrollAnchor({ selector, win = window, doc = document, observe = [] }) {
  let anchor = null;
  let top = 0;
  // Lage nach dem letzten eigenen scrollBy, solange dessen scroll-Ereignis noch aussteht. Nicht mitzählen: Der Browser
  // meldet mehrere Verschiebungen zwischen zwei Bildern als ein einziges Ereignis.
  let ownY = null;

  const visible = (el) => !!el && el.isConnected && el.getClientRects().length > 0;

  const remember = (el) => {
    anchor = el;
    top = el.getBoundingClientRect().top;
  };

  /** Lage des Ankers wiederherstellen. Gibt die Verschiebung in px zurück (0 = nichts zu tun). */
  const fix = () => {
    if (!visible(anchor)) return 0;
    const d = anchor.getBoundingClientRect().top - top;
    if (Math.abs(d) < 1) return 0;
    const before = win.scrollY;
    win.scrollBy(0, d);
    if (win.scrollY !== before) ownY = win.scrollY;
    return d;
  };

  const onPointer = (e) => {
    const el = e.target?.closest?.(selector);
    if (el) remember(el);
  };
  // Eigenes Scrollen (Finger, Maus, Tastatur) übernimmt die neue Lage als Bezug
  const onScroll = () => {
    const own = ownY !== null && Math.abs(win.scrollY - ownY) < 1;
    ownY = null;
    if (!own && visible(anchor)) top = anchor.getBoundingClientRect().top;
  };

  doc.addEventListener('pointerdown', onPointer, true);
  win.addEventListener('scroll', onScroll, { passive: true });

  // Jede Größenänderung (auch zeitversetzt, z. B. nach Ablauf des Korrekturfensters) prüfen –
  // ResizeObserver meldet nach dem Layout und vor dem Zeichnen, es ist also kein Zucken sichtbar.
  let ro = null;
  if (typeof win.ResizeObserver === 'function') {
    ro = new win.ResizeObserver(() => fix());
    for (const el of [doc.body, ...observe]) if (el) ro.observe(el);
  }
  // Änderungen direkt nach dem Antippen sofort ausgleichen (läuft noch vor dem nächsten Bild)
  let mo = null;
  if (typeof win.MutationObserver === 'function') {
    mo = new win.MutationObserver(() => fix());
    const parents = new Set(observe.map((el) => el?.parentElement).filter(Boolean));
    for (const el of parents.size ? parents : [doc.body]) {
      mo.observe(el, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'class', 'style'] });
    }
  }

  return {
    fix,
    remember,
    get anchor() { return anchor; },
    destroy() {
      doc.removeEventListener('pointerdown', onPointer, true);
      win.removeEventListener('scroll', onScroll);
      ro?.disconnect();
      mo?.disconnect();
    },
  };
}
