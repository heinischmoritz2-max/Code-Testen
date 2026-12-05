// Kalibrierungs-Dialog: 4 Punkte auf dem Kamerabild auf die Doppelfelder 20, 6, 3 und 11 ziehen.

import { CALIBRATION_TARGETS, RADII, SEGMENTS } from './board.js';
import { computeHomography } from './homography.js';
import { checkCalibration, assessView } from './setupcheck.js';
import { makeMapping, hasLens, lensText } from './lens.js';
import { refineCalibration } from './calibrefine.js';
import { toGray } from './detector.js';

const DEFAULT_POINTS = [
  { x: 0.5, y: 0.15 }, { x: 0.78, y: 0.5 }, { x: 0.5, y: 0.85 }, { x: 0.22, y: 0.5 },
];
const COLORS = ['#ff4757', '#2ed573', '#1e90ff', '#ffa502'];

/**
 * @param {HTMLCanvasElement} snapshot Standbild der Kamera
 * @param {{x,y}[]|null} initial bisherige Kalibrierung
 * @param {object|null} [initialLens] bisherige Verzeichnung (Weitwinkel/Fischauge, js/lens.js)
 * @returns {Promise<{points:{x,y}[], lens:object|null}|null>}
 */
export function calibrate(snapshot, initial, initialLens = null) {
  return new Promise((resolve) => {
    const pts = (initial || DEFAULT_POINTS).map((p) => ({ ...p }));
    // Verzeichnung gilt nur für dasselbe Bildformat
    let lens = hasLens(initialLens) && Math.abs(initialLens.aspect - snapshot.width / snapshot.height) < 0.01 ? { ...initialLens } : null;
    const overlay = document.createElement('div');
    overlay.className = 'calib-overlay';
    overlay.innerHTML = `
      <div class="calib-head">
        <strong>Kamera kalibrieren</strong>
        <span>Ziehe jeden farbigen Punkt genau auf die Mitte des jeweiligen <b>Doppelfelds</b>.
        Danach „Feinabgleich“: Die App richtet die Ringe automatisch an den Kanten der Scheibe aus.
        Weitwinkel/Actioncam: Die Ringe passen erst nach dem Feinabgleich – er misst das Fischauge selbst.</span>
        <span class="calib-check" aria-live="polite"></span>
        <span class="calib-refine" aria-live="polite"></span>
      </div>
      <div class="calib-stage"><canvas></canvas></div>
      <div class="calib-legend">${CALIBRATION_TARGETS.map((t, i) => `<span><i style="background:${COLORS[i]}"></i>${t.hint}</span>`).join('')}</div>
      <div class="calib-actions">
        <button class="btn ghost" data-act="cancel">Abbrechen</button>
        <button class="btn ghost" data-act="rotate">Punkte drehen ⟳</button>
        <button class="btn" data-act="refine">Feinabgleich</button>
        <button class="btn primary" data-act="save">Speichern</button>
      </div>`;
    document.body.appendChild(overlay);
    const canvas = overlay.querySelector('canvas');
    const stage = overlay.querySelector('.calib-stage');
    const ctx = canvas.getContext('2d');
    let drag = -1;
    let dragStart = null;
    let loupe = null;

    const fit = () => {
      const maxW = stage.clientWidth;
      const maxH = stage.clientHeight;
      const ar = snapshot.width / snapshot.height;
      let w = maxW, h = maxW / ar;
      if (h > maxH) { h = maxH; w = h * ar; }
      const dpr = window.devicePixelRatio || 1;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      render();
    };

    const render = () => {
      const W = canvas.width, H = canvas.height;
      ctx.drawImage(snapshot, 0, 0, W, H);
      let map = null;
      try { map = makeMapping(pts, lens); } catch { /* degeneriert */ }
      if (map) {
        const proj = (x, y) => { const p = map.toImage({ x, y }); return [p.x * W, p.y * H]; };
        ctx.lineWidth = Math.max(1, W / 500);
        ctx.strokeStyle = 'rgba(0,255,255,0.85)';
        for (const r of [RADII.doubleOut, RADII.doubleIn, RADII.tripleOut, RADII.tripleIn, RADII.outerBull]) {
          ctx.beginPath();
          for (let a = 0; a <= 360; a += 4) {
            const rad = (a * Math.PI) / 180;
            const [x, y] = proj(Math.sin(rad) * r, -Math.cos(rad) * r);
            a ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
          }
          ctx.stroke();
        }
        ctx.beginPath();
        for (let i = 0; i < 20; i++) {
          const rad = ((i * 18 + 9) * Math.PI) / 180;
          // in Stücken – mit Fischauge-Korrektur sind die Drähte im Bild gebogen
          for (let k = 0; k <= 12; k++) {
            const r = RADII.outerBull + ((RADII.doubleOut - RADII.outerBull) * k) / 12;
            const [x, y] = proj(Math.sin(rad) * r, -Math.cos(rad) * r);
            k ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
          }
        }
        ctx.stroke();
        ctx.fillStyle = 'rgba(0,255,255,0.95)';
        ctx.font = `${Math.round(W / 40)}px system-ui`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        SEGMENTS.forEach((n, i) => {
          const rad = (i * 18 * Math.PI) / 180;
          const [x, y] = proj(Math.sin(rad) * 186, -Math.cos(rad) * 186);
          ctx.fillText(n, x, y);
        });
      }
      const hr = Math.max(8, W / 70);
      pts.forEach((p, i) => {
        ctx.beginPath();
        ctx.arc(p.x * W, p.y * H, hr, 0, Math.PI * 2);
        ctx.strokeStyle = COLORS[i];
        ctx.lineWidth = hr / 3;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(p.x * W, p.y * H, 2, 0, Math.PI * 2);
        ctx.fillStyle = COLORS[i];
        ctx.fill();
      });
      if (loupe !== null) drawLoupe(pts[loupe], W, H);
      showCheck();
    };

    // Aufstellungs-Check live: vertauschte Punkte, Blickwinkel, Auflösung
    const checkEl = overlay.querySelector('.calib-check');
    const showCheck = () => {
      const c = checkCalibration(pts);
      if (!c.ok) { checkEl.textContent = `⚠️ ${c.problems.join(' · ')}`; checkEl.className = 'calib-check bad'; return; }
      const v = assessView(pts, { w: snapshot.width, h: snapshot.height }, lens);
      if (!v) { checkEl.textContent = ''; return; }
      checkEl.textContent = `${v.rating === 'gut' ? '✓' : '⚠️'} ${v.text}${v.notes.length ? ` – ${v.notes.join('; ')}` : ''}`;
      checkEl.className = `calib-check ${v.rating === 'gut' ? 'good' : v.rating === 'ok' ? 'warn' : 'bad'}`;
    };

    // Lupe in der Ecke, damit der Finger den Punkt nicht verdeckt
    const drawLoupe = (p, W, H) => {
      const size = Math.min(W, H) * 0.35;
      const zoom = snapshot.width > 2500 ? 6 : 4; // 4K-Standbild: stärker vergrößern
      const sw = (size / zoom / W) * snapshot.width;
      const sh = (size / zoom / H) * snapshot.height;
      const sx = p.x * snapshot.width - sw / 2;
      const sy = p.y * snapshot.height - sh / 2;
      const ox = p.x > 0.5 ? 10 : W - size - 10;
      ctx.save();
      ctx.beginPath();
      ctx.rect(ox, 10, size, size);
      ctx.clip();
      ctx.drawImage(snapshot, sx, sy, sw, sh, ox, 10, size, size);
      ctx.restore();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.strokeRect(ox, 10, size, size);
      ctx.beginPath();
      ctx.moveTo(ox + size / 2, 10); ctx.lineTo(ox + size / 2, 10 + size);
      ctx.moveTo(ox, 10 + size / 2); ctx.lineTo(ox + size, 10 + size / 2);
      ctx.strokeStyle = COLORS[loupe];
      ctx.stroke();
    };

    const rel = (e) => {
      const r = canvas.getBoundingClientRect();
      return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
    };

    canvas.addEventListener('pointerdown', (e) => {
      const p = rel(e);
      const r = canvas.getBoundingClientRect();
      let best = -1, bd = Infinity;
      pts.forEach((q, i) => {
        const d = Math.hypot((q.x - p.x) * r.width, (q.y - p.y) * r.height);
        if (d < bd) { bd = d; best = i; }
      });
      if (bd > 80) return;
      drag = best;
      loupe = best;
      dragStart = { p, q: { ...pts[best] } };
      canvas.setPointerCapture(e.pointerId);
      render();
    });
    canvas.addEventListener('pointermove', (e) => {
      if (drag < 0) return;
      const p = rel(e);
      // relative Bewegung, gedämpft für Feinjustierung
      pts[drag].x = Math.min(1, Math.max(0, dragStart.q.x + (p.x - dragStart.p.x) * 0.6));
      pts[drag].y = Math.min(1, Math.max(0, dragStart.q.y + (p.y - dragStart.p.y) * 0.6));
      render();
    });
    const end = () => { drag = -1; loupe = null; render(); };
    canvas.addEventListener('pointerup', () => { if (drag >= 0) refined = false; end(); });
    canvas.addEventListener('pointercancel', end);

    // Automatischer Feinabgleich an den Ringen/Drähten (js/calibrefine.js)
    const refineEl = overlay.querySelector('.calib-refine');
    let refined = false, gray = null;
    const runRefine = (show) => {
      if (!checkCalibration(pts).ok) { if (show) { refineEl.textContent = 'Erst die Punkte richtig zuordnen'; refineEl.className = 'calib-refine bad'; } return false; }
      try {
        if (!gray) {
          const c = snapshot.getContext ? snapshot : null;
          const data = c.getContext('2d').getImageData(0, 0, snapshot.width, snapshot.height).data;
          gray = toGray(data, snapshot.width, snapshot.height);
        }
        const r = refineCalibration(gray, snapshot.width, snapshot.height, pts, { lens });
        if (r.ok) {
          r.points.forEach((p, i) => { pts[i].x = p.x; pts[i].y = p.y; });
          lens = r.lens;
          refined = true;
          refineEl.textContent = `✓ Feinabgleich: ${r.used} Kanten, Abweichung ${r.residualPx.toLocaleString('de-DE')} px, Punkte um bis zu ${r.shiftPx.toLocaleString('de-DE')} px korrigiert${lens ? ` · ${lensText(lens)} – Ringe und Drähte werden entzerrt` : ''}`;
          refineEl.className = 'calib-refine good';
        } else {
          refineEl.textContent = `Feinabgleich nicht möglich: ${r.reason}. Die Punkte von Hand bleiben.`;
          refineEl.className = 'calib-refine warn';
        }
        render();
        return r.ok;
      } catch (e) {
        refineEl.textContent = 'Feinabgleich nicht möglich (Bild nicht lesbar). Die Punkte von Hand bleiben.';
        refineEl.className = 'calib-refine warn';
        return false;
      }
    };

    const close = (result) => {
      window.removeEventListener('resize', fit);
      overlay.remove();
      resolve(result);
    };
    overlay.addEventListener('click', (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'cancel') close(null);
      if (act === 'save') {
        const c = checkCalibration(pts);
        // Spiegelverkehrt/verdreht ergibt falsche Zahlen – nur nach ausdrücklicher Bestätigung speichern
        if (!c.ok && !confirm(`${c.problems.join('\n')}\n\nTrotzdem speichern?`)) return;
        // noch nicht fein abgeglichen → jetzt automatisch (bei Fehlschlag bleiben die Punkte von Hand)
        if (!refined && c.ok) runRefine(false);
        try { computeHomography(pts, CALIBRATION_TARGETS); close({ points: pts.map((p) => ({ x: +p.x.toFixed(5), y: +p.y.toFixed(5) })), lens }); }
        catch { alert('Die Punkte liegen ungünstig – bitte neu setzen.'); }
      }
      if (act === 'rotate') { pts.push(pts.shift()); refined = false; render(); }
      if (act === 'refine') runRefine(true);
    });
    window.addEventListener('resize', fit);
    requestAnimationFrame(fit);
  });
}
