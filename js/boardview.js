// SVG-Darstellung der Scheibe: zeigt Treffer, nimmt Tipp-Eingaben entgegen.

import { SEGMENTS, RADII, scoreAt } from './board.js';

const NS = 'http://www.w3.org/2000/svg';
const el = (name, attrs = {}) => {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
};

function sector(r0, r1, a0, a1) {
  const rad = (a) => ((a - 90) * Math.PI) / 180;
  const p = (r, a) => `${(r * Math.cos(rad(a))).toFixed(2)} ${(r * Math.sin(rad(a))).toFixed(2)}`;
  return `M${p(r0, a0)} L${p(r1, a0)} A${r1} ${r1} 0 0 1 ${p(r1, a1)} L${p(r0, a1)} A${r0} ${r0} 0 0 0 ${p(r0, a0)}Z`;
}

export class BoardView {
  constructor(container, { onTap } = {}) {
    this.svg = el('svg', { viewBox: '-205 -205 410 410', class: 'board-svg', role: 'img', 'aria-label': 'Dartscheibe' });
    container.appendChild(this.svg);
    this.draw();
    this.heatLayer = el('g');
    this.svg.appendChild(this.heatLayer);
    this.targetLayer = el('g');
    this.svg.appendChild(this.targetLayer);
    this.hintLayer = el('g');
    this.svg.appendChild(this.hintLayer);
    this.markers = el('g');
    this.svg.appendChild(this.markers);
    if (onTap) {
      this.svg.addEventListener('click', (e) => {
        const p = this.toBoard(e.clientX, e.clientY);
        onTap(scoreAt(p.x, p.y), p);
      });
    }
  }

  draw() {
    const g = el('g');
    g.appendChild(el('circle', { r: 204, class: 'b-surround' }));
    SEGMENTS.forEach((n, i) => {
      const a0 = i * 18 - 9, a1 = a0 + 18;
      const dark = i % 2 === 0;
      const rings = [
        [RADII.outerBull, RADII.tripleIn, dark ? 'b-dark' : 'b-light'],
        [RADII.tripleIn, RADII.tripleOut, dark ? 'b-red' : 'b-green'],
        [RADII.tripleOut, RADII.doubleIn, dark ? 'b-dark' : 'b-light'],
        [RADII.doubleIn, RADII.doubleOut, dark ? 'b-red' : 'b-green'],
      ];
      for (const [r0, r1, cls] of rings) g.appendChild(el('path', { d: sector(r0, r1, a0, a1), class: cls }));
      const ang = ((i * 18 - 90) * Math.PI) / 180;
      const t = el('text', { x: (Math.cos(ang) * 187).toFixed(1), y: (Math.sin(ang) * 187).toFixed(1), class: 'b-num' });
      t.textContent = n;
      g.appendChild(t);
    });
    g.appendChild(el('circle', { r: RADII.outerBull, class: 'b-green' }));
    g.appendChild(el('circle', { r: RADII.bull, class: 'b-red' }));
    this.svg.appendChild(g);
  }

  toBoard(cx, cy) {
    const pt = this.svg.createSVGPoint();
    pt.x = cx; pt.y = cy;
    const p = pt.matrixTransform(this.svg.getScreenCTM().inverse());
    return { x: p.x, y: p.y };
  }

  /** Fläche des getroffenen Feldes als SVG-Pfad (für die Hervorhebung). */
  segmentPath(d) {
    if (!d.number || !d.multiplier) return null;
    if (d.number === 25) {
      return d.multiplier === 2
        ? `M0 ${-RADII.bull} A${RADII.bull} ${RADII.bull} 0 1 1 0 ${RADII.bull} A${RADII.bull} ${RADII.bull} 0 1 1 0 ${-RADII.bull}Z`
        : sector(RADII.bull, RADII.outerBull, 0, 179.99) + sector(RADII.bull, RADII.outerBull, 180, 359.99);
    }
    const i = SEGMENTS.indexOf(d.number);
    const a0 = i * 18 - 9, a1 = a0 + 18;
    // Bei Singles den Ring nehmen, in dem der Punkt liegt (innen/außen)
    let ring = d.multiplier === 3 ? [RADII.tripleIn, RADII.tripleOut] : d.multiplier === 2 ? [RADII.doubleIn, RADII.doubleOut] : null;
    if (!ring) {
      const inner = d.point && scoreAt(d.point.x, d.point.y).ring === 'singleInner';
      ring = inner ? [RADII.outerBull, RADII.tripleIn] : [RADII.tripleOut, RADII.doubleIn];
    }
    return sector(ring[0], ring[1], a0, a1);
  }

  /**
   * Dichtekarte über die Scheibe legen (Treffer-Heatmap). grid aus heatmap.js densityGrid; null entfernt sie.
   */
  setHeat(grid, points = []) {
    this.heatLayer.replaceChildren();
    if (!grid) return;
    const { n, cell, values, origin } = grid;
    for (let gy = 0; gy < n; gy++) {
      for (let gx = 0; gx < n; gx++) {
        const v = values[gy * n + gx];
        if (v < 0.04) continue;
        // kalt → warm: blau, grün, gelb, rot
        const hue = Math.round(220 - 220 * v);
        this.heatLayer.appendChild(el('rect', {
          x: (origin + gx * cell).toFixed(1), y: (origin + gy * cell).toFixed(1), width: cell + 0.3, height: cell + 0.3,
          fill: `hsla(${hue}, 95%, 52%, ${(0.18 + 0.62 * v).toFixed(2)})`, 'pointer-events': 'none',
        }));
      }
    }
    for (const p of points) this.heatLayer.appendChild(el('circle', { cx: p.x, cy: p.y, r: 1.4, class: 'b-heat-dot' }));
  }

  /**
   * Ziel hervorheben (Around the Clock). number = 1–20 oder 25, hit = 'any' | 'double' | 'triple'.
   * null entfernt die Hervorhebung.
   */
  setTarget(number, hit = 'any') {
    this.targetLayer.replaceChildren();
    if (!number) return;
    let d;
    if (number === 'D' || number === 'T') {
      // beliebiges Doppel/Triple: ganzer Ring
      const [r0, r1] = number === 'D' ? [RADII.doubleIn, RADII.doubleOut] : [RADII.tripleIn, RADII.tripleOut];
      d = `M0 ${-r1} A${r1} ${r1} 0 1 1 0 ${r1} A${r1} ${r1} 0 1 1 0 ${-r1}Z M0 ${-r0} A${r0} ${r0} 0 1 0 0 ${r0} A${r0} ${r0} 0 1 0 0 ${-r0}Z`;
      this.targetLayer.appendChild(el('path', { d, class: 'b-target', 'fill-rule': 'evenodd' }));
      return;
    }
    if (number === 25) {
      const r = hit === 'any' ? RADII.outerBull : RADII.bull;
      d = `M0 ${-r} A${r} ${r} 0 1 1 0 ${r} A${r} ${r} 0 1 1 0 ${-r}Z`;
    } else {
      const i = SEGMENTS.indexOf(number);
      const a0 = i * 18 - 9, a1 = a0 + 18;
      const ring = hit === 'double' ? [RADII.doubleIn, RADII.doubleOut] : hit === 'triple' ? [RADII.tripleIn, RADII.tripleOut] : [RADII.outerBull, RADII.doubleOut];
      d = sector(ring[0], ring[1], a0, a1);
    }
    this.targetLayer.appendChild(el('path', { d, class: 'b-target' }));
  }

  /**
   * Was jede Kamera gesehen hat: farbiger Ring je Kamera, Linie zum Endergebnis.
   * @param {{x:number,y:number,color:string,to?:{x:number,y:number}}[]} hints
   */
  setCamHints(hints = []) {
    this.hintLayer.replaceChildren();
    for (const h of hints) {
      if (h.to) this.hintLayer.appendChild(el('line', { x1: h.x, y1: h.y, x2: h.to.x, y2: h.to.y, stroke: h.color, 'stroke-width': 1.2, 'stroke-dasharray': '3 2', 'pointer-events': 'none' }));
      this.hintLayer.appendChild(el('circle', { cx: h.x, cy: h.y, r: 4.5, fill: 'none', stroke: h.color, 'stroke-width': 2.2, 'pointer-events': 'none' }));
    }
  }

  /** @param {{point?:{x,y}, name:string, uncertain?:boolean}[]} darts */
  setDarts(darts, selected = -1) {
    this.markers.replaceChildren();
    darts.forEach((d) => {
      const path = this.segmentPath(d);
      if (path) this.markers.appendChild(el('path', { d: path, class: 'b-seg' + (d.uncertain ? ' unc' : '') }));
    });
    darts.forEach((d, i) => {
      if (!d.point) return;
      const g = el('g', { class: 'b-hit' + (i === selected ? ' sel' : '') + (d.uncertain ? ' unc' : '') + (d.bull ? ' bull' : '') });
      g.appendChild(el('circle', { cx: d.point.x, cy: d.point.y, r: 6 }));
      const t = el('text', { x: d.point.x, y: d.point.y - 10 });
      t.textContent = d.label ?? i + 1;
      g.appendChild(t);
      this.markers.appendChild(g);
    });
  }
}
