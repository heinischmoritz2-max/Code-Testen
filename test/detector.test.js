import test from 'node:test';
import assert from 'node:assert/strict';
import { DartDetector, boxBlur } from '../js/detector.js';

const W = 160, H = 120;
function rng(seed) { return () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff); }
function background(seed) {
  const r = rng(seed);
  const img = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const a = Math.atan2(x - 80, 60 - y);
    const seg = Math.floor(((a / Math.PI) * 10 + 20.5)) % 2;
    img[y * W + x] = (seg ? 60 : 190) + Math.round((r() - 0.5) * 8);
  }
  return img;
}
// Dart: dünner Schaft von der Spitze zum Ende, breiter Flight am Ende
function drawDart(img, tip, tail, value = 250) {
  const len = Math.hypot(tail.x - tip.x, tail.y - tip.y);
  const ux = (tail.x - tip.x) / len, uy = (tail.y - tip.y) / len;
  for (let t = 0; t <= len; t += 0.3) {
    const width = t > len * 0.7 ? 5 : t > len * 0.25 ? 1.2 : 0.6;
    for (let s = -width; s <= width; s += 0.3) {
      const x = Math.round(tip.x + ux * t - uy * s), y = Math.round(tip.y + uy * t + ux * s);
      if (x >= 0 && y >= 0 && x < W && y < H) img[y * W + x] = value;
    }
  }
}
const feed = (det, img, frames = 5) => { let out = []; for (let i = 0; i < frames; i++) { const e = det.process(boxBlur(img, W, H)); if (e) out.push(e); } return out; };

test('erkennt Darts, Spitze am schmalen Ende, und Herausziehen', () => {
  const det = new DartDetector(W, H);
  const empty = background(1);
  assert.equal(feed(det, empty)[0].type, 'ready');

  const darts = [
    [{ x: 70, y: 50 }, { x: 40, y: 20 }],
    [{ x: 100, y: 70 }, { x: 140, y: 80 }],
    [{ x: 85, y: 30 }, { x: 95, y: 5 }],
  ];
  let img = empty.slice();
  for (const [tip, tail] of darts) {
    feed(det, background(Math.random() * 1000 | 0), 1); // Bewegung simulieren (Rauschen)
    const moving = img.slice(); moving.fill(128, 0, W * 40); feed(det, moving, 1);
    drawDart(img, tip, tail);
    const ev = feed(det, img).filter((e) => e.type === 'dart');
    assert.equal(ev.length, 1, 'genau ein Dart');
    const d = ev[0];
    const err = Math.hypot(d.tip.x * W - tip.x, d.tip.y * H - tip.y);
    assert.ok(err < 3, `Spitze zu ungenau: ${err.toFixed(2)} px`);
    assert.ok(Math.hypot(d.tail.x * W - tail.x, d.tail.y * H - tail.y) < 8);
  }
  // Hand zieht die Darts
  const hand = img.slice(); hand.fill(30, W * 10, W * 90); feed(det, hand, 2);
  const after = feed(det, empty);
  assert.ok(after.some((e) => e.type === 'takeout'), JSON.stringify(after));
});

test('ignoriert Rauschen ohne Dart', () => {
  const det = new DartDetector(W, H);
  feed(det, background(2));
  for (let i = 0; i < 20; i++) {
    const ev = feed(det, background(2 + (i % 3)), 1);
    assert.ok(!ev.some((e) => e.type === 'dart'));
  }
});
