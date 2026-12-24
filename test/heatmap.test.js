import test from 'node:test';
import assert from 'node:assert/strict';
import { densityGrid, grouping, describeOffset, analyzeThrows } from '../js/heatmap.js';
import { mulberry32 } from '../js/bot.js';
import { X01Game } from '../js/game.js';
import { parseSegment } from '../js/board.js';

test('Streuung um T20: Abweichung nach links unten wird erkannt', () => {
  const rng = mulberry32(1);
  const g = () => { let u = 0; while (!u) u = rng(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng()); };
  const pts = Array.from({ length: 400 }, () => ({ x: -5 + g() * 8, y: -103 + 6 + g() * 8 }));
  const a = analyzeThrows(pts);
  assert.ok(Math.abs(a.t20.dx + 5) < 1.2 && Math.abs(a.t20.dy - 6) < 1.2, JSON.stringify(a.t20));
  assert.match(a.t20.text, /links.*unten/);
  assert.ok(a.t20.spread > 9 && a.t20.spread < 13);
  assert.ok(a.t20.tripleRate > 5 && a.t20.tripleRate < 60);
  assert.equal(a.top[0].name, 'S20');
  assert.equal(describeOffset(0.5, -0.3), 'mittig');
  assert.equal(grouping([], { x: 0, y: 0 }, 10).count, 0);
});

test('Dichtekarte: Maximum an der Häufung', () => {
  const pts = [{ x: 0, y: -103 }, { x: 1, y: -102 }, { x: 60, y: 60 }];
  const d = densityGrid(pts, { cell: 5 });
  let best = 0, bi = 0;
  d.values.forEach((v, i) => { if (v > best) { best = v; bi = i; } });
  const x = d.origin + ((bi % d.n) + 0.5) * d.cell, y = d.origin + (Math.floor(bi / d.n) + 0.5) * d.cell;
  assert.equal(best, 1);
  assert.ok(Math.hypot(x - 0.5, y + 102.5) < 6);
});

test('Spiel merkt Darts mit Position (folgt Korrekturen)', () => {
  const g = new X01Game({ players: ['A', 'B'] });
  g.dart(parseSegment('T20'), { point: { x: 1, y: -103 } });
  g.dart(parseSegment('S5'));                       // ohne Position (Tastenfeld)
  g.correct(0, parseSegment('S20'), { x: 2, y: -120 });
  assert.deepEqual(g.state.dartLog.map((e) => [e.player, e.name, e.y]), [[0, 'S20', -120]]);
});

test('Gruppierung und Häufigkeit mit festen Zahlen', () => {
  const g = grouping([{ x: 98, y: 54 }, { x: 106, y: 54 }, { x: 98, y: 46 }, { x: 106, y: 46 }, { x: 131, y: 50 }], { x: 100, y: 50 }, 30);
  assert.deepEqual([g.count, g.dx, g.dy], [4, 2, 0]);               // der fünfte liegt 31 mm weg
  assert.ok(Math.abs(g.spread - Math.sqrt(32)) < 1e-9);
  assert.equal(g.text, '2.0 mm nach rechts');
  assert.equal(describeOffset(-2, -3), '2.0 mm nach links und 3.0 mm nach oben');
  const a = analyzeThrows([{ x: 0, y: -103 }, { x: 0, y: -103 }, { x: 0, y: -130 }, { x: 0, y: 0 }]);
  assert.deepEqual(a.top.map((t) => [t.count, t.pct]), [[2, 50], [1, 25], [1, 25]]);
  assert.equal(a.top[0].name, 'T20');
  assert.ok(Math.abs(a.t20.tripleRate - 200 / 3) < 1e-9);
  assert.equal(a.bull.count, 1);
});

test('Dichtekarte: gleichmäßig um einen Treffer, am Rand kein Fehler', () => {
  const d = densityGrid([{ x: 2.5, y: 2.5 }], { cell: 5 });
  const an = (x, y) => d.values[Math.floor((y - d.origin) / 5) * d.n + Math.floor((x - d.origin) / 5)];
  assert.equal(an(2.5, 2.5), 1);
  for (const [x, y] of [[5, 0], [-5, 0], [0, 5], [0, -5]]) assert.ok(Math.abs(an(2.5 + x, 2.5 + y) - Math.exp(-25 / 98)) < 1e-6, `${x}/${y}`);
  for (const p of [{ x: 204, y: 204 }, { x: -204, y: -204 }, { x: 0, y: 400 }]) assert.ok([...densityGrid([p]).values].every(Number.isFinite));
  const rand = densityGrid([{ x: 204, y: 0 }], { cell: 5 }); // nichts darf auf die andere Seite überlaufen
  for (let y = 0; y < rand.n; y++) assert.equal(rand.values[y * rand.n], 0);
});
