// Kamera-Zugriff (iPad/iPhone über Safari), Vorverarbeitung und Dart-Erkennung pro Gerät.

import { DartDetector, toGray, boxBlur } from './detector.js';
import { computeHomography, applyHomography, invertHomography } from './homography.js';
import { CALIBRATION_TARGETS } from './board.js';

const ANALYSIS_WIDTH = 320;
const MASK_RADIUS_MM = 240; // Auswertebereich um die Scheibe (Flights ragen über den Rand hinaus)

export class CameraNode {
  /**
   * @param {object} o
   * @param {string} o.camId eindeutige Kamera-ID
   * @param {HTMLVideoElement} o.video
   * @param {(ev:object)=>void} o.onEvent erhält {type:'dart', camId, tip, tail, confidence} in mm u. a.
   */
  constructor({ camId, video, onEvent }) {
    this.camId = camId;
    this.video = video;
    this.onEvent = onEvent;
    this.stream = null;
    this.calibration = null; // 4 Punkte, normiert (0..1)
    this.H = null;
    this.Hinv = null;
    this.detector = null;
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.running = false;
    this.paused = false;
    this.fps = 0;
    this.sensitivity = 1;
    this.lastDart = null;
  }

  static async listCameras() {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((d) => d.kind === 'videoinput');
  }

  async start(deviceId) {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Kamera nicht verfügbar. Die App muss über HTTPS geöffnet werden (Safari).');
    }
    this.stop();
    const video = deviceId
      ? { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
      : { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } };
    this.stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
    this.video.srcObject = this.stream;
    this.video.setAttribute('playsinline', '');
    this.video.muted = true;
    await this.video.play().catch(() => {});
    await new Promise((res) => {
      if (this.video.videoWidth) return res();
      this.video.addEventListener('loadedmetadata', res, { once: true });
    });
    this.setupAnalysis();
    this.running = true;
    this.loop();
    return this.stream;
  }

  stop() {
    this.running = false;
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }

  setupAnalysis() {
    const vw = this.video.videoWidth || 1280;
    const vh = this.video.videoHeight || 720;
    this.aw = ANALYSIS_WIDTH;
    this.ah = Math.round((ANALYSIS_WIDTH * vh) / vw);
    this.canvas.width = this.aw;
    this.canvas.height = this.ah;
    this.gray = new Uint8Array(this.aw * this.ah);
    this.blur = new Uint8Array(this.aw * this.ah);
    this.detector = new DartDetector(this.aw, this.ah, this.buildMask(), this.detectorOptions());
  }

  detectorOptions() {
    // Empfindlichkeit 0.5 (unempfindlich) … 2 (sehr empfindlich)
    const s = this.sensitivity;
    return { pixelThreshold: Math.round(26 / Math.sqrt(s)), minDartFraction: 0.00035 / s };
  }

  setSensitivity(s) {
    this.sensitivity = s;
    this.detector?.setOptions(this.detectorOptions());
  }

  /** @param {{x:number,y:number}[]|null} points normierte Bildpunkte für 20, 6, 3, 11 */
  setCalibration(points) {
    this.calibration = points;
    if (points) {
      this.H = computeHomography(points, CALIBRATION_TARGETS);
      this.Hinv = invertHomography(this.H);
    } else {
      this.H = this.Hinv = null;
    }
    if (this.detector) {
      this.detector.setMask(this.buildMask());
      this.detector.reset();
    }
  }

  buildMask() {
    if (!this.H || !this.aw) return null;
    const mask = new Uint8Array(this.aw * this.ah);
    for (let y = 0; y < this.ah; y++) {
      for (let x = 0; x < this.aw; x++) {
        const p = applyHomography(this.H, { x: (x + 0.5) / this.aw, y: (y + 0.5) / this.ah });
        if (Number.isFinite(p.x) && Math.hypot(p.x, p.y) < MASK_RADIUS_MM) mask[y * this.aw + x] = 1;
      }
    }
    return mask;
  }

  resetReference() {
    this.detector?.reset();
  }

  /** Projiziert Brettkoordinaten (mm) ins normierte Kamerabild – für Overlays. */
  boardToImage(p) {
    return this.Hinv ? applyHomography(this.Hinv, p) : null;
  }

  /** Standbild als Canvas in voller Auflösung (für die Kalibrierung). */
  snapshot() {
    const c = document.createElement('canvas');
    c.width = this.video.videoWidth;
    c.height = this.video.videoHeight;
    c.getContext('2d').drawImage(this.video, 0, 0);
    return c;
  }

  loop() {
    let frames = 0;
    let t0 = performance.now();
    let last = 0;
    const step = (now) => {
      if (!this.running) return;
      requestAnimationFrame(step);
      if (now - last < 66) return; // ~15 Bilder/s genügen und schonen den Akku
      last = now;
      if (this.paused || !this.video.videoWidth) return;
      this.ctx.drawImage(this.video, 0, 0, this.aw, this.ah);
      const data = this.ctx.getImageData(0, 0, this.aw, this.ah).data;
      toGray(data, this.aw, this.ah, this.gray);
      boxBlur(this.gray, this.aw, this.ah, this.blur);
      const ev = this.detector.process(this.blur);
      if (ev) this.handle(ev);
      frames++;
      if (now - t0 > 1000) { this.fps = Math.round((frames * 1000) / (now - t0)); frames = 0; t0 = now; }
    };
    requestAnimationFrame(step);
  }

  handle(ev) {
    if (ev.type === 'dart') {
      if (!this.H) {
        this.onEvent({ type: 'uncalibrated', camId: this.camId });
        return;
      }
      const tip = applyHomography(this.H, ev.tip);
      const tail = applyHomography(this.H, ev.tail);
      this.lastDart = { img: ev.tip, imgTail: ev.tail };
      this.onEvent({
        type: 'dart', camId: this.camId, tip, tail, confidence: ev.confidence, pixels: ev.pixels, imgTip: ev.tip,
      });
      return;
    }
    this.onEvent({ ...ev, camId: this.camId });
  }
}
