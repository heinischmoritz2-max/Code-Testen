// Vom Spielstand zum einheitlichen Ereignis: gewertete Aufnahme (turn_completed) samt ihren Würfen, und der Spielstand
// für den Abgleich. Reine Funktionen – dieselben für die App und die Tests.

/** Einheitliches Wurf-Ereignis für alle Ziele (Felder: docs/API.md). Nicht erkannte Darts haben keinen Wert. */
export function throwEvent(d, ids) {
  const known = !d.unknown;
  return {
    ...ids,
    segment: known ? d.name : null, baseValue: known ? d.number : null, multiplier: known ? d.multiplier : null, score: known ? d.score : null,
    boardCoordinates: d.point ? { x: +d.point.x.toFixed(1), y: +d.point.y.toFixed(1) } : null,
    confidence: Number.isFinite(d.confidence) ? d.confidence : null,
    source: d.source || 'manual',
    status: d.unknown ? 'unconfirmed' : d.corrected ? 'corrected' : d.confirmed ? 'confirmed' : d.source === 'camera' ? 'detected' : 'entered',
    bounceOut: known && !!d.bounceOut, // Abpraller, vom Spieler bestätigt
  };
}

/**
 * Inhalt von turn_completed. sum = Zusammenfassung des Spiels (game.summary()) mit der gewerteten Aufnahme;
 * detect = „Nur Erkennung“ (kein eigener Spielstand); dartKey(turnId, dart, i) = feste Kennung eines Darts.
 */
export function turnPayload(sum, { detect = false, dartKey = (k, d, i) => d.rid || `${k}:${i}` } = {}) {
  const t = sum.turn;
  const turnId = `${sum.matchId}:${t.seq}`;
  return {
    turnId, matchId: sum.matchId,
    player: detect ? null : { id: t.player, name: sum.players[t.player]?.name },
    score: t.score, bust: !!t.bust, checkout: !!t.checkout, darts: t.darts.map((d) => d.name), total: t.total ?? null,
    remaining: detect ? null : sum.players[t.player]?.score, leg: sum.legNo, set: sum.setNo || 1,
    mode: detect ? null : sum.config.mode || 'x01', startScore: t.startScore ?? null,
    scores: sum.players.map((p) => p.score), // Stand aller Spieler nach dieser Aufnahme
    dartsUsed: t.checkout || t.bust ? t.dartsUsed ?? t.darts.length : 3, atDouble: t.checkout ? t.atDouble ?? null : null,
    throws: t.darts.map((d, i) => throwEvent(d, { throwId: dartKey(turnId, d, i), turnId, gameId: sum.matchId, playerId: detect ? null : t.player, throwNumber: i + 1 })),
  };
}

/** Spielstand für den Abgleich mit einem Empfänger. */
export function matchState(game) {
  const s = game.summary();
  return {
    matchId: s.matchId, mode: game.config.mode || 'x01', startScore: game.config.startScore, leg: s.legNo, legOver: s.legOver, finished: s.finished,
    current: s.current, inTurn: s.turn.darts.length > 0 || s.turn.total != null,
    players: s.players.map((p) => ({ name: p.name, score: p.score, ...(p.external ? { external: true } : {}) })),
  };
}

/** Aktionen ohne die laufende Aufnahme – bis zum letzten „Weiter“, Leg des Gegners oder übernommenen Stand. */
export const settledActions = (actions) => actions.slice(0, actions.findLastIndex((a) => ['next', 'extleg', 'adjust'].includes(a.type)) + 1);
