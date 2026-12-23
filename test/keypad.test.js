// Tastenfeld: Double/Triple, Single-Bull (25), Bull (50), Daneben.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { padSegment, DartPad } from '../js/keypad.js';

test('padSegment: Zahlen mit Single/Double/Triple', () => {
  assert.equal(padSegment('20', 1).segment.name, 'S20');
  assert.equal(padSegment('20', 2).segment.score, 40);
  assert.equal(padSegment('20', 3).segment.name, 'T20');
  assert.equal(padSegment('20', 3).segment.score, 60);
  assert.equal(padSegment('1', 2).segment.ring, 'double');
  assert.ok(padSegment('21', 1).error);
  assert.ok(padSegment('x', 1).error);
});

test('padSegment: 25 = Single-Bull, Bull = 50, Double+25 = Bull, Triple-Bull gibt es nicht', () => {
  const sb = padSegment('25', 1).segment;
  assert.deepEqual([sb.name, sb.score, sb.ring], ['25', 25, 'outerBull']);
  const b = padSegment('B', 1).segment;
  assert.deepEqual([b.name, b.score, b.ring], ['Bull', 50, 'bull']);
  assert.equal(padSegment('25', 2).segment.score, 50);
  assert.equal(padSegment('B', 2).segment.score, 50);
  assert.match(padSegment('25', 3).error, /Triple-Bull/);
  assert.match(padSegment('B', 3).error, /Triple-Bull/);
  const miss = padSegment('0', 3).segment;
  assert.deepEqual([miss.score, miss.name], [0, 'Miss']);
});

function fakeRoot() {
  const cls = new Set();
  const nums = Array.from({ length: 20 }, (_, i) => ({ dataset: { key: String(i + 1) }, textContent: '' }));
  return {
    cls, nums,
    classList: { toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)) },
    querySelector: () => ({ classList: { toggle() {} }, setAttribute() {} }),
    querySelectorAll: (sel) => (sel === '.num' ? nums : []),
    set innerHTML(v) { this.html = v; },
  };
}

test('DartPad: Double/Triple gilt für einen Dart, dann wieder Single', () => {
  const got = [];
  const root = fakeRoot();
  const pad = new DartPad(root, { onDart: (s) => got.push(s.name) });
  assert.match(root.html, /Double/);
  assert.match(root.html, /Single-Bull/);
  pad.press('T');
  assert.ok(root.cls.has('m3'));
  assert.equal(root.nums[19].textContent, 'T20', 'Tasten zeigen den gewählten Multiplikator');
  pad.press('20');
  assert.equal(pad.mult, 1);
  assert.equal(root.nums[19].textContent, '20');
  pad.press('D'); pad.press('D'); // zweimal = wieder Single
  pad.press('5');
  pad.press('D'); pad.press('16');
  pad.press('25'); pad.press('B'); pad.press('0');
  assert.deepEqual(got, ['T20', 'S5', 'D16', '25', 'Bull', 'Miss']);
});

test('DartPad: Triple-Bull und gesperrte Eingabe melden sich, ohne Dart', () => {
  const got = []; const errs = [];
  let block = null;
  const pad = new DartPad(fakeRoot(), { onDart: (s) => got.push(s), onError: (m) => errs.push(m), canEnter: () => block });
  pad.press('T'); pad.press('B');
  assert.equal(got.length, 0);
  assert.equal(pad.mult, 3, 'nach dem Fehler bleibt Triple gewählt');
  block = 'Der Bot ist am Wurf';
  pad.press('T'); pad.press('20');
  assert.equal(got.length, 0);
  assert.deepEqual(errs, ['Triple-Bull gibt es nicht', 'Der Bot ist am Wurf']);
});

test('DartPad: ausdrückliche Single-Taste setzt Double/Triple zurück', () => {
  const got = [];
  const root = fakeRoot();
  const pad = new DartPad(root, { onDart: (s) => got.push(s.name) });
  assert.match(root.html, /data-key="S"/);
  assert.match(root.html, /Miss/);
  pad.press('T'); pad.press('S');
  assert.equal(pad.mult, 1);
  assert.ok(!root.cls.has('m3'));
  pad.press('19');
  pad.press('D'); pad.press('S'); pad.press('S'); pad.press('25');
  assert.deepEqual(got, ['S19', '25']);
});
