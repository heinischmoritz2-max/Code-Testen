// Schnitt-Rechner: 3-Dart-Schnitt live aus dem laufenden Spiel und freie Rechenhilfen.
// Reine Funktionen ohne DOM – dadurch in Node testbar.

/** 3-Dart-Schnitt aus Punkten und Darts (0 Darts → null). */
export function threeDartAvg(points, darts) {
  return darts > 0 ? (points / darts) * 3 : null;
}

/** Benötigte Darts, um eine Punktzahl bei einem 3-Dart-Schnitt zu werfen (ohne Checkout-Probleme). */
export function dartsNeeded(points, avg) {
  return avg > 0 ? Math.ceil((points / avg) * 3) : null;
}

/**
 * Schnitt-Kennzahlen eines Spielers im laufenden Spiel (inklusive der laufenden Aufnahme).
 * @param {import('./game.js').X01Game} game
 * @param {number} i Spielerindex
 */
export function liveAverages(game, i) {
  const s = game.state;
  const p = s.players[i];
  const turns = s.turns.filter((t) => t.player === i).map((t) => ({ leg: t.leg, points: t.score, darts: t.dartsUsed ?? 3 }));
  // laufende, noch nicht verbuchte Aufnahme mitzählen – ohne nicht erkannte Darts und ohne die danach
  // zurückgestellten (ihre Punkte stehen noch nicht fest)
  const t = s.turn;
  if (t && t.player === i && !t.recorded) {
    const darts = t.dartsUsed ?? t.darts.filter((d) => !d.unknown && !d.deferred).length;
    if (darts > 0) turns.push({ leg: s.legNo, points: t.bust ? 0 : t.startScore - p.score, darts, running: true });
  }
  const sum = (list) => list.reduce((a, x) => ({ points: a.points + x.points, darts: a.darts + x.darts }), { points: 0, darts: 0 });
  const all = sum(turns);
  const legTurns = turns.filter((x) => x.leg === s.legNo);
  const leg = sum(legTurns);
  const done = turns.filter((x) => !x.running);
  const last5 = sum(done.slice(-5));
  // First 9: die ersten drei Aufnahmen jedes Legs
  const byLeg = new Map();
  for (const x of turns) { const l = byLeg.get(x.leg) || []; l.push(x); byLeg.set(x.leg, l); }
  const f9 = sum([...byLeg.values()].flatMap((l) => l.slice(0, 3)));
  const legAvg = threeDartAvg(leg.points, leg.darts);
  const matchAvg = threeDartAvg(all.points, all.darts);
  // Prognose: Aufnahmen bis 0 beim aktuellen Leg-Schnitt (sonst Spiel-Schnitt) – nur ein Richtwert
  const basis = legAvg || matchAvg;
  const rest = p.score;
  const projectedTurns = basis && rest > 0 ? Math.ceil(rest / basis) : null;
  return {
    match: matchAvg,
    leg: legAvg,
    first9: threeDartAvg(f9.points, f9.darts),
    last5: threeDartAvg(last5.points, last5.darts),
    perDart: all.darts ? all.points / all.darts : null,
    darts: all.darts,
    points: all.points,
    legDarts: leg.darts,
    legPoints: leg.points,
    rest,
    projectedTurns,
    best: p.best,
  };
}

/** Zahl für die Anzeige: immer eine Nachkommastelle mit Punkt (z. B. 100.5), „–“ wenn nicht berechenbar. */
export function fmtAvg(v) {
  if (v == null || !Number.isFinite(Number(v))) return '–';
  return Number(v).toFixed(1);
}

/** Quote für die Anzeige: „33.3 %“, „–“ wenn nicht berechenbar. */
export function fmtPct(v) {
  const s = fmtAvg(v);
  return s === '–' ? s : `${s} %`;
}

const STAT_PCT = new Set(['checkoutPct', 'hitRate', 'successRate']);
const STAT_AVG = new Set(['average', 'first9', 'bestAverage', 'dartsPerTarget', 'perTurn', 'dartsPerCheckout']);

/** Kennzahl einer Spielstatistik (Schlüssel aus playerStats): Schnitte und Quoten mit einer Nachkommastelle, MPR mit zwei. */
export function fmtStat(key, v) {
  if (v == null || v === '') return '–';
  if (key === 'mpr') return Number(v).toFixed(2);
  return STAT_PCT.has(key) ? fmtPct(v) : STAT_AVG.has(key) ? fmtAvg(v) : String(v);
}

/**
 * Zahl für die Sprachausgabe: deutsch mit Komma („60,6“ → „sechzig Komma sechs“), englisch mit Punkt.
 * Ganze Zahlen ohne Nachkommastelle („100“). Die Anzeige bleibt immer mit Punkt (fmtAvg).
 */
export function speakAvg(v, lang = 'de') {
  const s = fmtAvg(v).replace(/\.0$/, '');
  return lang === 'de' ? s.replace('.', ',') : s;
}
