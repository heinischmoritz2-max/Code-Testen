// Spielerprofile, Gesamtstatistik und Spielverlauf (lokal auf dem Gerät gespeichert).

const MAX_HISTORY = 1000;
const MAX_THROWS = 4000; // Wurfpositionen je Spieler (für die Heatmap)
const EMPTY_STATS = {
  matches: 0, wins: 0, legsWon: 0, darts: 0, points: 0, s180: 0, s140: 0, s100: 0,
  highestCheckout: 0, checkouts: 0, dartsAtDouble: 0, first9Points: 0, first9Darts: 0, bestAverage: 0,
  x01Matches: 0, atcMatches: 0, atcWins: 0, atcDarts: 0, atcHits: 0, atcBestLeg: null,
  cricketMatches: 0, cricketWins: 0, cricketMarks: 0, cricketDarts: 0,
  training: {}, // je Trainings-/Partymodus: { matches, wins, best } (best = höchstes Ergebnis)
};

/** Namen der Trainings-/Partymodi (gleich wie in training.js – hier ohne Import, damit Profile eigenständig bleiben). */
const TRAINING_NAMES = { c121: '121 Checkout (höchstes Ziel)', bobs27: "Bob's 27", shanghai: 'Shanghai', halveit: 'Halve-It', highscore: 'Highscore', cotrain: 'Checkout-Trainer (beste Quote %)' };

const newId = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`);

export class PlayerStore {
  /** @param {{load:()=>any, save:(d:any)=>void}} storage */
  constructor(storage) {
    this.storage = storage;
    const d = storage?.load() || {};
    this.players = d.players || [];
    this.history = d.history || [];
  }

  persist() { this.storage?.save({ players: this.players, history: this.history }); }

  list() { return [...this.players].sort((a, b) => a.name.localeCompare(b.name, 'de')); }
  get(id) { return this.players.find((p) => p.id === id) || null; }

  validateName(name, exceptId) {
    const n = String(name || '').trim();
    if (!n) return 'Bitte einen Namen eingeben';
    if (n.length > 20) return 'Name ist zu lang (max. 20 Zeichen)';
    if (/^bot\b/i.test(n)) return '„Bot“ ist für Computergegner reserviert';
    if (this.players.some((p) => p.id !== exceptId && p.name.toLowerCase() === n.toLowerCase())) return 'Diesen Namen gibt es schon';
    return null;
  }

  create(name) {
    const err = this.validateName(name);
    if (err) throw new Error(err);
    const p = { id: newId(), name: String(name).trim(), createdAt: new Date().toISOString(), stats: { ...EMPTY_STATS } };
    this.players.push(p);
    this.persist();
    return p;
  }

  rename(id, name) {
    const p = this.get(id);
    if (!p) return false;
    const err = this.validateName(name, id);
    if (err) throw new Error(err);
    p.name = String(name).trim();
    this.persist();
    return true;
  }

  remove(id) {
    const before = this.players.length;
    this.players = this.players.filter((p) => p.id !== id);
    this.persist();
    return this.players.length < before;
  }

  /**
   * Abgeschlossenes Spiel übernehmen (einmal pro Spiel-ID).
   * @param {import('./game.js').X01Game} game
   * @param {{profileId?:string|null, bot?:number|null}[]} participants je Spielerplatz
   */
  recordMatch(game, participants = []) {
    const s = game.state;
    if (!s.finished || this.history.some((h) => h.id === game.config.id)) return false;
    const entry = {
      id: game.config.id,
      date: new Date().toISOString(),
      mode: game.config.mode || 'x01',
      atcHit: game.config.atcHit, atcBull: !!game.config.atcBull, atcJump: !!game.config.atcJump,
      cricketVariant: game.config.cricketVariant,
      coStart: game.config.coStart, bobsBull: game.config.bobsBull, shRounds: game.config.shRounds, hsRounds: game.config.hsRounds,
      ctRange: game.config.mode === 'cotrain' ? game.config.ctRange : undefined,
      ctRounds: game.config.mode === 'cotrain' ? game.config.ctRounds : undefined,
      ctVisits: game.config.mode === 'cotrain' ? game.config.ctVisits : undefined,
      startScore: game.config.startScore,
      outMode: game.config.outMode,
      legsToWin: game.config.legsToWin,
      setsToWin: (game.config.mode || 'x01') === 'x01' && game.config.setsToWin > 1 ? game.config.setsToWin : undefined,
      winner: s.winner,
      players: s.players.map((p, i) => {
        const st = game.playerStats(i);
        const part = participants[i] || {};
        return {
          name: p.name, profileId: part.profileId || null, bot: part.bot || null,
          legs: st.legs, sets: st.sets || null, average: st.average, first9: st.first9, darts: st.darts, s180: st.s180,
          highestCheckout: st.highestCheckout, checkoutPct: st.checkoutPct,
          hitRate: st.hitRate ?? null, bestLeg: st.bestLeg ?? null, mpr: st.mpr ?? null,
          result: st.result ?? null, successes: st.successes ?? null,
          attempts: Number.isFinite(st.attempts) ? st.attempts : null, dartsPerCheckout: st.dartsPerCheckout ?? null,
        };
      }),
    };
    this.history.unshift(entry);
    if (this.history.length > MAX_HISTORY) this.history.length = MAX_HISTORY;
    s.players.forEach((p, i) => {
      const prof = this.get(participants[i]?.profileId);
      if (!prof) return;
      const st = game.playerStats(i);
      const a = (prof.stats = { ...EMPTY_STATS, ...prof.stats });
      a.matches++;
      if (s.winner === i) a.wins++;
      if (TRAINING_NAMES[game.config.mode]) {
        // Trainings-/Partyspiele: nur Spiele, Siege und Bestwert – X01-Schnitte bleiben unberührt
        const t = (a.training = { ...(a.training || {}) });
        const m = (t[game.config.mode] = { matches: 0, wins: 0, best: null, ...(t[game.config.mode] || {}) });
        m.matches++;
        if (s.winner === i) m.wins++;
        if (Number.isFinite(st.result)) m.best = m.best == null ? st.result : Math.max(m.best, st.result);
        return;
      }
      if (game.config.mode === 'cricket') {
        a.cricketMatches++;
        if (s.winner === i) a.cricketWins++;
        a.cricketMarks += st.marks;
        a.cricketDarts += st.darts;
        return;
      }
      if (game.config.mode === 'atc') {
        // Around the Clock: eigene Kennzahlen, X01-Schnitte bleiben unberührt
        a.atcMatches++;
        if (s.winner === i) a.atcWins++;
        a.atcDarts += st.darts;
        a.atcHits += st.hits;
        if (st.bestLeg != null) a.atcBestLeg = a.atcBestLeg == null ? st.bestLeg : Math.min(a.atcBestLeg, st.bestLeg);
        return;
      }
      a.x01Matches++;
      a.legsWon += st.legs;
      a.darts += st.darts;
      a.points += st.points;
      a.s180 += st.s180; a.s140 += st.s140; a.s100 += st.s100;
      a.highestCheckout = Math.max(a.highestCheckout, st.highestCheckout);
      a.checkouts += st.checkouts;
      a.dartsAtDouble += st.dartsAtDouble;
      a.first9Points += st.first9Points; a.first9Darts += st.first9Darts;
      a.bestAverage = Math.max(a.bestAverage, st.average);
    });
    this.persist();
    return true;
  }

  /** Abgeleitete Kennzahlen eines Profils. */
  summary(id) {
    const p = this.get(id);
    if (!p) return null;
    const a = { ...EMPTY_STATS, ...p.stats };
    return {
      ...a,
      name: p.name,
      average: a.darts ? +((a.points / a.darts) * 3).toFixed(2) : 0,
      first9: a.first9Darts ? +((a.first9Points / a.first9Darts) * 3).toFixed(2) : 0,
      winRate: a.matches ? +((a.wins / a.matches) * 100).toFixed(0) : null,
      checkoutPct: a.dartsAtDouble ? +((a.checkouts / a.dartsAtDouble) * 100).toFixed(1) : null,
      atcHitRate: a.atcDarts ? +((a.atcHits / a.atcDarts) * 100).toFixed(1) : null,
      cricketMpr: a.cricketDarts ? +((a.cricketMarks / a.cricketDarts) * 3).toFixed(2) : null,
      throwCount: (p.throws || []).length,
      trainingLine: Object.entries(a.training || {}).filter(([k]) => TRAINING_NAMES[k])
        .map(([k, m]) => `${TRAINING_NAMES[k]}: ${m.matches} Spiele · ${m.wins} Siege · Bestwert ${m.best ?? '–'}`).join(' | '),
      recent: this.history.filter((h) => h.players.some((x) => x.profileId === id)).slice(0, 10),
    };
  }

  /**
   * Wurfpositionen eines Spiels übernehmen (für die Heatmap). Ersetzt die Einträge dieses Spiels,
   * damit Korrekturen und Rückgängig richtig ankommen – kann also nach jeder Aufnahme aufgerufen werden.
   * @param {string} matchId
   * @param {Record<string, {x:number,y:number,name:string,src?:string}[]>} byProfile
   */
  syncThrows(matchId, byProfile) {
    let changed = false;
    for (const [profileId, list] of Object.entries(byProfile)) {
      const p = this.get(profileId);
      if (!p) continue;
      const kept = (p.throws || []).filter((t) => t.m !== matchId);
      const add = list.map((t) => ({ m: matchId, x: +t.x.toFixed(1), y: +t.y.toFixed(1), n: t.name, s: t.src || 'manual' }));
      p.throws = [...kept, ...add].slice(-MAX_THROWS);
      changed = true;
    }
    if (changed) this.persist();
  }

  /** Wurfpositionen eines Profils (neueste zuletzt). */
  throws(id, limit = 0) {
    const t = this.get(id)?.throws || [];
    return limit ? t.slice(-limit) : t;
  }

  clearHistory() {
    this.history = [];
    this.persist();
  }
}
