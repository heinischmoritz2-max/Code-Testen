// Aufruf: node test/e2e/spielerwechsel-zufall.cjs [erste Startzahl] [letzte] [Ereignisse je Lauf]       (App unter http://localhost:8080)
//
// Spielerwechsel im manuellen Dartmodus mit wahllosen Eingaben: Darts (Tasten, Scheibe, Schnittstelle), Summen, „Weiter“,
// „Rückgängig“, Korrekturen, Ansicht verlassen, neues Spiel, Pausen. Daneben rechnet ein eigenes kleines Modell mit, das vom
// Programm nichts benutzt. Nach jedem Ereignis müssen beide übereinstimmen: wer dran ist, Darts, Rest, Übergang, Name, Sperre.
// Die Uhr ist gestellt (Playwright clock): Zeiten sind exakt und hängen nicht vom Tempo des Rechners ab.
const { chromium } = require('playwright');
const { ok, ende, fehlerVon } = require('./pruefer.cjs')();
const BASE = process.env.BASE || 'http://localhost:8080';
const [VON = 1, BIS = 10, ANZAHL = 200] = process.argv.slice(2).map(Number).filter(Number.isFinite);
const START = Date.UTC(2027, 0, 1);

/** Spielregeln und erwartetes Verhalten, unabhängig vom Programm: X01, Doppel zum Schluss, ein Leg. */
class Modell {
  constructor(namen, startwert, dauer) {
    Object.assign(this, { namen, dauer, rest: namen.map(() => startwert), dran: 0, darts: [], summe: null, verlauf: [], letztesWeiter: null });
    this.phase = 'offen'; // offen · wechsel (gesperrt bis this.bis) · halt (volle Aufnahme nach „Rückgängig“) · ende
  }
  get punkte() { return this.summe ?? this.darts.reduce((s, d) => s + d.n * d.m, 0); }
  get leer() { return !this.darts.length && this.summe === null; }
  /** @returns {'offen'|'voll'|'bust'|'aus'} */
  get aufnahme() {
    const r = this.rest[this.dran];
    if (this.summe !== null) return r === this.summe ? 'aus' : 'voll';
    let geworfen = 0;
    for (const d of this.darts) {
      geworfen += d.n * d.m;
      if (geworfen === r && d.m === 2) return 'aus';
      if (r - geworfen < 2) return 'bust';
    }
    return this.darts.length === 3 ? 'voll' : 'offen';
  }
  get anzeige() { return this.rest.map((r, i) => (i === this.dran && this.aufnahme !== 'bust' ? r - this.punkte : r)); }
  get nächster() { return (this.dran + 1) % this.namen.length; }

  wechsel(t) { this.phase = 'wechsel'; this.bis = t + this.dauer; }
  /** @param {{dart?:{n,m}, summe?:number, vonHand:boolean}} e  Bei „halt“ stößt eine Eingabe von Hand nur den Wechsel an. */
  eingabe({ dart, summe, vonHand }, t) {
    if (this.phase === 'halt' && vonHand) return this.wechsel(t);
    if (this.phase !== 'offen') return;
    if (dart) this.darts = [...this.darts, dart]; else this.summe = summe;
    if (this.aufnahme === 'aus') this.phase = 'ende'; else if (this.aufnahme !== 'offen') this.wechsel(t);
  }
  weiter(t, vonSelbst = false) {
    if (!vonSelbst) {
      if (this.phase === 'wechsel') return;
      const w = this.letztesWeiter; // doppeltes „Weiter“ auf eine leere Aufnahme überspringt niemanden
      if (this.leer && w && t - w.t < (w.vonSelbst ? 4000 : 1500)) return;
    }
    this.verlauf.push({ dran: this.dran, darts: this.darts, summe: this.summe, rest: this.rest });
    Object.assign(this, { rest: this.anzeige, dran: this.nächster, darts: [], summe: null, phase: 'offen', letztesWeiter: { t, vonSelbst } });
  }
  zurück() {
    if (this.summe !== null) this.summe = null;
    else if (this.darts.length) this.darts = this.darts.slice(0, -1);
    else if (this.verlauf.length) Object.assign(this, this.verlauf.pop());
    this.phase = this.aufnahme === 'offen' ? 'offen' : 'halt';
  }
  korrigiere(i, dart) { if (this.phase !== 'wechsel') this.darts = this.darts.map((d, j) => (j === i ? dart : d)); }
}

(async () => {
  const b = await chromium.launch(); const errs = []; const gezählt = {};
  for (let startzahl = VON; startzahl <= BIS; startzahl++) {
    let z = startzahl * 7919 + 17;
    const zufall = (n) => { z = (z * 1103515245 + 12345) % 2147483648; return Math.floor((z / 2147483648) * n); };
    const wahl = (liste) => liste[zufall(liste.length)];
    const ruhig = startzahl % 5 === 0;
    const ctx = await b.newContext({ reducedMotion: ruhig ? 'reduce' : 'no-preference', viewport: startzahl % 2 ? { width: 1180, height: 820 } : { width: 390, height: 844 } });
    const p = await ctx.newPage(); fehlerVon(p, errs);
    await p.clock.install({ time: START });
    await p.addInitScript(() => { localStorage.setItem('dartcam.settings', JSON.stringify({ speech: false, commitDelay: true, commitSeconds: 2 })); localStorage.setItem('dartcam.playMode', '"manual"'); });
    await p.goto(`${BASE}/#master`); await p.waitForFunction(() => window.dartcam?.master?.inited);
    await p.clock.pauseAt(START + 60000);
    let t = 0, M; const zuletzt = [];
    const befehl = (cmd) => p.evaluate((c) => window.dartcam.master.onApiCommand(c, 'test'), cmd);
    const knopf = (sel) => p.evaluate((q) => document.querySelector(q).click(), sel);
    const neuesSpiel = async () => {
      const namen = Array.from({ length: 2 + zufall(4) }, (_, i) => `Spieler ${i + 1}-${zufall(1000)}`), startwert = wahl([101, 101, 170, 301, 501]);
      M = new Modell(namen, startwert, ruhig ? 600 : 950);
      await p.evaluate(([n, startScore]) => window.dartcam.master.startMatch({ mode: 'x01', startScore, outMode: 'double', inMode: 'single', legsToWin: 1, setsToWin: 1 }, n.map((name) => ({ name })), 'order'), [namen, startwert]);
    };
    const warte = async (ms) => {
      const ziel = t + ms;
      if (M.phase === 'wechsel' && M.bis <= ziel) { await p.clock.runFor(M.bis - t); t = M.bis; M.weiter(t, true); }
      await p.clock.runFor(ziel - t); t = ziel;
    };

    /** Jedes Ereignis: tun, dem Modell melden, Namen zurückgeben. null = passt gerade nicht. */
    const EREIGNISSE = {
      async dart() {
        const r = M.anzeige[M.dran], ziel = r > 60 ? null : r > 40 ? { n: r - 40, m: 1 } : r % 2 ? { n: 1, m: 1 } : { n: r / 2, m: 2 }; // sonst gäbe es kaum ein Finish
        const n = zufall(12) ? 1 + zufall(20) : 0, dart = ziel && zufall(4) ? ziel : { n, m: n ? 1 + zufall(3) : 0 }, weg = wahl(['Taste', 'Taste', 'Scheibe', 'Schnittstelle']);
        if (weg === 'Schnittstelle') await befehl({ cmd: 'dart', number: dart.n, multiplier: dart.m });
        else if (weg === 'Scheibe') await p.evaluate((d) => window.dartcam.master.manualDart({ number: d.n, multiplier: d.m, score: d.n * d.m, name: '' }, { x: 1, y: 1 }), dart);
        else await p.evaluate((tasten) => tasten.forEach((k) => { const el = document.querySelector(`#dart-pad [data-key="${k}"]`); el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); el.click(); }), [...['', '', 'D', 'T'][dart.m], String(dart.n)]);
        const name = `Dart bei „${M.phase}“`; M.eingabe({ dart, vonHand: weg !== 'Schnittstelle' }, t); return name;
      },
      async summe() {
        const summe = wahl([26, 41, 45, 60, 81, 100, 140, 180]);
        if (M.phase === 'offen' && (M.darts.length || M.rest[M.dran] - summe < 2)) return null;
        await p.evaluate((s) => window.dartcam.master.enterTotal(s), summe);
        const name = `Summe bei „${M.phase}“`; M.eingabe({ summe, vonHand: true }, t); return name;
      },
      async zurück() { // manchmal mehrmals, damit es auch über den Spielerwechsel zurückgeht
        const name = `Rückgängig bei „${M.phase}“`;
        for (let i = zufall(3) ? 1 : 4; i > 0; i--) { await (zufall(2) ? knopf('#btn-undo') : befehl({ cmd: 'undo' })); M.zurück(); }
        return name;
      },
      async weiter() { await (zufall(2) ? knopf('#btn-next') : befehl({ cmd: 'next' })); const name = `Weiter bei „${M.phase}“`; M.weiter(t); return name; },
      async werten() { await befehl({ cmd: 'commit' }); return 'sofort werten'; },
      async korrigieren() {
        if (!M.darts.length || M.rest[M.dran] <= 182) return null; // sonst entstünde ein Bust durch die Korrektur (eigener Test in spielerwechsel.cjs)
        const i = zufall(M.darts.length), n = 1 + zufall(20);
        await befehl({ cmd: 'correct', index: i, segment: `S${n}` }); const name = `Korrektur bei „${M.phase}“`; M.korrigiere(i, { n, m: 1 }); return name;
      },
      async verlassen() {
        const im = M.phase; await knopf('#view-master [data-go="home"]'); const ms = zufall(3000); await p.clock.runFor(ms); t += ms;
        const still = await p.evaluate(() => !window.dartcam.master.turnChange.active && document.querySelector('#turn-change').hidden);
        await knopf('#btn-home-resume'); if (im === 'wechsel') M.wechsel(t);
        if (!still) throw new Error('Übergang läuft weiter, obwohl eine andere Ansicht offen ist');
        return `Ansicht verlassen bei „${im}“`;
      },
      async neu() { const im = M.phase; await neuesSpiel(); return `neues Spiel bei „${im}“`; },
      async pause() { await warte(zufall(1200)); return 'Pause'; },
    };
    const GEWICHT = { dart: 45, summe: 8, zurück: 12, weiter: 12, werten: 5, korrigieren: 5, verlassen: 5, neu: 2, pause: 6 };
    const topf = Object.entries(GEWICHT).flatMap(([k, n]) => Array(n).fill(k));

    const vergleiche = async () => {
      const app = await p.evaluate(() => {
        const m = window.dartcam.master, s = m.game.state, $ = (q) => document.querySelector(q), an = m.turnChange.active;
        return { dran: s.current, darts: s.turn.darts.map((d) => `${d.multiplier}×${d.number}`), summe: s.turn.total ?? null, rest: s.players.map((x) => x.score), ende: s.legOver, übergang: an, einblendung: !$('#turn-change').hidden, zeitgeber: m.turnChange.timer !== null, name: an ? $('#turn-change-name').textContent : '', tastenGesperrt: [...document.querySelectorAll('#dart-pad button')].map((x) => x.getAttribute('aria-disabled') === 'true').reduce((a, x) => (a === x ? a : 'uneinheitlich')) };
      });
      const w = M.phase === 'wechsel';
      const soll = { dran: M.dran, darts: M.darts.map((d) => `${d.m}×${d.n}`), summe: M.summe, rest: M.anzeige, ende: M.phase === 'ende', übergang: w, einblendung: w, zeitgeber: w, name: w ? M.namen[M.nächster] : '', tastenGesperrt: w };
      const falsch = Object.keys(soll).filter((k) => JSON.stringify(app[k]) !== JSON.stringify(soll[k]));
      if (falsch.length) throw new Error(falsch.map((k) => `${k}: ${JSON.stringify(app[k])} statt ${JSON.stringify(soll[k])}`).join(', '));
    };

    let fehler = '';
    try {
      await neuesSpiel(); await vergleiche();
      for (let i = 0; i < ANZAHL; i++) {
        const name = await EREIGNISSE[wahl(topf)]();
        if (!name) continue;
        gezählt[name] = (gezählt[name] || 0) + 1; zuletzt.push(`${t} ${name}`);
        await vergleiche();
        if (M.phase === 'halt' && !zufall(4)) { await warte(6000); zuletzt.push(`${t} 6 s gewartet`); await vergleiche(); } // nach „Rückgängig“ schaltet nichts von selbst
        if (M.phase === 'ende') { await warte(3000); zuletzt.push(`${t} 3 s nach dem Finish`); await vergleiche(); await neuesSpiel(); gezählt.Finish = (gezählt.Finish || 0) + 1; }
      }
    } catch (e) { fehler = `${e.message.split('\n')[0]} · zuletzt: ${zuletzt.slice(-6).join(' | ')}`; }
    ok(`Startzahl ${startzahl}: App und Vergleichsrechnung stimmen nach jedem Ereignis überein`, !fehler, fehler);
    await ctx.close();
  }
  const gesperrt = Object.entries(gezählt).filter(([k]) => /^(Dart|Summe|Weiter|Korrektur) bei „wechsel“/.test(k)).reduce((s, [, n]) => s + n, 0);
  ok('Genug Eingaben mitten im Übergang versucht, keine kam durch', gesperrt >= (BIS - VON + 1) * ANZAHL * 0.1, `${gesperrt} Eingaben`);
  const nie = ['Finish', 'Rückgängig bei „wechsel“', 'Ansicht verlassen bei „wechsel“', 'neues Spiel bei „wechsel“', 'Dart bei „halt“', 'Weiter bei „halt“'].filter((k) => !gezählt[k]);
  ok('Alle wichtigen Lagen kamen vor', !nie.length || (BIS - VON + 1) * ANZAHL < 2000, nie.join(', ') || Object.entries(gezählt).sort((a, c) => c[1] - a[1]).map(([k, n]) => `${k}: ${n}`).join(' · '));
  await b.close(); ende(errs);
})();
