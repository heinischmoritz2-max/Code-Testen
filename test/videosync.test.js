// Video-Synchronisation und Verbindungsqualität (reine Rechnung)
import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateVideoDelay, connectionQuality, DelayedQueue, isFrozen, ENCODE_DECODE_MS } from '../js/videosync.js';
import { encodingFor, VIDEO_LIMITS } from '../js/net.js';

test('Video-Verzögerung aus WebRTC-Statistik', () => {
  const stats = [
    { type: 'inbound-rtp', kind: 'video', jitterBufferDelay: 12, jitterBufferEmittedCount: 100 }, // 120 ms
    { type: 'candidate-pair', nominated: true, state: 'succeeded', currentRoundTripTime: 0.08 },
  ];
  const d = estimateVideoDelay(stats);
  assert.equal(d.jitterMs, 120);
  assert.equal(d.holdMs, 120 + ENCODE_DECODE_MS);
  assert.equal(d.videoDelayMs, 120 + ENCODE_DECODE_MS + 40);
  assert.equal(estimateVideoDelay([]).videoDelayMs, null);
  assert.equal(estimateVideoDelay([{ type: 'inbound-rtp', kind: 'video', jitterBufferDelay: 999, jitterBufferEmittedCount: 1 }]).holdMs, 3000, 'höchstens 3 s');
});

test('Ereignisse werden um die Video-Verzögerung zurückgehalten, Reihenfolge bleibt', () => {
  const q = new DelayedQueue();
  q.push('T20', 1000); q.push('S5', 1100);
  assert.deepEqual(q.due(1150, 180), []);
  assert.deepEqual(q.due(1180, 180), ['T20']);
  assert.deepEqual(q.due(5000, 180), ['S5']);
  assert.equal(q.size, 0);
});

test('Verbindungsqualität und eingefrorenes Bild', () => {
  const a = [{ type: 'inbound-rtp', kind: 'video', packetsLost: 0, packetsReceived: 1000, framesDecoded: 100 }];
  assert.equal(connectionQuality(a, [{ type: 'inbound-rtp', kind: 'video', packetsLost: 2, packetsReceived: 1500, framesDecoded: 130 }], 2000).level, 'gut');
  assert.equal(connectionQuality(a, [{ type: 'inbound-rtp', kind: 'video', packetsLost: 40, packetsReceived: 1500, framesDecoded: 130 }], 2000).level, 'schwach');
  assert.equal(connectionQuality(a, [{ type: 'inbound-rtp', kind: 'video', packetsLost: 0, packetsReceived: 1100, framesDecoded: 104 }], 2000).level, 'schlecht');
  assert.equal(connectionQuality(a, [], 2000).level, 'schlecht');
  assert.equal(isFrozen(1000, 3000), false);
  assert.equal(isFrozen(1000, 3600), true);
});

test('Übertragung wird verkleinert – Erkennung behält das volle Bild', () => {
  assert.deepEqual(encodingFor(1920, true), { maxBitrate: VIDEO_LIMITS.primary.maxBitrate, scaleResolutionDownBy: 1.5 });
  assert.deepEqual(encodingFor(1920, false), { maxBitrate: VIDEO_LIMITS.secondary.maxBitrate, scaleResolutionDownBy: 3 });
  assert.equal(encodingFor(640, true).scaleResolutionDownBy, 1, 'nie hochskalieren');
});
