// Entwicklung über die Zeit: Kennzahlen je Spiel aus dem Spielverlauf, gleitender Schnitt, Vergleich und Diagramm.
// Die Rechenfunktionen sind rein (Unit-Tests); renderProgressChart() zeichnet ins DOM.

/**
 * Kennzahlen. `value(h, p)` liefert den Wert eines Spielers in einem Verlaufseintrag oder null.
 * Alle Kennzahlen gilt: höher ist besser.
 */
const fin = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const x01 = (h) => (h.mode || 'x01') === 'x01';

export const METRICS = [
  { id: 'x01avg', label: 'X01 – 3-Dart-Average', unit: '', decimals: 1, value: (h, p) => (x01(h) && p.darts > 0 ? fin(p.average) : null) },
  { id: 'x01first9', label: 'X01 – First 9', unit: '', decimals: 1, value: (h, p) => (x01(h) && p.darts > 0 && fin(p.first9) ? p.first9 : null) },
  { id: 'x01co', label: 'X01 – Checkout-Quote', unit: '%', decimals: 1, value: (h, p) => (x01(h) ? fin(p.checkoutPct) : null) },
  { id: 'cotrain', label: 'Checkout-Trainer – Quote', unit: '%', decimals: 1, value: (h, p) => (h.mode === 'cotrain' ? fin(p.result) : null) },
  { id: 'atc', label: 'Around the Clock – Trefferquote', unit: '%', decimals: 1, value: (h, p) => (h.mode === 'atc' ? fin(p.hitRate) : null) },
  { id: 'cricket', label: 'Cricket – MPR', unit: '', decimals: 2, value: (h, p) => (h.mode === 'cricket' ? fin(p.mpr) : null) },
  { id: 'c121', label: '121 Checkout – höchstes Ziel', unit: '', decimals: 0, value: (h, p) => (h.mode === 'c121' && p.result > 0 ? fin(p.result) : null) },
  { id: 'bobs27', label: "Bob's 27 – Punkte", unit: '', decimals: 0, value: (h, p) => (h.mode === 'bobs27' ? fin(p.result) : null) },
  { id: 'halveit', label: 'Halve-It – Punkte', unit: '', decimals: 0, value: (h, p) => (h.mode === 'halveit' ? fin(p.result) : null) },
  { id: 'shanghai', label: 'Shanghai – Punkte', unit: '', decimals: 0, value: (h, p) => (h.mode === 'shanghai' ? fin(p.result) : null) },
  {
    id: 'highscore', label: 'Highscore – Ø je Aufnahme', unit: '', decimals: 1,
    value: (h, p) => (h.mode === 'highscore' && fin(p.result) != null ? +(p.result / (Number(h.hsRounds) > 0 ? Number(h.hsRounds) : 10)).toFixed(2) : null),
  },
];
const BY_ID = Object.fromEntries(METRICS.map((m) => [m.id, m]));
export const metricById = (id) => BY_ID[id] || null;

/** Zahl für die Anzeige (überall in der App mit Punkt), mit Einheit. */
export function fmtMetric(v, metric) {
  if (v == null || !Number.isFinite(v)) return '–';
  const s = v.toFixed(metric?.decimals ?? 1);
  return metric?.unit ? `${s} ${metric.unit}` : s;
}

/**
 * Werte eines Spielers für eine Kennzahl, älteste zuerst.
 * @param {any[]} history Verlauf (neueste zuerst, wie im PlayerStore)
 * @returns {{date:string, value:number, entry:any}[]}
 */
export function seriesFor(history, profileId, metricId) {
  const m = BY_ID[metricId];
  if (!m || !profileId) return [];
  const out = [];
  for (const h of history || []) {
    if (!h || !Array.isArray(h.players)) continue;
    const p = h.players.find((x) => x && x.profileId === profileId);
    if (!p) continue;
    const v = m.value(h, p);
    if (v == null) continue;
    const t = Date.parse(h.date);
    out.push({ date: h.date, t: Number.isFinite(t) ? t : 0, value: v, entry: h });
  }
  // stabil nach Datum sortieren (gleiches Datum: Reihenfolge im Verlauf umkehren = älteste zuerst)
  return out.map((x, i) => ({ ...x, i })).sort((a, b) => a.t - b.t || b.i - a.i).map(({ i, ...x }) => x);
}

/** Kennzahlen, für die der Spieler Werte hat – in fester Reihenfolge, mit Anzahl. */
export function availableMetrics(history, profileId) {
  return METRICS.map((m) => ({ metric: m, count: seriesFor(history, profileId, m.id).length })).filter((x) => x.count > 0);
}

/** Gleitender Schnitt über die letzten n Werte (am Anfang über die vorhandenen). */
export function movingAverage(values, n = 5) {
  const out = [];
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= n) sum -= values[i - n];
    out.push(sum / Math.min(i + 1, n));
  }
  return out;
}

/**
 * Erste gegen letzte Spiele. Bei weniger als 2n Spielen wird die Hälfte genommen (ohne Überschneidung).
 * @returns {null | {n:number, first:number, last:number, delta:number}}
 */
export function compareFirstLast(values, n = 10) {
  if (!values || values.length < 2) return null;
  const k = Math.min(n, Math.floor(values.length / 2));
  const avg = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  const first = avg(values.slice(0, k));
  const last = avg(values.slice(-k));
  return { n: k, first, last, delta: last - first };
}

/** „Schöne“ Achsenwerte (1, 2, 2,5, 5 × 10^k) für den Bereich lo–hi. */
export function niceTicks(lo, hi, count = 4) {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return { min: 0, max: 1, ticks: [0, 1] };
  if (hi - lo < 1e-9) { const pad = Math.abs(hi) > 0 ? Math.abs(hi) * 0.1 : 1; lo -= pad; hi += pad; }
  const raw = (hi - lo) / Math.max(1, count);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((f) => f * mag).find((s) => s >= raw) || 10 * mag;
  const min = Math.floor(lo / step) * step;
  const max = Math.ceil(hi / step) * step;
  const ticks = [];
  for (let v = min; v <= max + step / 2; v += step) ticks.push(+v.toFixed(10));
  return { min, max, ticks };
}

/** Nachkommastellen, mit denen jeder Achsenwert genau lesbar ist (0.25 nicht als „0.3“). */
export function tickDecimals(ticks) {
  for (let d = 0; d < 4; d++) if (ticks.every((v) => Math.abs(v - Number(v.toFixed(d))) < 1e-9)) return d;
  return 4;
}

/** Wertebereich: Quoten bleiben in 0–100, Punkte dürfen negativ sein (Bob's 27). */
export function yDomain(values, metric) {
  let lo = Math.min(...values), hi = Math.max(...values);
  const pad = (hi - lo) * 0.08 || Math.max(1, Math.abs(hi) * 0.1);
  lo -= pad; hi += pad;
  if (metric?.unit === '%') { lo = Math.max(0, lo); hi = Math.min(100, hi); }
  if (Math.min(...values) >= 0) lo = Math.max(0, lo);
  return niceTicks(lo, hi, 4);
}

// ---------------------------------------------------------------------------------------------------
// Diagramm (DOM)
// ---------------------------------------------------------------------------------------------------
const C = { series: '#27ae60', surface: '#181b22', grid: '#2c313c', text: '#eef1f6', muted: '#8c94a3' };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const dShort = (t) => new Date(t).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' });
const dLong = (t) => `${new Date(t).toLocaleDateString('de-DE')} ${new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}`;

/**
 * Liniendiagramm: Punkt je Spiel, Linie = gleitender Schnitt über 5. Fadenkreuz + Tooltip bei Zeigen/Tippen,
 * Pfeiltasten wenn fokussiert. Zeichnet bei Größenänderung neu.
 * @param {HTMLElement} box Container (wird geleert)
 * @param {{t:number,value:number,entry:any}[]} points älteste zuerst
 * @param {any} metric aus METRICS
 * @param {(entry:any)=>string} modeLabel Modusbeschreibung für den Tooltip
 */
export function renderProgressChart(box, points, metric, modeLabel = () => '') {
  box.__ro?.disconnect();
  box.classList.add('pg-chart');
  const values = points.map((p) => p.value);
  const avg = movingAverage(values, 5);
  const draw = () => {
    const W = Math.max(260, Math.round(box.clientWidth || 600));
    const narrow = W < 480;
    const H = narrow ? 230 : 240;
    const m = { l: 44, r: 14, t: 12, b: 26 };
    const pw = W - m.l - m.r, ph = H - m.t - m.b;
    const dom = yDomain(values, metric);
    const tickDec = tickDecimals(dom.ticks);
    const n = points.length;
    const X = (i) => m.l + (n === 1 ? pw / 2 : (i / (n - 1)) * pw);
    const Y = (v) => m.t + ph - ((v - dom.min) / (dom.max - dom.min || 1)) * ph;
    const grid = dom.ticks.map((v) => `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="${C.grid}" stroke-width="1"/>
      <text x="${m.l - 6}" y="${(Y(v) + 4).toFixed(1)}" text-anchor="end" fill="${C.muted}" font-size="11">${esc(fmtMetric(v, { ...metric, unit: '', decimals: tickDec }))}</text>`).join('');
    // höchstens 4 Datumsbeschriftungen, erste und letzte immer
    const xl = n === 1 ? [0] : [...new Set([0, Math.round((n - 1) / 3), Math.round((2 * (n - 1)) / 3), n - 1])].filter((i, k, a) => k === 0 || X(i) - X(a[k - 1]) > 64);
    const xlab = xl.map((i) => `<text x="${X(i).toFixed(1)}" y="${H - 8}" text-anchor="${n === 1 ? 'middle' : i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}" fill="${C.muted}" font-size="11">${esc(dShort(points[i].t))}</text>`).join('');
    const r = n > 150 ? 3.5 : 5; // Fläche ≥ 8 px Durchmesser (2-px-Ring zur Fläche hin) bis 150 Spiele, darüber kleiner, damit die Linie lesbar bleibt
    const dots = points.map((p, i) => `<circle cx="${X(i).toFixed(1)}" cy="${Y(p.value).toFixed(1)}" r="${r}" fill="${C.series}" fill-opacity="0.55" stroke="${C.surface}" stroke-width="2"/>`).join('');
    const line = n > 1 ? `<path d="${avg.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join('')}" fill="none" stroke="${C.series}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>` : '';
    box.innerHTML = `<svg class="pg-svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" tabindex="0"
        aria-label="${esc(`${metric.label}: ${n} Spiele, zuletzt ${fmtMetric(values[n - 1], metric)}`)}">
        ${grid}${dots}${line}
        <line class="pg-cross" x1="0" x2="0" y1="${m.t}" y2="${m.t + ph}" stroke="${C.muted}" stroke-width="1" visibility="hidden"/>
        <circle class="pg-focus" r="6" fill="${C.series}" stroke="${C.text}" stroke-width="2" visibility="hidden"/>
        ${xlab}
        <rect class="pg-hit" x="${m.l - 8}" y="0" width="${pw + 16}" height="${H}" fill="transparent"/>
      </svg><div class="pg-tip" hidden></div>`;
    const svg = box.querySelector('svg'), tip = box.querySelector('.pg-tip');
    const cross = svg.querySelector('.pg-cross'), focus = svg.querySelector('.pg-focus');
    let cur = -1;
    const show = (i) => {
      if (i < 0 || i >= n) return hide();
      cur = i;
      const x = X(i), y = Y(values[i]);
      cross.setAttribute('x1', x); cross.setAttribute('x2', x); cross.setAttribute('visibility', 'visible');
      focus.setAttribute('cx', x); focus.setAttribute('cy', y); focus.setAttribute('visibility', 'visible');
      tip.innerHTML = `<div class="pg-tip-date">${esc(narrow ? dShort(points[i].t) : dLong(points[i].t))} · Spiel ${i + 1}${narrow ? '/' : ' von '}${n}</div>
        <div><span class="pg-key dot"></span>Spiel: <b>${esc(fmtMetric(values[i], metric))}</b></div>
        ${n > 1 ? `<div><span class="pg-key line"></span>Schnitt (5): <b>${esc(fmtMetric(avg[i], metric))}</b></div>` : ''}
        <div class="pg-tip-mode">${esc(modeLabel(points[i].entry) || '')}</div>`;
      tip.hidden = false;
      // neben den Punkt (rechte Hälfte: links davon), damit er sichtbar bleibt
      const tw = tip.offsetWidth || 160, th = tip.offsetHeight || 60;
      // schmal (Handy): über bzw. unter den Punkt, je nachdem wo mehr Platz ist
      const left = narrow ? x - tw / 2 : x > W / 2 ? x - tw - 14 : x + 14;
      const top = narrow ? (y - th - 14 >= 0 ? y - th - 14 : y + 14) : y - th / 2;
      tip.style.left = `${Math.min(Math.max(0, left), Math.max(0, W - tw))}px`;
      tip.style.top = `${Math.min(Math.max(0, top), Math.max(0, H - th))}px`;
    };
    const hide = () => { cur = -1; tip.hidden = true; cross.setAttribute('visibility', 'hidden'); focus.setAttribute('visibility', 'hidden'); };
    const nearest = (clientX) => {
      const bx = svg.getBoundingClientRect();
      const x = (clientX - bx.left) * (W / (bx.width || W));
      return n === 1 ? 0 : Math.round(((Math.min(Math.max(x, m.l), m.l + pw) - m.l) / pw) * (n - 1));
    };
    svg.addEventListener('pointermove', (e) => show(nearest(e.clientX)));
    svg.addEventListener('pointerdown', (e) => show(nearest(e.clientX)));
    svg.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hide(); });
    svg.addEventListener('blur', hide);
    svg.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        show(cur < 0 ? n - 1 : Math.min(n - 1, Math.max(0, cur + (e.key === 'ArrowRight' ? 1 : -1))));
      } else if (e.key === 'Escape' && cur >= 0) { e.stopPropagation(); e.preventDefault(); hide(); }
    });
    box.__show = show; // für Tests
  };
  draw();
  if (typeof ResizeObserver === 'function') {
    let w = box.clientWidth;
    box.__ro = new ResizeObserver(() => { if (box.isConnected && Math.abs(box.clientWidth - w) > 8) { w = box.clientWidth; draw(); } });
    box.__ro.observe(box);
  }
}
