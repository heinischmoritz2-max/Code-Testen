// Kamera-Zugriff (iPad/iPhone über Safari), Vorverarbeitung und Dart-Erkennung pro Gerät.
//
// Zweistufige Spitzensuche:
//   1. grob in 320 px Breite (schnell, jedes Bild)
//   2. fein in voller Kameraauflösung (bis 4K), nur im Ausschnitt um die Scheibe und nur bei einem neuen Dart

import { DartDetector, toGray, boxBlur, refineTip } from './detector.js';
import { applyHomography } from './homography.js';

import { makeMapping, hasLens } from './lens.js';

// Kennung dieser Seiten-Sitzung für Dart-Meldungen (zusammen mit einer laufenden Nummer eindeutig)
const EV_NONCE = Math.random().toString(36).slice(2, 8);

const ANALYSIS_WIDTH = 320;
const FULL_MAX_WIDTH = 3840;   // Feinstufe bis 4K – gelesen wird nur der Ausschnitt um die Scheibe
// Angeforderte Kameraauflösung: 4K liefert doppelt so viele Bildpunkte je mm (genauere Spitze, weniger
// Rückfragen). Gibt das Gerät weniger her, nimmt der Browser die nächstbeste Auflösung.
export const RESOLUTIONS = {
  '4k': { width: { ideal: 3840 }, height: { ideal: 2160 }, name: '4K (genauer)' },
  hd: { width: { ideal: 1920 }, height: { ideal: 1080 }, name: 'Full HD (spart Akku)' },
};
const MASK_RADIUS_MM = 240;    // Auswertebereich um die Scheibe (Flights ragen über den Rand hinaus)
const PICTURE_TIMEOUT_MS = 10000; // so lange darf eine geöffnete Kamera ohne Bild bleiben

/** Der Start wurde durch Stoppen oder einen neueren Start überholt: kein Fehler, es gibt nur nichts mehr zu tun. */
export const START_CANCELLED = 'StartCancelled';
const startCancelled = () => Object.assign(new Error('Kamerastart abgebrochen'), { name: START_CANCELLED });

/** Verständliche Meldung, warum eine Kamera nicht startet (die Texte der Browser sind englisch). */
export function cameraErrorText(e) {
  const name = e?.name || '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Kamerazugriff nicht erlaubt – bitte im Browser erlauben und erneut starten';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'Keine passende Kamera gefunden';
  if (name === 'NotReadableError' || name === 'AbortError') return 'Kamera ist belegt oder nicht lesbar (andere App?)';
  return e?.message || 'Kamera konnte nicht gestartet werden';
}

export function encodeGray(arr) {
  let s = '';
  for (let i = 0; i < arr.length; i += 8192) s += String.fromCharCode.apply(null, arr.subarray(i, i + 8192));
  return btoa(s);
}
export function decodeGray(b64) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export class CameraNode {
  /**
   * @param {object} o
   * @param {string} o.camId eindeutige Kamera-ID
   * @param {HTMLVideoElement} o.video
   * @param {(ev:object)=>void} o.onEvent erhält u. a. {type:'dart', camId, tip, tail, confidence, errMm} (mm)
   */
  constructor({ camId, video, onEvent, resolution = '4k' }) {
    this.camId = camId;
    this.resolution = RESOLUTIONS[resolution] ? resolution : '4k';
    this.roi = null; // Ausschnitt der Feinstufe {x,y,w,h} in Feinstufen-Pixeln
    this.video = video;
    this.onEvent = onEvent;
    this.stream = null;
    this.calibration = null; // 4 Punkte, normiert (0..1)
    this.H = null;
    this.Hinv = null;
    this.map = null; // Bild ↔ Scheibe (mit Fischauge-Korrektur, js/lens.js)
    this.lens = null;
    this.detector = null;
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.fullCanvas = document.createElement('canvas');
    this.fullCtx = this.fullCanvas.getContext('2d', { willReadFrequently: true });
    this.fullRef = null;
    this.running = false;
    this.paused = false;
    this.fps = 0;
    this.sensitivity = 1;
    this.lastDart = null;
    this.moved = false;
    this.lastMotionAt = 0;
    this.pendingCalibRef = null; // gespeichertes Kalibrierbild (base64) oder true = beim nächsten Bild aufnehmen
    this.exposureLocked = false;
    this.pictureTimeoutMs = PICTURE_TIMEOUT_MS;
    this.startNo = 0; // zählt Starts und Stopps – daran erkennt ein Start, dass er überholt wurde
    this.starting = false;
  }

  static async listCameras() {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((d) => d.kind === 'videoinput');
  }

  /**
   * @param {string} [deviceId] gewünschte Kamera
   * @param {{allowFallback?: boolean}} [o] allowFallback=false: fehlt die Kamera, nicht auf die Standardkamera
   *        ausweichen (für USB-Kameras am Hub – sonst würde stattdessen die eingebaute Kamera geöffnet)
   * Wird während des Starts gestoppt oder erneut gestartet, endet dieser Start mit START_CANCELLED und seine Kamera
   * wird sofort wieder freigegeben – sonst liefe sie unsichtbar weiter.
   */
  async start(deviceId, { allowFallback = true } = {}) {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Kamera nicht verfügbar. Die App muss über HTTPS geöffnet werden (Safari).');
    }
    this.stop();
    const no = this.startNo;
    const stale = () => no !== this.startNo; // inzwischen gestoppt oder neu gestartet?
    this.starting = true;
    try {
      return await this.open(deviceId, allowFallback, stale);
    } finally {
      if (!stale()) this.starting = false;
    }
  }

  async open(deviceId, allowFallback, stale) {
    this.usedFallback = false;
    const { width, height } = RESOLUTIONS[this.resolution];
    const size = { width, height };
    const fallback = { facingMode: { ideal: 'environment' }, ...size };
    const request = (video) => navigator.mediaDevices.getUserMedia({ video, audio: false });
    let stream, usedFallback = false;
    try {
      stream = await request(deviceId ? { deviceId: { exact: deviceId }, ...size } : fallback);
    } catch (err) {
      if (stale()) throw startCancelled();
      // gespeicherte Kamera gibt es nicht mehr (anderes Gerät, neue Kennung) → Standardkamera
      if (!deviceId || !allowFallback || !['OverconstrainedError', 'NotFoundError'].includes(err?.name)) throw err;
      try { stream = await request(fallback); } catch (e2) { throw stale() ? startCancelled() : e2; }
      usedFallback = true;
    }
    if (stale()) { stream.getTracks().forEach((t) => t.stop()); throw startCancelled(); }
    this.stream = stream;
    this.usedFallback = usedFallback;
    const track = this.stream.getVideoTracks()[0];
    // iOS beendet die Kamera z. B. beim App-Wechsel – dann neu starten (siehe App). Nur die aktuelle Spur zählt.
    track?.addEventListener('ended', () => { if (this.running && this.track === track) this.onEvent({ type: 'ended', camId: this.camId }); });
    this.track = track || null;
    this.video.srcObject = this.stream;
    this.video.setAttribute('playsinline', '');
    this.video.muted = true;
    try {
      await this.waitForPicture();
    } catch (err) {
      if (!stale()) this.stop(); // Kamera wieder freigeben
      throw err;
    }
    if (stale()) throw startCancelled();
    this.setupAnalysis();
    this.running = true;
    this.loop();
    // Bildgröße ändert sich → Analyse neu aufsetzen. Anderes Seitenverhältnis (Gerät gedreht)
    // heißt: Kalibrierung passt nicht mehr. Nur andere Auflösung: Kalibrierung bleibt gültig.
    this.video.onresize = () => {
      const nw = this.video.videoWidth, nh = this.video.videoHeight;
      if (!this.running || !nw || (nw === this.vw && nh === this.vh)) return;
      const rotated = Math.abs(nw / nh - this.vw / this.vh) > 0.02;
      const calibRef = this.detector?.calibRef;
      this.setupAnalysis();
      if (!this.H) return;
      if (rotated) {
        this.moved = true;
        this.onEvent({ type: 'moved', camId: this.camId, pixels: 0, reason: 'Bildformat geändert (Gerät gedreht?)' });
      } else if (calibRef && calibRef.length === this.aw * this.ah) {
        this.detector.setCalibrationReference(calibRef);
      }
    };
    return this.stream;
  }

  /**
   * Warten, bis das Video läuft und die Bildgröße bekannt ist – abbrechbar durch stop() und höchstens 10 s
   * (liefert eine Kamera kein Bild, käme die Antwort des Browsers sonst nie).
   */
  waitForPicture() {
    const v = this.video;
    return new Promise((res, rej) => {
      let onMeta = null;
      const end = (fn, arg) => {
        clearTimeout(timer);
        if (onMeta) v.removeEventListener('loadedmetadata', onMeta);
        if (this.abortWait === abort) this.abortWait = null;
        fn(arg);
      };
      const abort = () => end(rej, startCancelled());
      const timer = setTimeout(() => {
        if (v.videoWidth && v.readyState >= 2) end(res);
        else end(rej, new Error('Die Kamera liefert kein Bild – bitte erneut starten oder eine andere Kamera wählen'));
      }, this.pictureTimeoutMs);
      this.abortWait = abort;
      const meta = v.videoWidth ? null : new Promise((ok) => { onMeta = ok; v.addEventListener('loadedmetadata', ok); });
      const playing = new Promise((ok) => { ok(v.play()); }).catch(() => {}); // Autoplay verboten → Metadaten genügen
      Promise.all([playing, meta]).then(() => end(res));
    });
  }

  /** Läuft die Kamera wirklich noch? (iOS kann die Spur beim App-Wechsel beenden) */
  get alive() {
    const t = this.stream?.getVideoTracks()[0];
    return !!t && t.readyState === 'live';
  }

  stop() {
    this.startNo++; // ein noch laufender Start gilt nicht mehr
    this.starting = false;
    this.abortWait?.();
    this.running = false;
    this.lastFrameAt = 0;
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }

  /**
   * Versucht Belichtung, Weißabgleich und Fokus zu sperren (nach dem Einrichten, bei leerer Scheibe).
   * Safari auf iOS unterstützt das je nach Version nicht – dann bleibt nur der Helligkeitsausgleich.
   * @returns {Promise<string[]>} Liste der gesperrten Einstellungen
   */
  async lockCameraSettings() {
    const track = this.stream?.getVideoTracks()[0];
    const caps = track?.getCapabilities?.() || {};
    const locked = [];
    for (const key of ['exposureMode', 'whiteBalanceMode', 'focusMode']) {
      const modes = caps[key];
      if (!Array.isArray(modes)) continue;
      const mode = modes.includes('manual') ? 'manual' : modes.includes('none') ? 'none' : null;
      if (!mode) continue;
      try { await track.applyConstraints({ advanced: [{ [key]: mode }] }); locked.push(key); } catch { /* nicht unterstützt */ }
    }
    this.exposureLocked = locked.includes('exposureMode');
    return locked;
  }

  setupAnalysis() {
    const vw = this.video.videoWidth || 1280;
    const vh = this.video.videoHeight || 720;
    this.vw = vw;
    this.vh = vh;
    this.aw = ANALYSIS_WIDTH;
    this.ah = Math.round((ANALYSIS_WIDTH * vh) / vw);
    this.canvas.width = this.aw;
    this.canvas.height = this.ah;
    this.fw = Math.min(vw, FULL_MAX_WIDTH);
    this.fh = Math.round((this.fw * vh) / vw);
    this.updateRoi();
    this.gray = new Uint8Array(this.aw * this.ah);
    this.blur = new Uint8Array(this.aw * this.ah);
    this.fullRef = null;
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

  /**
   * @param {{x:number,y:number}[]|null} points normierte Bildpunkte für 20, 6, 3, 11
   * @param {{w:number,h:number,data:string}|null} refImage gespeichertes Bild der leeren Scheibe
   *        aus der Kalibrierung; fehlt es, wird das nächste ruhige Bild aufgenommen.
   * @param {object|null} lens Verzeichnung (Weitwinkel/Fischauge, js/lens.js) oder null
   */
  setCalibration(points, refImage = null, lens = null) {
    this.calibration = points;
    this.moved = false;
    this.lens = points && hasLens(lens) ? lens : null;
    if (points) {
      this.map = makeMapping(points, this.lens);
      this.H = this.map.H;
      this.Hinv = this.map.Hinv;
    } else {
      this.map = this.H = this.Hinv = null;
    }
    this.updateRoi();
    this.pendingCalibRef = points ? (refImage || true) : null;
    if (this.detector) {
      this.detector.setMask(this.buildMask());
      this.applyCalibRef();
      this.detector.reset();
    }
  }

  applyCalibRef() {
    const r = this.pendingCalibRef;
    if (r && r !== true) {
      if (r.w === this.aw && r.h === this.ah) {
        this.detector.setCalibrationReference(decodeGray(r.data));
        this.pendingCalibRef = null;
      } else {
        this.pendingCalibRef = true; // andere Auflösung → neu aufnehmen
      }
    }
    if (!this.pendingCalibRef) return;
    this.detector.setCalibrationReference(null);
  }

  buildMask() {
    if (!this.H || !this.aw) return null;
    const mask = new Uint8Array(this.aw * this.ah);
    for (let y = 0; y < this.ah; y++) {
      for (let x = 0; x < this.aw; x++) {
        const p = this.map.toBoard({ x: (x + 0.5) / this.aw, y: (y + 0.5) / this.ah });
        if (Number.isFinite(p.x) && Math.hypot(p.x, p.y) < MASK_RADIUS_MM) mask[y * this.aw + x] = 1;
      }
    }
    return mask;
  }

  /** Bildauflösung der Kamera, z. B. „3840×2160“ (leer, solange kein Bild da ist). */
  get resolutionText() { return this.vw ? `${this.vw}×${this.vh}` : ''; }

  setResolution(r) { if (RESOLUTIONS[r]) this.resolution = r; }

  /**
   * Ausschnitt der Feinstufe: Rechteck um die Scheibe (Auswertebereich) in voller Auflösung. Nur dieser
   * Teil wird bei einem neuen Dart gelesen – so bleibt 4K bei Speicher und Rechenzeit klein.
   */
  updateRoi() {
    this.fullRef = null;
    if (!this.fw) { this.roi = null; return; }
    let roi = null;
    if (this.map) {
      roi = roiFor(this.map.toImage, this.fw, this.fh, MASK_RADIUS_MM);
    }
    // ohne Kalibrierung gibt es keine Feinstufe – dann das ganze Bild, aber höchstens Full HD breit
    if (!roi) { const w = Math.min(this.fw, 1920); roi = { x: 0, y: 0, w, h: Math.round((w * this.fh) / this.fw), scaled: w !== this.fw }; }
    this.roi = roi;
    this.fullCanvas.width = roi.w;
    this.fullCanvas.height = roi.h;
  }

  resetReference() {
    this.detector?.reset();
    this.fullRef = null;
  }

  /** Projiziert Brettkoordinaten (mm) ins normierte Kamerabild – für Overlays. */
  boardToImage(p) {
    return this.map ? this.map.toImage(p) : null;
  }

  /** Millimeter pro Pixel (volle Auflösung) an einem normierten Bildpunkt. */
  mmPerPixel(p) {
    const a = this.map.toBoard(p);
    const bx = this.map.toBoard({ x: p.x + 1 / this.fw, y: p.y });
    const by = this.map.toBoard({ x: p.x, y: p.y + 1 / this.fh });
    return (Math.hypot(bx.x - a.x, bx.y - a.y) + Math.hypot(by.x - a.x, by.y - a.y)) / 2;
  }

  /** Standbild als Canvas in voller Auflösung (für die Kalibrierung). */
  snapshot() {
    if (!this.video.videoWidth) return null; // startet gerade (neu)
    const c = document.createElement('canvas');
    c.width = this.video.videoWidth;
    c.height = this.video.videoHeight;
    c.getContext('2d').drawImage(this.video, 0, 0);
    return c;
  }

  grabFull() {
    const r = this.roi;
    const s = this.vw / this.fw; // Videopixel je Feinstufen-Pixel
    if (r.scaled) this.fullCtx.drawImage(this.video, 0, 0, r.w, r.h);
    else this.fullCtx.drawImage(this.video, r.x * s, r.y * s, r.w * s, r.h * s, 0, 0, r.w, r.h);
    const data = this.fullCtx.getImageData(0, 0, r.w, r.h).data;
    const g = toGray(data, r.w, r.h);
    g.roi = r;
    return g;
  }

  loop() {
    // Nur eine Analyse-Schleife: ein Neustart (Kamerawechsel) beendet die vorherige
    const gen = (this.loopGen = (this.loopGen || 0) + 1);
    let frames = 0;
    let t0 = performance.now();
    let last = 0;
    const step = (now) => {
      if (!this.running || gen !== this.loopGen) return;
      requestAnimationFrame(step);
      if (now - last < 66) return; // ~15 Bilder/s genügen und schonen den Akku
      last = now;
      if (this.paused || !this.video.videoWidth) return;
      // Kommen noch neue Bilder? (Hub abgezogen, Kamera eingefroren → die Zeit des Videos bleibt stehen)
      if (this.video.currentTime !== this.lastVideoTime) { this.lastVideoTime = this.video.currentTime; this.lastFrameAt = Date.now(); }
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
    const now = Date.now();
    if (ev.type === 'motion') { this.lastMotionAt = now; this.onEvent({ type: 'motion', camId: this.camId, at: now }); return; }

    // Bei jedem neuen Ruhezustand übernimmt der Detektor eine neue Referenz – die Feinstufe auch.
    const prevFull = this.fullRef;
    const full = this.grabFull();
    this.fullRef = full;
    if (ev.type === 'refreshed') return; // nur Referenz nachgeführt (langsame Lichtänderung)

    if ((ev.type === 'ready' || ev.type === 'takeout' || ev.type === 'reset') && this.pendingCalibRef === true && this.H) {
      // erstes ruhiges Bild nach der Kalibrierung = Referenz für die Bewegungserkennung
      this.detector.setCalibrationReference(this.blur);
      this.pendingCalibRef = null;
      this.onEvent({ type: 'calibRef', camId: this.camId, image: { w: this.aw, h: this.ah, data: encodeGray(this.blur) } });
    }

    if (ev.type === 'moved') {
      this.moved = true;
      this.onEvent({ type: 'moved', camId: this.camId, pixels: ev.pixels });
      return;
    }

    if (ev.type === 'removal') {
      const at = ev.at && this.map ? this.map.toBoard(ev.at) : null;
      this.onEvent({ type: 'removal', camId: this.camId, at });
      return;
    }

    if (ev.type !== 'dart') { this.onEvent({ ...ev, camId: this.camId }); return; }
    if (!this.H) { this.onEvent({ type: 'uncalibrated', camId: this.camId }); return; }

    // Feinstufe
    let tipN = ev.tip;
    let refined = false;
    let pxErr = this.fw / this.aw; // Unsicherheit der Grobstufe ≈ 1 Analysepixel
    let tipHidden = false;
    const roi = full.roi;
    if (prevFull && prevFull.roi === roi && prevFull.length === full.length && !roi.scaled) {
      const pxPerMm = 1 / Math.max(1e-6, this.mmPerPixel(ev.tip));
      // Spitze und Ende in Pixeln des Ausschnitts
      const r = refineTip(prevFull, full, roi.w, roi.h,
        { x: ev.tip.x * this.fw - roi.x, y: ev.tip.y * this.fh - roi.y }, { x: ev.tail.x * this.fw - roi.x, y: ev.tail.y * this.fh - roi.y }, 22, pxPerMm);
      // Verfeinerung darf die Spitze entlang des Darts verschieben (bis ca. Dartlänge), sonst verwerfen
      const coarseLen = Math.hypot((ev.tip.x - ev.tail.x) * this.fw, (ev.tip.y - ev.tail.y) * this.fh);
      if (r && Math.hypot(r.tip.x + roi.x - ev.tip.x * this.fw, r.tip.y + roi.y - ev.tip.y * this.fh) < Math.max(20, coarseLen)) {
        tipN = { x: (r.tip.x + roi.x) / this.fw, y: (r.tip.y + roi.y) / this.fh };
        refined = true;
        pxErr = r.errPx;
        tipHidden = r.tipHidden;
      }
    }
    const tip = this.map.toBoard(tipN);
    const tail = this.map.toBoard(ev.tail);
    const mmPx = this.mmPerPixel(tipN);
    this.lastDart = { img: tipN, imgTail: ev.tail };
    this.dartSeq = (this.dartSeq || 0) + 1;
    this.onEvent({
      type: 'dart',
      camId: this.camId,
      id: `${EV_NONCE}-${this.dartSeq}`, // eindeutig je Meldung (Schutz gegen doppelte Zustellung)
      tip,
      tail,
      confidence: ev.confidence,
      elongation: ev.elongation,
      pixels: ev.pixels,
      refined,
      errMm: +(pxErr * mmPx).toFixed(2),
      mmPerPx: +mmPx.toFixed(3),
      cameraMoved: this.moved,
      tipHidden,
      motionAt: this.lastMotionAt,
      detectedAt: now,
      imgTip: tipN,
      imgTail: ev.tail,
    });
  }
}

/**
 * Rechteck (Feinstufen-Pixel) um den Kreis mit radiusMm um das Bull, aus der Abbildung Scheibe → Bild
 * (Homographie Hinv oder Funktion, z. B. mit Fischauge-Korrektur).
 * Mit 12 px Rand, auf das Bild begrenzt; null, wenn die Scheibe nicht sinnvoll im Bild liegt.
 */
export function roiFor(toImage, fw, fh, radiusMm) {
  const proj = typeof toImage === 'function' ? toImage : (q) => applyHomography(toImage, q);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let k = 0; k < 72; k++) {
    const a = (k * Math.PI) / 36;
    const p = proj({ x: Math.cos(a) * radiusMm, y: Math.sin(a) * radiusMm });
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
    x0 = Math.min(x0, p.x * fw); x1 = Math.max(x1, p.x * fw);
    y0 = Math.min(y0, p.y * fh); y1 = Math.max(y1, p.y * fh);
  }
  const pad = 12;
  const x = Math.max(0, Math.floor(x0 - pad)), y = Math.max(0, Math.floor(y0 - pad));
  const w = Math.min(fw, Math.ceil(x1 + pad)) - x, h = Math.min(fh, Math.ceil(y1 + pad)) - y;
  return w >= 32 && h >= 32 ? { x, y, w, h } : null;
}
