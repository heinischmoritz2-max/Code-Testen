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

  /** @param {{point?:{x,y}, name:string}[]} darts */
  setDarts(darts, selected = -1) {
    this.markers.replaceChildren();
    darts.forEach((d, i) => {
      if (!d.point) return;
      const g = el('g', { class: 'b-hit' + (i === selected ? ' sel' : '') });
      g.appendChild(el('circle', { cx: d.point.x, cy: d.point.y, r: 6 }));
      const t = el('text', { x: d.point.x, y: d.point.y - 10 });
      t.textContent = i + 1;
      g.appendChild(t);
      this.markers.appendChild(g);
    });
  }
}
