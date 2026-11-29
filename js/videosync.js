// Video und Spielstand zeitlich zusammenbringen (für Zuschauer).
//
// Punkte (Datenkanal) kommen fast ohne Verzögerung an, das Video steckt dagegen im Jitter-Puffer
// und braucht Zeit zum Kodieren/Dekodieren. Damit der Zuschauer den Dart zuerst SIEHT und dann die
// Punkte, wird jedes Ereignis um die gemessene Video-Verzögerung zurückgehalten.
// Grundlage: WebRTC-Statistik (getStats): inbound-rtp.jitterBufferDelay / jitterBufferEmittedCount,
// candidate-pair.currentRoundTripTime. Reine Rechnung, in Node testbar.

export const ENCODE_DECODE_MS = 60; // Schätzwert für Aufnahme, Kodieren, Dekodieren und Anzeige

/**
 * @param {Iterable<object>} stats Einträge aus RTCPeerConnection.getStats() (Video-Empfang)
 * @returns {{videoDelayMs:number|null, holdMs:number, rttMs:number|null, jitterMs:number|null}}
 */
export function estimateVideoDelay(stats) {
  let jitterMs = null, rttMs = null;
  for (const s of stats) {
    if (s.type === 'inbound-rtp' && (s.kind === 'video' || s.mediaType === 'video') && s.jitterBufferEmittedCount > 0) {
      jitterMs = (s.jitterBufferDelay / s.jitterBufferEmittedCount) * 1000;
    }
    if (s.type === 'candidate-pair' && (s.nominated || s.selected) && s.state === 'succeeded' && Number.isFinite(s.currentRoundTripTime)) {
      rttMs = s.currentRoundTripTime * 1000;
    }
  }
  if (jitterMs === null) return { videoDelayMs: null, holdMs: ENCODE_DECODE_MS, rttMs, jitterMs };
  const holdMs = Math.min(3000, Math.max(0, jitterMs + ENCODE_DECODE_MS)); // Datenkanal ist ≈ RTT/2 ebenfalls unterwegs
  return { videoDelayMs: Math.round(jitterMs + ENCODE_DECODE_MS + (rttMs ?? 0) / 2), holdMs: Math.round(holdMs), rttMs, jitterMs };
}

/**
 * Verbindungsqualität aus zwei Statistik-Momentaufnahmen (vorher/nachher).
 * @returns {{level:'gut'|'schwach'|'schlecht', text:string, lossPct:number|null, fps:number|null}}
 */
export function connectionQuality(prev, cur, dtMs) {
  const pick = (list) => { for (const s of list || []) if (s.type === 'inbound-rtp' && (s.kind === 'video' || s.mediaType === 'video')) return s; return null; };
  const a = pick(prev), b = pick(cur);
  if (!b) return { level: 'schlecht', text: 'Kein Video empfangen', lossPct: null, fps: null };
  let lossPct = null, fps = b.framesPerSecond ?? null;
  if (a) {
    const lost = (b.packetsLost ?? 0) - (a.packetsLost ?? 0), got = (b.packetsReceived ?? 0) - (a.packetsReceived ?? 0);
    if (lost + got > 0) lossPct = (Math.max(0, lost) / (lost + got)) * 100;
    if (fps == null && dtMs > 0 && Number.isFinite(b.framesDecoded) && Number.isFinite(a.framesDecoded)) fps = ((b.framesDecoded - a.framesDecoded) * 1000) / dtMs;
  }
  if ((lossPct ?? 0) > 10 || (fps != null && fps < 3)) return { level: 'schlecht', text: 'Verbindung schlecht – Bild ruckelt stark', lossPct, fps };
  if ((lossPct ?? 0) > 3 || (fps != null && fps < 10)) return { level: 'schwach', text: 'Verbindung schwach – Bildqualität reduziert', lossPct, fps };
  return { level: 'gut', text: 'Verbindung gut', lossPct, fps };
}

/** Ereignisse zurückhalten, bis das Video so weit ist. */
export class DelayedQueue {
  constructor() { this.items = []; }
  push(item, receivedAt) { this.items.push({ item, receivedAt }); }
  /** Fällige Ereignisse (in Reihenfolge) herausnehmen. */
  due(now, holdMs) {
    const out = [];
    while (this.items.length && this.items[0].receivedAt + holdMs <= now) out.push(this.items.shift().item);
    return out;
  }
  get size() { return this.items.length; }
}

/** Eingefrorenes Bild: keine neuen Videobilder seit … */
export function isFrozen(lastFrameAt, now, limitMs = 2500) {
  return lastFrameAt != null && now - lastFrameAt > limitMs;
}
