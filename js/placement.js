// Empfohlene Kamera-Aufstellung je Anzahl Kameras (1–6).
// Grundlage: Kamera-Simulator (sim/kamera-simulator.mjs, Ergebnisse in docs/KAMERA-PLATZIERUNG.md):
// virtuelle Spiele, 6000 Darts je Aufstellung, Kalibrierfehler 1,5 px je Punkt, gemittelt über 4 Drehungen.
// Richtungen: 0° = rechts, 90° = unten, 180° = links, 270° = oben (von vorne auf die Scheibe gesehen).
// 2, 3 und 4 Kameras: aus sim/fehlwurf.mjs – mit Werfer an der Oche (4 Positionen) und Fehlwürfen von 4 Spielstärken,
// 16.000 Darts; Trefferrisiko (Fehlwurf trifft eine Kamera) aus 400.000 Würfen.

export const PLACEMENT = {
  1: { az: [0], tilt: 45, result: { auto: 57.2, asked: 38.9, wrong: 0.08, missed: 3.9 },
    note: 'Funktioniert, aber mit Restrisiko: Ist die Spitze verdeckt und merkt die Erkennung das nicht, kann ein Dart falsch gezählt werden (≈ 1 von 1000). Ab 2 Kameras fängt die zweite das ab.' },
  2: { az: [180, 0], tilt: 35, result: { auto: 60.1, asked: 39.9, wrong: 0.02, missed: 0.03 },
    note: 'Links und rechts auf Bullhöhe – am besten und am einfachsten aufzubauen. Nicht über der Scheibe: Darts fliegen im Bogen, Fehlwürfe treffen dort öfter die Kamera. Nicht von vorne: dort steht der Werfer im Bild.',
    misses: { zero: 84.2, wrong: 0 },
    risk: { per10k: 3.1, beginner: 8.2, safer: { text: 'Schräger aufgestellt (≈ 45°, Kamera etwas weiter zur Seite)', per10k: 1.0, auto: 58.0 } },
    alternative: { az: [135, 45], tilt: 35, result: { auto: 58.2, asked: 41.7, wrong: 0.02, missed: 0.1 },
      risk: { per10k: 0.8, beginner: 2.5 },
      label: 'Viele Anfänger am Board? Beide Kameras unten links und unten rechts – kaum schlechter, aber viel seltener von Fehlwürfen getroffen.' } },
  3: { az: [150, 90, 30], tilt: 35, result: { auto: 63.4, asked: 36.6, wrong: 0, missed: 0 },
    note: 'Unterer Halbkreis: unten links, direkt unter der Scheibe, unten rechts. Keine Kamera über der Scheibe – dort treffen Fehlwürfe am häufigsten (Darts fliegen im Bogen). Bestes Verhältnis aus Aufwand und Sicherheit.',
    misses: { zero: 84.2, wrong: 0 },
    risk: { per10k: 1.8, beginner: 5.1, safer: { text: 'Mit ≈ 45° Blickwinkel (Kameras etwas näher an die Wand und weiter nach außen)', per10k: 0.7, auto: 61.6 } },
    alternative: { az: [180, 0, 90], tilt: 35, result: { auto: 64.0, asked: 36.0, wrong: 0, missed: 0 },
      risk: { per10k: 3.6, beginner: 9.7 },
      label: 'Schon 2 Kameras links und rechts aufgebaut? Einfach eine dritte direkt unter die Scheibe stellen – genauso gut, aber etwas öfter von Fehlwürfen getroffen.' } },
  4: { az: [160, 110, 70, 20], tilt: 35, result: { auto: 65.7, asked: 34.3, wrong: 0, missed: 0 },
    names: ['links, etwas tiefer', 'unten, leicht links', 'unten, leicht rechts', 'rechts, etwas tiefer'],
    note: 'Unterer Halbkreis: alle vier Kameras auf oder unter Bullhöhe. Eine Kamera mit Störung wird von den anderen drei überstimmt. Keine Kamera über der Scheibe – dort treffen Fehlwürfe am häufigsten.',
    misses: { zero: 85.1, wrong: 0 },
    risk: { per10k: 2.5, beginner: 6.6, safer: { text: 'Mit ≈ 45° Blickwinkel (Kameras etwas näher an die Wand und weiter nach außen)', per10k: 0.9, auto: 63.8 } },
    alternative: { az: [180, 0, 135, 45], tilt: 35, result: { auto: 66.2, asked: 33.8, wrong: 0, missed: 0 },
      risk: { per10k: 3.9, beginner: 10.7 },
      label: 'Schon 2 Kameras links und rechts aufgebaut? Zwei weitere unten links und unten rechts dazu – genauso gut, aber etwas öfter von Fehlwürfen getroffen.' } },
  5: { az: [270, 342, 54, 126, 198], tilt: 35, result: { auto: 66.5, asked: 33.5, wrong: 0, missed: 0 },
    note: 'Alle 72°. Gegenüber 4 Kameras nur noch wenig besser.' },
  6: { az: [270, 330, 30, 90, 150, 210], tilt: 35, result: { auto: 67.5, asked: 32.6, wrong: 0, missed: 0 },
    note: 'Alle 60°. Kaum besser als 5 – lohnt sich nur, wenn die Geräte ohnehin da sind.' },
};

// Abstand bei 62° Bildwinkel (iPhone/iPad, 1×): so nah, dass die ganze Scheibe gerade ins Bild passt
// (Schlüssel = Blickwinkel), oder fester Abstand (Schlüssel = „Winkel@Abstand in cm“). Werte aus dem Simulator.
const GEOMETRY = {
  35: { distance: 65, lateral: 37, front: 53 },
  45: { distance: 65, lateral: 46, front: 46 },
  55: { distance: 66, lateral: 54, front: 38 },
  '35@80': { distance: 80, lateral: 46, front: 66 },
  '45@80': { distance: 80, lateral: 57, front: 57 },
};
const geometry = (tilt, dist) => GEOMETRY[dist ? `${tilt}@${dist}` : tilt] || GEOMETRY[tilt] || GEOMETRY[35];

const DIR_NAMES = [[0, 'rechts'], [45, 'unten rechts'], [90, 'unten'], [135, 'unten links'], [180, 'links'], [225, 'oben links'], [270, 'oben'], [315, 'oben rechts']];
export function directionName(az) {
  const a = ((az % 360) + 360) % 360;
  let best = DIR_NAMES[0], bd = 999;
  for (const d of [...DIR_NAMES, [360, 'rechts']]) { const diff = Math.abs(a - d[0]); if (diff < bd) { bd = diff; best = d; } }
  return best[1];
}

/** Lesbare Positionen (cm relativ zum Bull) für Richtungen az bei Blickwinkel tilt. */
function positions(azList, tilt, dist, names = []) {
  const g = geometry(tilt, dist);
  return azList.map((az, i) => {
    const r = (az * Math.PI) / 180;
    const right = Math.round(Math.cos(r) * g.lateral), down = Math.round(Math.sin(r) * g.lateral);
    const parts = [];
    if (Math.abs(right) >= 5) parts.push(`${Math.abs(right)} cm ${right > 0 ? 'rechts' : 'links'}`);
    if (Math.abs(down) >= 5) parts.push(`${Math.abs(down)} cm ${down > 0 ? 'unter' : 'über'} dem Bull`);
    else parts.push('auf Bullhöhe');
    return { no: i + 1, az, where: names[i] || directionName(az), position: `${parts.join(', ')}, ${g.front} cm vor der Scheibe` };
  });
}

/** Empfehlung für n Kameras (1–6) mit lesbaren Positionen (und ggf. Alternative + Trefferrisiko). */
export function placementFor(n) {
  const k = Math.min(6, Math.max(1, Math.round(n) || 1));
  const p = PLACEMENT[k];
  const g = geometry(p.tilt, p.dist);
  const out = { n: k, tilt: p.tilt, dist: p.dist || 0, distance: g.distance, cams: positions(p.az, p.tilt, p.dist, p.names), result: p.result, note: p.note };
  if (p.misses) out.misses = p.misses;
  if (p.risk) out.risk = p.risk;
  if (p.alternative) {
    const a = p.alternative;
    out.alternative = { ...a, dist: a.dist || 0, distance: geometry(a.tilt, a.dist).distance, cams: positions(a.az, a.tilt, a.dist, a.names) };
  }
  return out;
}

/** Frontansicht als SVG: Scheibe in der Mitte, Kameras mit Nummer und Blickrichtung. */
export function placementSvg(n) {
  const { cams, alternative } = placementFor(n);
  const C = 110, R = 88, board = 46;
  const ring = (r, fill) => `<circle cx="${C}" cy="${C}" r="${r}" fill="${fill}"/>`;
  let s = `<svg viewBox="0 0 220 220" width="220" height="220" role="img" aria-label="Kamera-Aufstellung, Ansicht von vorne">`;
  s += ring(board + 8, '#2b2b33') + ring(board, '#1b1b1b') + ring(board * 0.63, '#e9dfc4') + ring(board * 0.58, '#1b1b1b') + ring(board * 0.1, '#1e8f4e') + ring(board * 0.04, '#d0312d');
  // „20“ markiert oben (innerhalb der Scheibe, damit keine Kameralinie darüber läuft)
  s += `<text x="${C}" y="${(C - board * 0.72).toFixed(1)}" fill="#e9dfc4" font-size="10" font-weight="700" text-anchor="middle">20</text>`;
  for (const c of cams) {
    const r = (c.az * Math.PI) / 180;
    const x = C + Math.cos(r) * R, y = C + Math.sin(r) * R;
    const ex = C + Math.cos(r) * (board + 12), ey = C + Math.sin(r) * (board + 12);
    s += `<line x1="${x.toFixed(1)}" y1="${y.toFixed(1)}" x2="${ex.toFixed(1)}" y2="${ey.toFixed(1)}" stroke="#48dbfb" stroke-width="2" stroke-dasharray="4 3"/>`;
    s += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="13" fill="#48dbfb"/><text x="${x.toFixed(1)}" y="${(y + 4.5).toFixed(1)}" font-size="13" font-weight="700" text-anchor="middle" fill="#0b1220">${c.no}</text>`;
  }
  // Alternative (falls vorhanden): gestrichelte Ringe mit „A“
  for (const c of alternative?.cams || []) {
    const r = (c.az * Math.PI) / 180;
    const x = C + Math.cos(r) * R, y = C + Math.sin(r) * R;
    s += `<circle class="alt" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="11" fill="none" stroke="#feca57" stroke-width="2" stroke-dasharray="3 2"/><text x="${x.toFixed(1)}" y="${(y + 4).toFixed(1)}" font-size="11" font-weight="700" text-anchor="middle" fill="#feca57">A</text>`;
  }
  return s + '</svg>';
}
