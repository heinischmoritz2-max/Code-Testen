// Bot-Gegner: zielt wie ein Spieler auf ein Feld; der Treffer streut normalverteilt um das Ziel.
// Die Streuung (Sigma in mm) je Stufe ist per Simulation auf den angegebenen 3-Dart-Average kalibriert
// (Average = 501 × 3 / Darts pro Leg, Double Out; siehe test/bot.test.js). Der Bot nutzt dieselbe Spiellogik wie ein Mensch.

import { scoreAt, centerOf, seg, parseSegment } from './board.js';
import { checkoutRoute } from './game.js';

export const BOT_LEVELS = [
  { id: 1, name: 'Anfänger', sigma: 28.4, average: 30 },
  { id: 2, name: 'Hobby', sigma: 17.6, average: 45 },
  { id: 3, name: 'Fortgeschritten', sigma: 12.9, average: 60 },
  { id: 4, name: 'Vereinsspieler', sigma: 10, average: 75 },
  { id: 5, name: 'Stark', sigma: 7.7, average: 90 },
  { id: 6, name: 'Profi', sigma: 5.9, average: 105 },
];

export const botLevel = (id) => BOT_LEVELS.find((l) => l.id === Number(id)) || BOT_LEVELS[2];
export const botName = (id) => `Bot (${botLevel(id).name})`;

/** Kleiner, reproduzierbarer Zufallsgenerator (für Tests). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gauss(rng) {
  let u = 0;
  while (u === 0) u = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}

/** Zielpunkt (mm) eines Feldes – bei Singles der große äußere Bereich, bei 25 der Ring. */
export function aimPoint(segment) {
  if (segment.number === 25) return { x: 0, y: segment.multiplier === 2 ? 0 : -11 };
  return centerOf(segment.number, segment.multiplier);
}

/**
 * Wohin zielt der Bot?
 * @param {number} score Rest
 * @param {number} dartsLeft verbleibende Darts dieser Aufnahme
 * @param {{outMode:string, needsDouble?:boolean}} o needsDouble = Double-In noch nicht geöffnet
 */
export function chooseTarget(score, dartsLeft, { outMode = 'double', needsDouble = false } = {}) {
  if (needsDouble) return seg(20, 2);
  const route = checkoutRoute(score, dartsLeft, outMode);
  if (route) return parseSegment(route[0]);
  const minRest = outMode === 'single' ? 1 : 2;
  // Punkten: T20, solange danach noch ein sinnvoller Rest bleibt
  if (score - 60 >= minRest && score > 60 + 40) return seg(20, 3);
  // Stellen: Single so wählen, dass ein Lieblingsdoppel übrig bleibt
  for (const d of [40, 32, 36, 24, 20, 16, 8, 4, 2]) {
    const s = score - d;
    if (s >= 1 && s <= 20) return seg(s, 1);
  }
  if (score - 60 >= minRest) return seg(20, 3);
  if (score - 57 >= minRest) return seg(19, 3);
  return score > 20 ? seg(20, 1) : seg(Math.max(1, Math.floor(score / 2)), 1);
}

/** Ein Wurf auf ein Ziel: Treffer = Ziel + normalverteilte Streuung. */
export function throwAt(target, sigma, rng = Math.random) {
  const a = aimPoint(target);
  const point = { x: a.x + gauss(rng) * sigma, y: a.y + gauss(rng) * sigma };
  return { point, segment: scoreAt(point.x, point.y), target };
}

/** Wurf beim Ausbullen: auf die Mitte. */
export function bullThrow(sigma, rng = Math.random) {
  return throwAt(seg(25, 2), sigma, rng);
}

/**
 * Plant den nächsten Dart des Bots im laufenden Spiel.
 * @param {import('./game.js').X01Game} game
 */
export function botDart(game, levelId, rng = Math.random) {
  const st = game.state;
  if (game.config.mode === 'cricket') {
    // Cricket: zuerst eigene offene Felder von oben schließen (Triple), danach auf Felder punkten,
    // die ein Gegner noch offen hat. Bull: auf die Mitte.
    const i = st.current;
    const open = game.openNumbers(i);
    let n = open[0];
    if (n === undefined) {
      n = [20, 19, 18, 17, 16, 15, 25].find((x) => st.players.some((q, k) => k !== i && q.marks[x] < 3)) ?? 20;
    }
    return throwAt(n === 25 ? seg(25, 2) : seg(n, 3), botLevel(levelId).sigma, rng);
  }
  if (game.config.mode === 'atc') {
    // Around the Clock: auf das aktuelle Ziel – Single in die große Fläche, sonst Double/Triple
    const t = game.targetOf();
    const hit = game.config.atcHit;
    let target;
    if (t === 25) target = seg(25, 2);
    else target = seg(t, hit === 'double' ? 2 : hit === 'triple' ? 3 : 1);
    return throwAt(target, botLevel(levelId).sigma, rng);
  }
  // Weitere Spielmodi (Shanghai, Halve-It, Bob's 27, Highscore) sagen selbst, wohin gezielt wird;
  // 121 Checkout nutzt die X01-Logik unten (Rest auschecken).
  if (typeof game.botAim === 'function') return throwAt(game.botAim(), botLevel(levelId).sigma, rng);
  const p = st.players[st.current];
  const target = chooseTarget(p.score, 3 - st.turn.darts.length, { outMode: game.config.outMode, needsDouble: !p.opened });
  return throwAt(target, botLevel(levelId).sigma, rng);
}
