// Mehrere Live-Videos (Perspektiven) übersichtlich anzeigen: ein Hauptbild + kleine Zusatzbilder
// (antippen = tauschen) oder alle nebeneinander. Merkt sich je Video, wann zuletzt ein neues Bild kam
// (für die Warnung „Bild eingefroren“).

export class VideoWall {
  /** @param {HTMLElement} el Container */
  constructor(el, { emptyText = 'Warte auf das Kamerabild …' } = {}) {
    this.el = el;
    this.items = new Map(); // id → { box, video, label, stream, lastFrameAt }
    this.mainId = null;
    this.layout = 'main';
    this.emptyText = emptyText;
    el.classList.add('vwall', 'layout-main');
    this.renderEmpty();
  }

  renderEmpty() {
    if (this.items.size) { this.el.querySelector('.vw-empty')?.remove(); return; }
    if (!this.el.querySelector('.vw-empty')) {
      const e = document.createElement('div');
      e.className = 'vw-empty';
      e.textContent = this.emptyText;
      this.el.appendChild(e);
    }
  }

  /** Video hinzufügen oder aktualisieren. primary = bevorzugtes Hauptbild (ganze Scheibe). */
  set(id, stream, { label = 'Kamera', primary = false } = {}) {
    let it = this.items.get(id);
    if (!it) {
      const box = document.createElement('div');
      box.className = 'vw-item';
      box.innerHTML = '<video playsinline autoplay muted></video><span class="vw-label"></span>';
      box.onclick = () => { if (this.layout === 'main' && this.mainId !== id) { this.mainId = id; this.arrange(); } };
      this.el.appendChild(box);
      it = { box, video: box.querySelector('video'), stream: null, lastFrameAt: null };
      this.items.set(id, it);
      this.watchFrames(it);
    }
    it.box.querySelector('.vw-label').textContent = label;
    if (it.stream !== stream) {
      it.stream = stream;
      it.video.srcObject = stream;
      it.video.play().catch(() => {});
    }
    if (!this.mainId || (primary && !this.items.get(this.mainId)?.primary)) this.mainId = id;
    it.primary = primary;
    this.arrange();
  }

  remove(id) {
    const it = this.items.get(id);
    if (!it) return;
    it.stopped = true;
    it.video.srcObject = null;
    it.box.remove();
    this.items.delete(id);
    if (this.mainId === id) this.mainId = this.items.keys().next().value ?? null;
    this.arrange();
  }

  clear() { for (const id of [...this.items.keys()]) this.remove(id); }

  setLayout(layout) {
    this.layout = layout === 'side' ? 'side' : 'main';
    this.el.classList.toggle('layout-side', this.layout === 'side');
    this.el.classList.toggle('layout-main', this.layout === 'main');
    this.arrange();
  }

  arrange() {
    for (const [id, it] of this.items) it.box.classList.toggle('main', this.layout === 'main' && id === this.mainId);
    // Hauptbild zuerst
    const main = this.items.get(this.mainId);
    if (main && this.el.firstElementChild !== main.box) this.el.prepend(main.box);
    this.renderEmpty();
  }

  /** Zeitpunkt des letzten neuen Videobilds je Perspektive (requestVideoFrameCallback, sonst Wiedergabezeit). */
  watchFrames(it) {
    const v = it.video;
    if (typeof v.requestVideoFrameCallback === 'function') {
      const cb = () => { if (it.stopped) return; it.lastFrameAt = Date.now(); v.requestVideoFrameCallback(cb); };
      v.requestVideoFrameCallback(cb);
    } else {
      let last = -1;
      const tick = () => { if (it.stopped) return; if (v.currentTime !== last) { last = v.currentTime; it.lastFrameAt = Date.now(); } setTimeout(tick, 250); };
      tick();
    }
  }

  get count() { return this.items.size; }
  /** älteste „letzte Bildzeit“ über alle Videos (für die Eingefroren-Warnung) */
  frames() { return [...this.items.entries()].map(([id, it]) => ({ id, lastFrameAt: it.lastFrameAt, label: it.box.querySelector('.vw-label').textContent })); }
}
