// DartKamm – App-Steuerung (Hauptgerät, Zusatzkamera, Online, Schnittstelle)

import { scoreAt, seg, parseSegment, centerOf } from './board.js';
import { newId, isPossibleTotal, isRepeatedNext } from './game.js';
import { createGame, gameFromJSON, ATC_HIT_LABEL } from './atc.js';
import { CRICKET_NUMBERS } from './cricket.js';
import { isTrainingMode, describeTraining, trainingLobbyKey, TRAINING_MODES } from './training.js';
import { densityGrid, analyzeThrows } from './heatmap.js';
import { createBackup, parseBackup, mergeData, replaceData } from './backup.js';
import { MeasureLog } from './measure.js';
import { BoardView } from './boardview.js';
import { CameraNode } from './camera.js';
import { LocalCamSet } from './localcams.js';
import { calibrate } from './calibration.js';
import { FusionCollector, setWireRule, WIRE_RULES } from './fusion.js';
import { DeviceHub, CameraLink, OnlineMatch, WatchHub, WatchClient, MAX_VIEWERS, parseIceServers } from './net.js';
import { TARGETS, adapterFor } from './integrations.js';
import { VideoWall } from './videowall.js';
import { estimateVideoDelay, connectionQuality, DelayedQueue, isFrozen } from './videosync.js';
import { ExternalApi } from './api.js';
import { Speaker, phrase } from './speech.js';
import { CommitManager } from './commit.js';
import { BOT_LEVELS, botLevel, botName, botDart, bullThrow } from './bot.js';
import { BullOff } from './bulloff.js';
import { PlayerStore } from './players.js';
import { liveAverages, threeDartAvg, dartsNeeded, fmtAvg, speakAvg } from './average.js';
import { availableMetrics, seriesFor, compareFirstLast, movingAverage, fmtMetric, renderProgressChart } from './progress.js';
import { assessView } from './setupcheck.js';
import { makeMapping, lensText } from './lens.js';
import { placementFor, placementSvg } from './placement.js';
import { DartPad, padSegment } from './keypad.js';
import { installScrollAnchor } from './scrollanchor.js';
import { CameraRegistry, describe, lostScorers, checkOnly } from './camregistry.js';
import { CamCenter } from './camcenter.js';
import { zugang, isAdmin, loadZugang, createLink, openZugangDialog } from './zugang.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// ---------------------------------------------------------------------------
// Persistenz
// ---------------------------------------------------------------------------
const store = {
  get(key, fallback) {
    try { const v = localStorage.getItem('dartcam.' + key); return v === null ? fallback : JSON.parse(v); } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem('dartcam.' + key, JSON.stringify(value)); return true; } catch {
      // Privater Modus oder Speicher voll: nicht still verlieren, sondern einmal deutlich melden
      if (!store.warned) {
        store.warned = true;
        setTimeout(() => toast('Speichern auf diesem Gerät nicht möglich (Speicher voll oder privater Modus) – bitte Datensicherung erstellen', 6000), 0);
      }
      return false;
    }
  },
  remove(key) { try { localStorage.removeItem('dartcam.' + key); } catch { /* privat-Modus */ } },
};

const DEFAULT_SETTINGS = {
  speech: true,
  speechLang: 'en',     // 'en' | 'de' – nur die Ansagen, die Oberfläche bleibt deutsch
  speechLangV: 2,       // Stand der Voreinstellung (2 = Englisch)
  commitDelay: true,    // Korrekturfenster vor dem Werten
  avgSpeech: 'leg',     // Schnitt ansagen: 'off' | 'leg' | 'turn'
  commitSeconds: 5,
  fillMiss: true,
  sensitivity: 1,
  wireRule: 'streng', // Sicherheitsabstand zum Draht (js/fusion.js WIRE_RULES)
  camRes: '4k',       // Auflösung der eigenen Kamera (js/camera.js RESOLUTIONS)
  myName: '',
  peerHost: '', peerPort: '', peerPath: '', iceServers: '',
  wsUrl: '', webhookUrl: '', token: '', detectOnly: false,
  target: 'internal', // Ziel für die Punkte (siehe js/integrations.js)
  game: {
    startScore: 501, outMode: 'double', inMode: 'single', legsToWin: 1, players: ['Player 1', 'Player 2'],
    participants: [{ name: 'Player 1' }, { name: 'Player 2' }], starter: 'bull',
  },
};
const storedSettings = store.get('settings', {});
const settings = { ...DEFAULT_SETTINGS, ...storedSettings };
// Ansagen sind jetzt standardmäßig Englisch – einmalig auch auf Geräten mit älteren Einstellungen.
// Wer danach in den Einstellungen Deutsch wählt, behält Deutsch.
if (storedSettings.speechLangV !== 2) { settings.speechLang = 'en'; settings.speechLangV = 2; }
settings.game = { ...DEFAULT_SETTINGS.game, ...settings.game };
setWireRule(settings.wireRule);
if (!settings.game.participants) settings.game.participants = settings.game.players.map((name) => ({ name }));
// Standardnamen heißen jetzt „Player 1“, „Player 2“ … statt „Spieler 1“ … (selbst gewählte Namen bleiben)
const playerName = (n) => (typeof n === 'string' ? n.replace(/^Spieler(?= \d+$)|^Spieler$/, 'Player') : n);
settings.game.players = (settings.game.players || []).map(playerName);
if (settings.game.participants) settings.game.participants = settings.game.participants.map((p) => ({ ...p, name: playerName(p.name) }));
settings.myName = playerName(settings.myName);
const saveSettings = () => store.set('settings', settings);

let deviceId = store.get('deviceId', null);
if (!deviceId) { deviceId = Math.random().toString(36).slice(2, 10); store.set('deviceId', deviceId); }

const calibKey = (camDeviceId) => `calib.${camDeviceId || 'default'}`;
/** Kalibrierung laden: {points, ref?}. Ältere Versionen speicherten nur das Punkte-Array. */
function loadCalib(key) {
  const v = store.get(key, null);
  if (!v) return null;
  return Array.isArray(v) ? { points: v } : v;
}

// ---------------------------------------------------------------------------
// Hilfen
// ---------------------------------------------------------------------------
function toast(text, ms = 2500) {
  const t = $('#toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), ms);
}

const speaker = new Speaker(() => settings);

let wakeLock = null;
async function keepAwake(on) {
  try {
    if (on && 'wakeLock' in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { /* nicht unterstützt */ }
}
document.addEventListener('visibilitychange', () => {
  const visible = document.visibilityState === 'visible';
  if (master.inited) master.onVisibility(visible);
  if (camView.inited) camView.onVisibility(visible);
  if (!visible) return;
  if (master.localCam?.running || master.usbCams?.anyRunning() || camView.cam?.running) keepAwake(true);
  // iOS beendet die Kamera beim App-Wechsel manchmal ganz → neu starten (nicht im manuellen Dartmodus)
  if (master.playMode === 'camera') {
    master.reviveLocalCam();
    master.usbCams?.revive();
  }
  camView.reviveCam();
});

function showView(name) {
  $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + name));
  if (name === 'home') renderHomeResume();
  if (name === 'master') master.init();
  if (name === 'camera') camView.init();
  if (name === 'watch') watchView.init();
  // Zuschauer-Link behält seinen Code in der Adresse (sonst funktioniert Neuladen nicht mehr)
  const keep = name === 'watch' ? location.search : '';
  history.replaceState(null, '', name === 'home' ? location.pathname : `${location.pathname}${keep}#${name}`);
}

/** Gespeichertes laufendes Spiel (für „Spiel fortsetzen“ auf dem Startbildschirm), ohne es zu laden. */
function savedMatchInfo() {
  if (master.inited) {
    const g = master.game;
    return master.mode === 'local' && master.matchInProgress() ? { players: g.state.players.map((p) => p.name), config: g.config } : null;
  }
  const m = store.get('match', null);
  if (!m || m.v !== 1 || !m.game?.config || !(Date.now() - (m.savedAt || 0) < 12 * 3600e3) || !m.game.actions?.length) return null;
  return { players: (m.game.config.players || []).map(String), config: m.game.config };
}

function renderHomeResume() {
  const info = savedMatchInfo();
  const btn = $('#btn-home-resume');
  if (!btn) return;
  btn.hidden = !info;
  if (!info) return;
  const c = info.config;
  const what = master.historyModeName({ ...c, mode: c.mode || 'x01' });
  $('#home-resume-info').textContent = `${what} · ${info.players.slice(0, 4).join(' – ')} · ${master.playMode === 'manual' ? 'Manueller Dartmodus' : 'Kameramodus'}`;
}

/** „3840×2160“ → „4K (3840×2160)“ für die Anzeige. */
function resLabel(res) {
  const [w, h] = String(res || '').split('×').map(Number);
  if (!w || !h) return res || '';
  const long = Math.max(w, h);
  return `${long >= 3800 ? '4K' : long >= 1900 ? 'Full HD' : long >= 1270 ? 'HD' : 'klein'} (${res})`;
}

function fillCameraSelect(select, current) {
  return CameraNode.listCameras().then((cams) => {
    select.replaceChildren(new Option('Rückkamera (Standard)', ''));
    cams.forEach((c, i) => select.appendChild(new Option(c.label || `Kamera ${i + 1}`, c.deviceId)));
    if (current) select.value = current;
  }).catch(() => {});
}

/** Zeichnet Kalibrier-Ringe und letzten Treffer über das Live-Video. */
function drawOverlay(canvas, video, cam) {
  const r = video.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const cw = Math.round(r.width * dpr), ch = Math.round(r.height * dpr);
  if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!cam.Hinv || !video.videoWidth) return;
  // object-fit: contain → Bildbereich berechnen
  const vr = video.videoWidth / video.videoHeight;
  const cr = canvas.width / canvas.height;
  let w = canvas.width, h = canvas.height, ox = 0, oy = 0;
  if (vr > cr) { h = w / vr; oy = (canvas.height - h) / 2; } else { w = h * vr; ox = (canvas.width - w) / 2; }
  const P = (x, y) => { const p = cam.boardToImage({ x, y }); return [ox + p.x * w, oy + p.y * h]; };
  ctx.strokeStyle = 'rgba(0,255,255,0.85)';
  ctx.lineWidth = 2 * dpr;
  for (const rad of [170, 107, 15.9]) {
    ctx.beginPath();
    for (let a = 0; a <= 360; a += 6) {
      const t = (a * Math.PI) / 180;
      const [x, y] = P(Math.sin(t) * rad, -Math.cos(t) * rad);
      a ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.stroke();
  }
  if (cam.lastDart) {
    ctx.fillStyle = '#ff3b30';
    ctx.beginPath();
    ctx.arc(ox + cam.lastDart.img.x * w, oy + cam.lastDart.img.y * h, 5 * dpr, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffcc00';
    ctx.beginPath();
    ctx.moveTo(ox + cam.lastDart.img.x * w, oy + cam.lastDart.img.y * h);
    ctx.lineTo(ox + cam.lastDart.imgTail.x * w, oy + cam.lastDart.imgTail.y * h);
    ctx.stroke();
  }
}

// ===========================================================================
// Hauptgerät
// ===========================================================================
const master = {
  inited: false,
  game: null,
  mode: 'local', // 'local' | 'online' | 'detect'
  online: null,
  myIndex: 0,
  cams: new Map(),   // camId → {name, calibrated, local}
  selected: -1,      // ausgewählter Dart zur Korrektur
  detectTurn: [],
  lastTakeout: 0,
  apiLog: [],

  init() {
    if (this.inited) return;
    this.inited = true;
    this.board = new BoardView($('#board'), { onTap: (s, p) => this.onBoardTap(s, p) });
    this.fusion = new FusionCollector({
      windowMs: 900,
      expectedCams: () => this.scoringCamIds().length || 1, // nur aktivierte, kalibrierte Wertungs-/Kontrollkameras
      onResult: (res, dets) => this.onFusedDart(res, dets),
      // Uhr der Kamera (Zusatzgerät: per Ping abgeglichen; Kameras an diesem Gerät: dieselbe Uhr; unbekannt → null)
      clockOffset: (id) => { const c = this.cams.get(id); if (!c || c.local || c.extra) return 0; return this.clockOffset.has(id) ? this.clockOffset.get(id) : null; },
      // Späte Meldung zu einem schon gewerteten Dart: kein zweiter Dart. Weicht sie ab → Hinweis, nichts geraten.
      onLate: (d, info) => {
        const name = this.cams.get(d.camId)?.name || 'Kamera';
        this.logApi(`${name}: späte Meldung dem letzten Dart zugeordnet${info.agrees ? '' : ' – sieht ihn woanders'}`);
        if (!info.agrees) toast(`${name} sieht den letzten Dart woanders – bitte prüfen und bei Bedarf antippen zum Korrigieren`, 5000);
      },
      onDrop: (d, why) => this.logApi(`${this.cams.get(d.camId)?.name || 'Kamera'}: Meldung verworfen (${why === 'duplicate' ? 'doppelt zugestellt' : 'veraltet'})`),
    });
    this.registry = new CameraRegistry(store); // Rolle, Ein/Aus, Livebild je Kamera, bekannte Zusatzgeräte
    this.compStopped = new Set(); // Zusatzgeräte, deren Aufnahme vom iPad angehalten wurde (aber aktiviert)
    this.clockOffset = new Map(); // camId → Uhrdifferenz (Kamera minus iPad) in ms
    this.camHints = new Map();    // Dart-ID → was jede Kamera gesehen hat
    this.remoteTiles = new Map(); // camId → Live-Bild-Kachel einer Zusatzkamera
    const tileLoop = () => { this.drawRemoteOverlays(); requestAnimationFrame(tileLoop); };
    requestAnimationFrame(tileLoop);
    this.lostCams = new Set();
    this.measure = new MeasureLog({ load: () => store.get('measure', null), save: (d) => store.set('measure', d) });
    this.speaker = speaker;
    this.commits = new CommitManager({
      getDelayMs: () => (settings.commitDelay ? Math.min(30, Math.max(1, Number(settings.commitSeconds) || 5)) * 1000 : 0),
      emit: (type, payload) => {
        // Aufnahme an das gewählte Ziel: über die eigene Schnittstelle mit Bestätigung, sonst wie bisher
        if (type === 'turn_completed' && this.integration?.id === 'dartkamm_api') this.integration.submitTurn(payload);
        else this.api.send(type, payload);
        if (type === 'turn_completed') this.watch?.event({ type: 'turn', score: payload.score, bust: payload.bust, darts: payload.darts, player: payload.player?.name });
        if (type === 'turn_completed') this.logApi(`gewertet: ${payload.bust ? 'Bust' : payload.score}${payload.corrected ? ' (korrigiert)' : ''}`);
        this.announceAverage(type, payload);
        if (type === 'turn_completed') { this.syncProfileThrows(); this.saveMatch(); }
        if (type === 'match_completed') this.btMatchEvent('end');
      },
      onCountdown: (st) => this.renderCountdown(st),
      onAdvance: () => this.advanceTurn(),
    });
    this.api = new ExternalApi({
      getMatchId: () => (this.mode === 'detect' ? this.detectMatchId : this.game?.config.id) || null,
      onCommand: (cmd, via) => this.onApiCommand(cmd, via),
      onStatus: (s) => { $('#api-status').textContent = s; const c = $('#chip-api'); c.hidden = s === 'aus'; c.classList.toggle('ok', s === 'verbunden'); this.renderStatus(); },
    });
    this.api.configure({ wsUrl: settings.wsUrl, webhookUrl: settings.webhookUrl, token: settings.token }, deviceId);
    this.setTarget(settings.target);
    setInterval(() => this.renderStatus(), 2000); // Verbindungen ändern sich auch ohne Spielaktion
    this.playerStore = new PlayerStore({ load: () => store.get('players', null), save: (d) => store.set('players', d) });
    this.mode = this.baseMode();
    this.restoreLocalGame({ announce: true });
    this.bindUi();
    this.bindNewGame();
    this.bindPlayers();
    this.applyPlayMode();
    this.render();
    this.maybeBot(); // wiederhergestelltes Spiel: der Bot kann gerade am Wurf sein
    // Manueller Dartmodus: keine Kopplung, keine Kamera, keine Kameraerlaubnis – erst beim Wechsel in den Kameramodus
    if (this.playMode === 'camera') this.initCameraServices();
  },

  // ---------- Zwei Modi: Kameramodus und Manueller Dartmodus (gleiche Spiel-Logik) ----------
  playMode: store.get('playMode', 'camera') === 'manual' ? 'manual' : 'camera',

  /** Lokal zählen oder „nur erkennen“ (Letzteres gibt es nur im Kameramodus). */
  baseMode() { return settings.detectOnly && this.playMode === 'camera' ? 'detect' : 'local'; },

  /** Alles, was Kameras braucht: Kopplung mit Zusatzgeräten, Kamera dieses Geräts, USB-Kameras, Bluetooth. Einmalig. */
  initCameraServices() {
    if (this.camServicesOn) return;
    this.camServicesOn = true;
    this.openHub();
    fillCameraSelect($('#local-cam-select'), store.get('localCamId', ''));
    this.initUsbCams();
    this.initCamCenter();
    this.initBluetooth();
  },

  /** Darstellung zum Modus: im manuellen Modus großes Tastenfeld, keine Kamera-Bedienung. */
  applyPlayMode() {
    const manual = this.playMode === 'manual';
    const view = $('#view-master');
    view.classList.toggle('manual-mode', manual);
    const btn = $('#btn-play-mode');
    btn.textContent = manual ? '✍︎ Manuell' : '📷 Kamera';
    btn.setAttribute('aria-label', `${manual ? 'Manueller Dartmodus' : 'Kameramodus'} – Modus wechseln`);
    // Einzelne Darts kommen im manuellen Modus aus dem großen Tastenfeld; der Dialog dient dort der Summen-Eingabe
    $('#btn-keypad').textContent = manual ? 'Σ Summe' : '⌨︎ Eingabe';
    // Tastenfeld, Knöpfe und Schnitt: im manuellen Modus in eine eigene Spalte (iPad quer: daneben, sonst darunter)
    const pad = $('#dart-pad-wrap'), actions = $('#actions'), avg = $('#avg-box');
    if (manual) {
      // zwei Spalten (iPad quer, iPhone quer): Schnitt links unter dem Spielstand; eine Spalte: unter dem Tastenfeld
      this.twoCols ||= matchMedia('(min-width: 861px), (orientation: landscape) and (max-height: 520px)');
      this.twoCols.onchange = () => this.applyPlayMode();
      $('#pad-panel').append(pad, actions);
      (this.twoCols.matches ? $('.score-panel') : $('#pad-panel')).append(avg);
      pad.open = true;
    } else {
      $('.score-panel').append(pad, actions, avg);
      pad.open = store.get('dartPadOpen', true) !== false;
    }
  },

  /** Ein Spiel läuft gerade (begonnen, nicht beendet)? */
  matchInProgress() {
    const st = this.game?.state;
    return !!st && !st.finished && (this.game.actions?.length > 0 || this.phase === 'bulloff');
  },

  /**
   * Modus wechseln. Das laufende Spiel bleibt erhalten (gleiche Spiel-Logik); mitten im Spiel wird nachgefragt.
   * Kameramodus → manuell: Kameras dieses Geräts anhalten (Auswahl bleibt), Kamera-Treffer werden nicht gewertet.
   */
  setPlayMode(mode, { ask = true } = {}) {
    mode = mode === 'manual' ? 'manual' : 'camera';
    if (mode === this.playMode) return true;
    if (mode === 'manual' && this.mode === 'online') { toast('Zuerst das Online-Spiel beenden'); return false; }
    const label = mode === 'manual' ? 'Manuellen Dartmodus' : 'Kameramodus';
    if (ask && this.matchInProgress() && !confirm(`Ein Spiel läuft. In den ${label} wechseln? Das Spiel bleibt erhalten und wird dort fortgesetzt.`)) return false;
    this.playMode = mode;
    store.set('playMode', mode);
    if (!this.inited) return true; // Rest erledigt init()
    if (mode === 'manual') {
      this.suspendCams();
      if (this.mode === 'detect') { this.mode = 'local'; this.detectTurn = []; this.restoreLocalGame(); }
    } else {
      if (this.mode === 'local' && settings.detectOnly) { this.mode = 'detect'; this.detectTurn = []; }
      if (this.camServicesOn) this.resumeCams();
      else this.initCameraServices();
    }
    this.applyPlayMode();
    this.render();
    toast(mode === 'manual' ? 'Manueller Dartmodus – Punkte über das Tastenfeld' : 'Kameramodus');
    return true;
  },

  /** Kameras dieses Geräts anhalten; die Auswahl („soll laufen“) bleibt gespeichert (für den manuellen Modus). */
  suspendCams() {
    if (this.localCam?.running) {
      const want = store.get('mainCamWant', false);
      this.stopLocalCam();
      store.set('mainCamWant', want);
    }
    this.usbCams?.suspend();
    keepAwake(false);
  },

  /** Zurück im Kameramodus: was vorher lief, wieder starten (Kameraerlaubnis ist dann schon erteilt). */
  resumeCams() {
    if (store.get('mainCamWant', false) && this.registry.prefs(this.mainCamId()).enabled && !this.localCam?.running) this.startLocalCam();
    this.usbCams?.resume();
  },

  /**
   * Weitere Kameras an diesem Gerät (USB-Webcams/Actioncams am Hub). Jede erkennt selbst; ihre Treffer laufen
   * wie die der Hauptkamera und der gekoppelten Zusatzkameras in dieselbe Auswertung (this.fusion).
   */
  initUsbCams() {
    const root = $('#usb-cams');
    if (!root || !navigator.mediaDevices?.getUserMedia) return;
    const camId = (s) => `${deviceId}-usb-${s.id}`;
    this.usbCams = new LocalCamSet({
      store,
      makeNode: (s, video) => new CameraNode({ camId: camId(s), video, onEvent: (ev) => this.onCameraEvent(ev), resolution: this.resFor(camId(s)) }),
      hooks: {
        camId,
        register: (s, node, info = {}) => {
          const id = camId(s);
          // Start über die Kachel/Anschließen = ausdrücklich gewollt → in der App aktiviert
          if (!this.registry.prefs(id).enabled) this.registry.set(id, { enabled: true });
          const c = this.cams.get(id) || { local: true, extra: true, moved: false, calibrated: false };
          Object.assign(c, { node, name: s.name }, info);
          this.cams.set(id, c);
          keepAwake(true);
          this.updateStreams();
          this.render();
        },
        unregister: (s) => { if (this.cams.delete(camId(s))) { this.updateStreams(); this.render(); } },
        calibrate: (node) => calibrate(node.snapshot(), node.calibration, node.lens),
        loadCalib: (k) => loadCalib(calibKey(k)),
        saveCalib: (k, rec) => store.set(calibKey(k), rec),
        removeCalib: (k) => store.remove(calibKey(k)),
        mainTrack: () => (this.localCam?.running ? this.localCam.track : null),
        mainDeviceId: () => (this.localCam?.running ? this.localCam.track?.getSettings?.().deviceId || null : null),
        drawOverlay,
        color: (id) => this.camColor(id),
        toast,
        settings: (s) => ({ sensitivity: settings.sensitivity, resolution: s ? this.resFor(camId(s)) : settings.camRes }),
        needsTap: () => this.showBackgroundWarning('Die USB-Kameras wurden von iOS angehalten und können nur nach einem Tipp wieder starten.', true),
      },
    });
    this.usbCams.mount(root);
    setInterval(() => { for (const c of this.cams.values()) if (c.extra && c.node) { c.fps = c.node.fps; c.res = c.node.resolutionText; } }, 2000);
    // Mit erteilter Kameraerlaubnis die gemerkten Kameras gleich starten (festes System: iPad anstecken, App öffnen).
    if (this.usbCams.slots.some((s) => s.want)) {
      Promise.resolve(navigator.permissions?.query({ name: 'camera' })).then((p) => {
        if (p?.state === 'granted') this.usbCams.revive();
      }).catch(() => {});
    }
  },

  // ---------- Alle Kameras: zentrale Kameraverwaltung (siehe js/camregistry.js, js/camcenter.js) ----------
  mainCamId() { return deviceId + '-local'; },
  usbCamId(s) { return `${deviceId}-usb-${s.id}`; },
  usbSlotOf(id) { return this.usbCams?.slots.find((s) => this.usbCamId(s) === id) || null; },
  /** Auflösung einer Kamera: eigene Einstellung, sonst die allgemeine. */
  resFor(id) { return this.registry?.prefs(id).res || settings.camRes; },

  /** Kameras, deren Treffer in die Auswertung gehen: aktiviert, Rolle Wertung/Kontrolle, kalibriert. */
  scoringCamIds() {
    return [...this.cams.entries()].filter(([id, c]) => c.calibrated && this.registry.scoring(id)).map(([id]) => id);
  },

  initCamCenter() {
    const root = $('#cam-center');
    if (!root) return;
    this.camCenter = new CamCenter({
      root, registry: this.registry, toast,
      source: {
        list: () => this.camEntries(),
        act: (id, op, arg) => this.camAct(id, op, arg),
        rescan: () => this.rescanCams(),
        addUsb: () => this.addUsbCam(),
        pairCode: () => $('#pair-code').textContent,
        showPairing: () => {
          const el = $('.pairing');
          el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          el?.classList.add('flash');
          setTimeout(() => el?.classList.remove('flash'), 1600);
        },
      },
    });
    this.camCenter.mount();
    this.scorerState = new Map();
    this.scorerLost = new Map(); // Name → seit wann ohne Bild
    setInterval(() => this.camTick(), 2000);
    // Kamera dieses Geräts wie beim letzten Mal wieder starten – nur mit bereits erteilter Kameraerlaubnis
    if (store.get('mainCamWant', false) && this.registry.prefs(this.mainCamId()).enabled && navigator.mediaDevices?.getUserMedia) {
      Promise.resolve(navigator.permissions?.query({ name: 'camera' })).then((p) => {
        if (p?.state === 'granted' && !this.localCam?.running) this.startLocalCam();
      }).catch(() => {});
    }
  },

  /** Alle Kameras mit dem tatsächlich gemeldeten Zustand (nichts geraten, nichts erfunden). */
  camEntries() {
    const now = Date.now();
    const out = [];
    const frameAge = (n) => (n?.running && n.lastFrameAt ? now - n.lastFrameAt : null);
    const resChanged = (cal, n) => !!(cal?.size?.w && n?.vw && (cal.size.w !== n.vw || cal.size.h !== n.vh));
    const calMeta = (cal) => (cal ? { at: cal.at || null, size: cal.size || null } : null);
    // Kamera dieses Geräts
    const mid = this.mainCamId();
    const n = this.localCam?.running ? this.localCam : null;
    const mc = this.cams.get(mid);
    const mcal = loadCalib(calibKey($('#local-cam-select').value || 'local'));
    out.push({
      id: mid, kind: 'main', name: mc?.defaultName || `${deviceLabel()} (dieses Gerät)`,
      present: !!n, running: !!n, starting: !!this.mainStarting, stopped: !n,
      video: !!n?.stream, stream: n?.stream || null, frames: null, fps: n?.fps || 0, lastFrameAge: frameAge(n),
      calibrated: n ? !!mc?.calibrated : !!mcal, moved: !!(n && mc?.moved), calib: calMeta(mcal), resChanged: resChanged(mcal, n),
      resText: n ? resLabel(n.resolutionText) : '',
      caps: { res: true, resDefault: settings.camRes, lock: true, calibHere: true, reref: true },
    });
    // USB-Kameras am Hub
    for (const s of this.usbCams?.slots || []) {
      const id = this.usbCamId(s);
      const r = this.usbCams.run(s.id);
      const node = r.state === 'running' ? r.node : null;
      const c = this.cams.get(id);
      const cal = loadCalib(calibKey(this.usbCams.calibKey(s)));
      out.push({
        id, kind: 'usb', name: s.name,
        present: !!node, running: !!node || !!s.want, starting: r.state === 'starting', stopped: !s.want && r.state === 'off',
        video: !!node?.stream, stream: node?.stream || null, frames: null, fps: node?.fps || 0, lastFrameAge: frameAge(node),
        calibrated: node ? !!c?.calibrated : !!cal, moved: !!(node && c?.moved), calib: calMeta(cal), resChanged: resChanged(cal, node),
        resText: node ? resLabel(node.resolutionText) : '',
        waitMsg: ['waiting', 'limit'].includes(r.state) ? r.msg : (s.want && r.state === 'off' ? 'Noch nicht gestartet – „Kamera verbinden“ tippen' : ''),
        error: r.state === 'error' ? (r.msg || 'Kamera konnte nicht gestartet werden') : null,
        caps: { res: true, resDefault: settings.camRes, lock: true, calibHere: true, reref: true, remove: true },
      });
    }
    // Zusatzgeräte (verbunden und bekannte, gerade nicht erreichbare)
    const seen = new Set();
    for (const [id, c] of this.cams) {
      if (c.local) continue;
      seen.add(id);
      const ack = c.active === false ? 'stopped' : c.active === true ? 'running' : null;
      const silent = c.lastStatusAt && now - c.lastStatusAt > 10000;
      out.push({
        id, kind: 'companion', name: c.name,
        present: true, running: ack !== 'stopped', ack, hidden: !!c.hidden,
        video: !!c.stream, stream: c.stream || null, frames: Number.isFinite(c.fps) ? c.fps : null, fps: c.fps || 0, lastFrameAge: null,
        calibrated: !!c.calibrated, moved: !!c.moved, rtt: Number.isFinite(c.rtt) ? c.rtt : null,
        calib: c.calibAt || c.calibSize ? { at: c.calibAt || null, size: c.calibSize || null } : null,
        resChanged: !!(c.calibrated && c.calibSize?.w && c.size?.w && (c.calibSize.w !== c.size.w || c.calibSize.h !== c.size.h)),
        resText: c.res ? resLabel(c.res) : '',
        error: silent ? 'Zusatzgerät antwortet nicht – Verbindung wird wiederhergestellt' : null,
        caps: { res: true, resDefault: null, lock: true, calibRemote: true, reref: true },
      });
    }
    for (const k of this.registry.known()) {
      if (seen.has(k.id) || k.kind !== 'companion') continue;
      out.push({ id: k.id, kind: 'companion', name: k.name || 'Zusatzgerät', present: false, running: false, video: false, stream: null, calibrated: false, calib: null, caps: { forget: true } });
    }
    // Wird die Kamera gerade wirklich für die Wertung benutzt?
    for (const e of out) {
      const role = this.registry.scoring(e.id);
      const st = describe({ ...e, enabled: true });
      e.used = role && e.present && e.running && e.video && e.calibrated && !e.moved && st.video === 'Bilder kommen an' ? role : null;
    }
    return out;
  },

  /** Befehle aus „Alle Kameras“ mit den vorhandenen Bausteinen ausführen. */
  async camAct(id, op, arg) {
    // Jeder Befehl gilt genau einer Kamera (feste Kennung). Unbekannte/entfernte Kennung → Fehler, nie eine andere Kamera.
    if (!this.isKnownCam(id)) throw new Error('Diese Kamera gibt es nicht mehr – Liste wird neu geladen');
    const slot = this.usbSlotOf(id);
    const kind = id === this.mainCamId() ? 'main' : slot ? 'usb' : 'companion';
    const present = kind !== 'companion' || this.cams.has(id);
    switch (op) {
      case 'enable':
        this.registry.set(id, { enabled: true });
        if (kind === 'companion') { if (present) await this.camAct(id, 'start'); }
        else await this.camAct(id, 'start');
        break;
      case 'disable':
        this.registry.set(id, { enabled: false });
        this.compStopped.delete(id);
        if (kind === 'companion') { if (present) this.sendCompanion(id, 'pause'); }
        else await this.camAct(id, 'stop');
        this.logApi(`${this.cams.get(id)?.name || id}: in der App deaktiviert`);
        break;
      case 'start':
        if (!this.registry.prefs(id).enabled) throw new Error('Kamera ist in der App deaktiviert');
        if (kind === 'main') { if (!this.localCam?.running && await this.startLocalCam()) store.set('mainCamWant', true); }
        else if (kind === 'usb') await this.usbCams.start(slot.id);
        else { this.compStopped.delete(id); this.sendCompanion(id, 'resume'); }
        break;
      case 'stop':
        if (kind === 'main') { if (this.localCam?.running) this.stopLocalCam(); }
        else if (kind === 'usb') this.usbCams.stop(slot.id);
        else { this.compStopped.add(id); if (present) this.sendCompanion(id, 'pause'); }
        break;
      case 'res':
        if (kind === 'main') { this.localCam?.setResolution(this.resFor(id)); if (this.localCam?.running) await this.startLocalCam(); }
        else if (kind === 'usb') { const r = this.usbCams.run(slot.id); r.node?.setResolution(this.resFor(id)); if (r.state === 'running') await this.usbCams.start(slot.id); }
        else if (arg) this.sendCompanion(id, 'res', arg);
        break;
      case 'lock':
        if (kind === 'main') await $('#btn-lock-cam').onclick();
        else if (kind === 'usb') await this.usbCams.lock(slot.id);
        else this.sendCompanion(id, 'lock');
        break;
      case 'reref':
        if (kind === 'main') { if (!this.localCam?.running) throw new Error('Zuerst die Kamera verbinden'); this.localCam.resetReference(); }
        else if (kind === 'usb') { const r = this.usbCams.run(slot.id); if (r.state !== 'running') throw new Error('Zuerst die Kamera verbinden'); r.node.resetReference(); }
        else this.sendCompanion(id, 'reset');
        toast('Neue Referenz (leere Scheibe)');
        break;
      case 'calibrate':
        if (kind === 'main') { if (!this.localCam?.running) throw new Error('Zuerst die Kamera verbinden'); await this.calibrateLocal(); }
        else if (kind === 'usb') { if (this.usbCams.run(slot.id).state !== 'running') throw new Error('Zuerst die Kamera verbinden'); await this.usbCams.calibrate(slot.id); }
        break;
      case 'rename': {
        const name = String(arg || '').trim().slice(0, 30);
        if (!name) break;
        if (kind === 'usb') { this.usbCams.rename(slot.id, name); this.registry.set(id, { name: '' }); }
        const c = this.cams.get(id);
        if (c) c.name = name;
        if (kind === 'companion') this.registry.remember(id, { kind: 'companion', name });
        break;
      }
      case 'remove':
        if (kind === 'usb') await this.usbCams.remove(slot.id);
        break;
      default: break; // 'prefsChanged', 'forget': nur neu zeichnen
    }
    this.updateStreams();
    this.render();
  },

  /** Kamera mit dieser festen Kennung bekannt? (Kamera dieses Geräts, USB-Platz, verbundenes oder gemerktes Zusatzgerät) */
  isKnownCam(id) {
    if (typeof id !== 'string' || !id) return false;
    return id === this.mainCamId() || !!this.usbSlotOf(id) || this.cams.has(id) || this.registry.known().some((k) => k.id === id);
  },

  sendCompanion(id, cmd, value) {
    if (!this.cams.has(id)) throw new Error('Zusatzgerät ist nicht verbunden');
    this.hub?.send(id, { t: 'cmd', cmd, value });
  },

  async rescanCams() {
    fillCameraSelect($('#local-cam-select'), store.get('localCamId', ''));
    if (this.usbCams) { await this.usbCams.listDevices(); this.usbCams.onDeviceChange(); }
    this.hub?.broadcast({ t: 'ping', a: Date.now() });
  },

  async addUsbCam() {
    if (!this.usbCams) { toast('Dieser Browser erlaubt keinen Kamerazugriff'); return; }
    const s = this.usbCams.add();
    if (s) { await this.usbCams.start(s.id); this.camCenter?.render(); }
  },

  /** Alle 2 s: Status aktualisieren und warnen, wenn eine Wertungskamera kein Bild mehr liefert. */
  camTick() {
    const list = this.camEntries();
    const now = new Map(list.map((e) => [e.id, { name: this.registry.prefs(e.id).name || e.name, ok: e.used === 'score', wanted: this.registry.scoring(e.id) === 'score' }]));
    const lost = lostScorers(this.scorerState, now);
    this.scorerState = now;
    let changed = false;
    for (const name of lost) {
      this.scorerLost.set(name, Date.now());
      changed = true;
      toast(`⚠️ Wertungskamera „${name}“ liefert kein Bild mehr – ihre Treffer fehlen`, 6000);
      this.logApi(`Wertungskamera ohne Bild: ${name} (es wird nicht still auf eine andere Kamera umgestellt)`);
      this.api.send('connection_lost', { component: 'camera', camera: { name }, reason: 'Wertungskamera liefert kein Bild' });
    }
    // Warnung endet, wenn die Kamera wieder wertet oder der Nutzer sie deaktiviert/umgestellt hat
    for (const name of [...this.scorerLost.keys()]) {
      const e = [...now.values()].find((v) => v.name === name);
      if (!e || e.ok || !e.wanted) { this.scorerLost.delete(name); changed = true; }
    }
    if (changed) this.render();
    this.camCenter?.render();
  },

  /**
   * Bluetooth (Kamerasteuerung, Zubehör, Tasten/Fußpedale) – getrennt vom Video und von der Erkennung.
   * Wird nachgeladen; jeder Fehler bleibt in diesem Abschnitt, Kameras, Erkennung und Spiel laufen weiter.
   */
  async initBluetooth() {
    const root = $('#bt-section');
    if (!root) return;
    try {
      const { mountBluetooth } = await import('./bt/ui.js');
      this.bt = await mountBluetooth({
        root, store, toast,
        getCams: () => [...this.cams.entries()].map(([id, c]) => ({ id, name: c.name })),
        // gleiche Wege wie die Knöpfe – mit allen Prüfungen (Bot am Wurf, Rückfrage offen …)
        actions: {
          next: () => $('#btn-next').click(),
          undo: () => $('#btn-undo').click(),
          commit: () => { if (!$('#commit-bar').hidden) $('#btn-commit-now').click(); },
        },
        isBlocked: () => !!document.querySelector('dialog[open], .calib-overlay'),
      });
    } catch (e) {
      console.warn('Bluetooth-Verwaltung nicht geladen', e);
      root.innerHTML = '<p class="muted small">Bluetooth-Verwaltung konnte nicht geladen werden. Kameras, Erkennung und Spiel laufen normal weiter.</p>';
    }
  },

  /** Spielbeginn/-ende an Bluetooth-Kameras melden (optional „Aufnahme mit dem Spiel“). Nie blockierend. */
  btMatchEvent(kind) {
    try { const id = this.game?.config?.id; if (id) this.bt?.matchEvent(kind, id); } catch { /* Bluetooth darf das Spiel nie stören */ }
  },

  /** Einstellungen für ein lokales Spiel – Spielerliste immer aus den Teilnehmern. */
  localConfig() {
    const parts = settings.game.participants?.length ? settings.game.participants : [{ name: 'Player 1' }];
    return { ...settings.game, participants: parts, players: parts.map((p) => p.name) };
  },

  /** Lokales Spiel einrichten: gespeichertes Spiel (nach Neuladen) fortsetzen, sonst neues Spiel. */
  restoreLocalGame({ announce = false } = {}) {
    this.phase = 'game';
    this.bull = null;
    const saved = this.mode === 'local' ? this.loadMatch() : null;
    if (saved) {
      this.newLocalGame(saved.matchCfg, { silent: true });
      this.game = saved.game;
      this.participants = saved.participants;
      this.matchCfg = saved.matchCfg;
      this.series = saved.series;
      if (saved.committed) this.commits.committed.set(saved.committed[0], saved.committed[1]);
      if (announce) toast('Laufendes Spiel wiederhergestellt');
      this.api?.send('game_started', { config: this.game.config, participants: this.participants, resumed: true });
      return true;
    }
    const cfg = this.localConfig();
    this.participants = cfg.participants.map((p) => ({ ...p }));
    this.matchCfg = cfg;
    this.newLocalGame(cfg);
    return false;
  },

  /** Laufendes lokales Spiel sichern – Safari lädt Seiten im Hintergrund gern neu. */
  saveMatch() {
    if (this.mode !== 'local' || !this.game) return;
    if (this.phase !== 'game' || this.game.state.finished) { store.remove('match'); return; }
    const view = this.turnView();
    store.set('match', {
      v: 1, savedAt: Date.now(), game: this.game.toJSON(), participants: this.participants, matchCfg: this.matchCfg,
      committed: this.commits.isCommitted(view) ? [view.key, view.signature] : null,
      series: this.series || null,
    });
  },

  loadMatch() {
    const m = store.get('match', null);
    if (!m || m.v !== 1 || !m.game || !(Date.now() - (m.savedAt || 0) < 12 * 3600e3)) return null;
    try {
      if (Array.isArray(m.game.config?.players)) m.game.config.players = m.game.config.players.map(playerName);
      const game = gameFromJSON(m.game);
      const parts = (Array.isArray(m.participants) ? m.participants : []).map((p) => ({ ...p, name: playerName(p.name) }));
      if (game.state.finished || parts.length !== game.state.players.length) return null;
      const series = Array.isArray(m.series) && m.series.length === parts.length && m.series.every((x) => Number.isInteger(x) && x >= 0) ? m.series : null;
      return { game, participants: parts.map((p) => ({ ...p })), matchCfg: m.matchCfg || game.config, committed: Array.isArray(m.committed) ? m.committed : null, series };
    } catch { return null; }
  },

  // ---------- Ziel-Plattform (Adapter) und Statusanzeigen ----------
  setTarget(t) {
    settings.target = TARGETS.some((x) => x.id === t) ? t : 'internal';
    this.integration = adapterFor(settings.target, {
      transport: this.api,
      getState: () => (this.mode === 'detect' || !this.game ? null : { matchId: this.game.config.id, players: this.game.summary().players.map((p) => ({ name: p.name, score: p.score })) }),
      log: (l) => this.logApi(l),
      onChange: () => this.renderStatus(),
    });
    this.renderStatus();
  },

  /** Fünf getrennte Anzeigen: Erkennung, Punkteberechnung, Ziel-App, Live-Video, Gegner. */
  renderStatus() {
    const panel = $('#status-panel');
    if (!panel || !this.integration) return;
    const row = (key, state, text, title = '') => {
      const el = panel.querySelector(`[data-st=${key}]`);
      el.className = `st-${state}`;
      el.querySelector('span').textContent = text;
      el.title = title;
    };
    // 1) Kamera-Erkennung
    const cams = [...this.cams.values()];
    const calibrated = cams.filter((c) => c.calibrated && !c.moved);
    const remote = cams.filter((c) => !c.local);
    if (!cams.length) row('cam', 'off', 'Keine Kamera aktiv');
    else if (!calibrated.length) row('cam', 'warn', cams.some((c) => c.moved) ? 'Kamera verschoben – neu kalibrieren' : 'Kamera nicht kalibriert');
    else {
      const parts = ['Kamerasystem bereit', 'Dart-Erkennung aktiv'];
      if (remote.length) parts.push(remote.length === 1 ? `${remote[0].name || 'iPhone'} verbunden` : `${remote.length} Zusatzkameras verbunden`);
      const hidden = remote.filter((c) => c.hidden);
      if (this.bgLimited || hidden.length) parts.push('Hintergrundbetrieb eingeschränkt');
      row('cam', this.bgLimited || hidden.length ? 'warn' : 'ok', parts.join(' · '), hidden.length ? `Im Hintergrund (erkennt nicht): ${hidden.map((c) => c.name).join(', ')}` : '');
    }
    // 2) Punkteberechnung
    if (this.mode === 'detect') row('score', 'warn', 'Nur Erkennung – Punkte zählt das empfangende Programm');
    else row('score', 'ok', 'Punkteberechnung aktiv');
    // 3) Ziel-App
    const t = this.integration.status();
    row('target', t.state === 'unavailable' ? 'error' : t.state, t.text, t.detail);
    // 4) Live-Video
    const streams = this.streamList();
    const sending = (this.online?.calls?.size || 0) + (this.watch?.viewers?.size ? streams.length : 0);
    if (sending) row('video', 'ok', `Live-Übertragung aktiv · ${streams.length} Perspektive${streams.length === 1 ? '' : 'n'}${streams.length > 1 ? ' · Zweite Perspektive verfügbar' : ''}`);
    else row('video', streams.length ? 'off' : 'off', streams.length > 1 ? 'Live-Übertragung aus · Zweite Perspektive verfügbar' : 'Live-Übertragung aus');
    // 5) Gegner
    if (this.mode === 'online' && this.online?.connected) row('opponent', 'ok', `Verbunden mit ${this.online.remoteName || 'Gegner'}`);
    else if (this.opponentLost) row('opponent', 'error', 'Verbindung zum Gegner unterbrochen');
    else if (this.watch?.viewers?.size) row('opponent', 'ok', `${this.watch.viewers.size} Zuschauer verbunden`);
    else row('opponent', 'off', 'Kein Online-Spiel');
    // Abweichung beim Spielstand (Schnittstelle)
    const c = this.integration.conflict;
    $('#sync-conflict').hidden = !c;
    if (c) $('#sync-conflict-text').textContent = c.text;
    this.renderTargetInfo();
  },

  renderTargetInfo() {
    const box = $('#target-info');
    if (!box) return;
    const st = this.integration.status();
    const alt = ['dartcounter', 'dartsscorer180'].includes(this.integration.id)
      ? '<p><b>Was stattdessen geht:</b> DartKamm zählt selbst (lokal oder online gegen DartKamm-Spieler). Spielt dein Gegner in der anderen App, kann er über den <b>Zuschauer-Link</b> (Tab Online) deine Scheibe live sehen – die Punkte trägst du dort weiterhin selbst ein. Die Ansage nennt jede Aufnahme, das macht die Eingabe schnell.</p>'
      : '';
    box.innerHTML = `<p class="st-${st.state === 'unavailable' ? 'error' : st.state}"><b>${escapeHtml(st.text)}</b></p>${st.detail ? `<p>${escapeHtml(st.detail)}</p>` : ''}${alt}`;
  },

  // ---------- UI ----------
  bindUi() {
    $('#btn-next').onclick = () => {
      if (this.canContinueMatch()) return this.continueMatch();
      this.action({ kind: 'next' });
    };
    $('#match-stats').onclick = (e) => {
      const step = e.target.closest('[data-rlegs]');
      if (step) {
        this.rematchLegs = Math.min(21, Math.max(1, (this.rematchLegs || 1) + Number(step.dataset.rlegs)));
        this.renderMatchStats();
        return;
      }
      if (e.target.closest('#btn-rematch')) this.continueMatch();
    };
    $('#btn-keypad').onclick = () => {
      if (this.isBotTurn()) return toast('Der Bot ist am Wurf');
      keypad.open(this.selected >= 0 ? `Dart ${this.selected + 1} korrigieren` : 'Dart eintragen', (s) => this.manualDart(s), {
        allowTotal: this.selected < 0 && this.allowsTotal(),
        remaining: () => this.game.currentPlayer.score,
        minCheckoutDarts: (score) => this.game.minCheckoutDarts(score),
        onTotal: (t, d) => this.enterTotal(t, d),
      });
    };
    this.dartPad = new DartPad($('#dart-pad'), {
      onDart: (s) => this.manualDart(s),
      onError: (msg) => toast(msg),
      canEnter: () => {
        if (this.phase === 'bulloff') return 'Beim Ausbullen auf der Scheibe die Stelle antippen oder „Daneben“';
        if (this.isBotTurn()) return 'Der Bot ist am Wurf';
        return null;
      },
    });
    const padWrap = $('#dart-pad-wrap');
    padWrap.open = store.get('dartPadOpen', true) !== false;
    padWrap.ontoggle = () => store.set('dartPadOpen', padWrap.open);
    $('#btn-undo').onclick = () => {
      if (this.isBotTurn() && this.phase === 'game') return toast('Der Bot ist am Wurf – Rückgängig nach seinem Zug');
      this.action({ kind: 'undo' });
    };
    $('#btn-new-game').onclick = () => this.openNewGame();
    $('#btn-settings').onclick = () => openSettings();
    $('#btn-zugang').onclick = () => openZugangDialog({ renderQr, toast });
    $('#btn-pair-freigabe').onclick = () => this.pairFreigabe();
    $('#btn-players').onclick = () => this.openPlayers();
    $('#btn-avg-calc').onclick = () => this.openCalc();
    $('#btn-heat-game').onclick = () => {
      const i = this.game.state.turn.player;
      const name = this.game.state.players[i].name;
      this.openHeatmap({ title: `Treffer-Heatmap – ${name} (dieses Spiel)`, points: this.game.state.dartLog.filter((e) => e.player === i) });
    };
    $$('[data-backup]').forEach((b) => { b.onclick = () => (b.dataset.backup === 'save' ? saveBackup() : $('#backup-file').click()); });
    $('#backup-file').onchange = (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) loadBackup(f); };
    $('#btn-bull-miss').onclick = () => { if (!this.isBotTurn()) this.bullRecord({ point: null, source: 'manual' }); };
    $('#btn-bull-undo').onclick = () => { clearTimeout(this.bullStartTimer); if (this.bull?.undo()) this.afterChange(); };
    $('#btn-bull-again').onclick = () => this.bullRethrow();
    $('#btn-bull-manual').onclick = () => {
      const box = $('#bulloff-choose');
      box.hidden = !box.hidden;
      box.innerHTML = this.participants.map((p, i) => `<button type="button" class="btn small" data-first="${i}">${escapeHtml(p.name)} beginnt</button>`).join('');
    };
    $('#bulloff-choose').onclick = (e) => {
      const b = e.target.closest('[data-first]');
      if (b) { $('#bulloff-choose').hidden = true; this.bullDecided(Number(b.dataset.first), false); }
    };
    $$('#turn-darts .dart-box').forEach((b) => {
      b.onclick = () => {
        const i = Number(b.dataset.i);
        if (this.mode !== 'detect' && this.game.state.turn.total != null) return toast('Summen-Eingabe: mit „Rückgängig“ zurücknehmen und neu eintragen', 4000);
        this.selected = this.selected === i ? -1 : i;
        this.render();
        if (this.selected >= 0) toast(this.playMode === 'manual' ? `Dart ${i + 1} korrigieren: neuen Wert im Tastenfeld tippen` : `Dart ${i + 1}: Tippe auf die Scheibe oder ins Tastenfeld`);
      };
    });
    // Besuch über dem Tastenfeld: Dart antippen = korrigieren (wie die Felder oben)
    $('#visit-sum').onclick = (e) => {
      const b = e.target.closest('[data-vi]');
      if (b) $(`#turn-darts .dart-box[data-i="${b.dataset.vi}"]`)?.click();
    };
    $('#btn-play-mode').onclick = () => this.setPlayMode(this.playMode === 'manual' ? 'camera' : 'manual');
    // Caller (Ansagen) mit einem Tipp an/aus – gleiche Einstellung wie „Punkte ansagen“ unter ⚙︎
    $('#btn-caller').onclick = () => {
      settings.speech = !settings.speech;
      saveSettings();
      if (!settings.speech) { try { window.speechSynthesis?.cancel(); } catch { /* nicht verfügbar */ } }
      this.renderCaller();
      toast(settings.speech ? '🔊 Caller an' : '🔇 Caller aus');
    };
    this.renderCaller();
    $$('.tab').forEach((t) => {
      t.onclick = () => {
        $$('.tab').forEach((x) => x.classList.toggle('active', x === t));
        $$('.tab-body').forEach((x) => x.classList.toggle('active', x.dataset.tab === t.dataset.tab));
      };
    });
    $('#uncertain-choices').onclick = (e) => {
      const b = e.target.closest('[data-guess]');
      if (b) this.resolveUnknown(b.dataset.guess);
    };
    $('#btn-commit-now').onclick = () => this.commits.commitNow(this.turnView());
    $('#btn-commit-pause').onclick = () => this.commits.pause();
    $('#measure-active').onchange = (e) => {
      this.measure.setActive(e.target.checked, $('#measure-label').value.trim());
      toast(e.target.checked ? 'Messmodus an – jeder Dart wird protokolliert' : 'Messmodus aus');
      this.renderMeasure();
    };
    $('#measure-label').value = this.measure.label;
    $('#measure-label').onchange = (e) => this.measure.setActive(this.measure.active, e.target.value.trim());
    $('#wire-rule').onchange = (e) => this.setWireRule(e.target.value);
    $('#btn-wire-apply').onclick = () => this.setWireRule(this.measure.wireReport().recommend);
    $('#btn-measure-export').onclick = () => this.exportMeasure();
    $('#btn-measure-clear').onclick = () => {
      if (confirm('Alle Messdaten auf diesem Gerät löschen?')) { this.measure.clear(); this.renderMeasure(); toast('Messdaten gelöscht'); }
    };
    $('#btn-lock-cam').onclick = async () => {
      if (!this.localCam?.running) return toast('Zuerst die Kamera starten');
      const locked = await this.localCam.lockCameraSettings();
      toast(locked.length ? `Gesperrt: ${locked.map((k) => ({ exposureMode: 'Belichtung', whiteBalanceMode: 'Weißabgleich', focusMode: 'Fokus' }[k])).join(', ')}` : 'Dieser Browser erlaubt kein Sperren – Helligkeitsausgleich ist aktiv', 4000);
    };
    $('#btn-local-cam').onclick = () => this.toggleLocalCam();
    // Aufstellungs-Empfehlung: beim Öffnen auf die Zahl der verbundenen Kameras voreinstellen
    $('#placement').addEventListener('toggle', (e) => {
      if (!e.target.open) return;
      if (!this.placementTouched) $('#placement-n').value = String(Math.min(6, Math.max(2, this.cams.size)));
      this.renderPlacement();
    });
    $('#placement-n').onchange = () => { this.placementTouched = true; this.renderPlacement(); };
    $('#btn-local-calib').onclick = () => this.calibrateLocal();
    $('#btn-reref').onclick = () => this.resetCameras(true);
    $('#local-cam-select').onchange = (e) => {
      store.set('localCamId', e.target.value);
      if (this.localCam?.running) this.startLocalCam();
    };

    // Online
    $('#online-name').value = settings.myName || '';
    $('#btn-host').onclick = () => this.startOnline('host');
    $('#btn-join').onclick = () => this.startOnline('join', $('#join-code').value.trim());
    $('#btn-quick').onclick = () => this.startOnline('quick');
    $('#btn-leave').onclick = () => this.leaveOnline();
    const sendChat = () => {
      const text = $('#chat-input').value.trim();
      if (!text || !this.online) return;
      this.online.send({ t: 'chat', text });
      this.addChat(settings.myName || 'Ich', text);
      $('#chat-input').value = '';
    };
    $('#btn-chat').onclick = sendChat;
    $('#chat-input').onkeydown = (e) => { if (e.key === 'Enter') sendChat(); };

    // Ziel für die Punkte
    $('#api-target').innerHTML = TARGETS.map((t) => `<option value="${t.id}">${escapeHtml(t.name)}</option>`).join('');
    $('#api-target').value = settings.target;
    $('#api-target').onchange = (e) => { this.setTarget(e.target.value); saveSettings(); };
    $$('#sync-conflict [data-resolve]').forEach((b) => { b.onclick = () => { this.integration.resolve?.(b.dataset.resolve); this.renderStatus(); }; });
    $('#btn-bg-ok').onclick = () => { $('#bg-warning').hidden = true; this.bgLimited = false; this.renderStatus(); };
    $('#btn-bg-restart').onclick = async () => {
      // ein Tipp startet alles neu, was vorher lief: Hauptkamera und die Kameras am USB-Hub
      const mainOk = this.localCam && this.cams.has(this.localCam.camId) ? await this.startLocalCam() : true; // lief vorher (Eintrag bleibt beim Anhalten durch iOS)
      if (this.usbCams?.slots.some((sl) => sl.want)) await this.usbCams.startAll();
      const usbOk = !this.usbCams || this.usbCams.slots.every((sl) => !sl.want || this.usbCams.run(sl.id).state === 'running');
      if (mainOk && usbOk) { $('#bg-warning').hidden = true; this.bgLimited = false; this.renderStatus(); }
    };
    // Live-Video des Gegners und Zuschauer-Link
    this.remoteWall = new VideoWall($('#remote-wall'), { emptyText: 'Warte auf das Kamerabild des Gegners …' });
    $('#btn-remote-layout').onclick = (e) => { const side = this.remoteWall.layout !== 'side'; this.remoteWall.setLayout(side ? 'side' : 'main'); e.target.textContent = side ? 'Großes Bild' : 'Nebeneinander'; };
    $('#btn-watch').onclick = () => this.startWatch();
    $('#btn-watch-stop').onclick = () => this.stopWatch();
    $('#btn-watch-copy').onclick = async () => { try { await navigator.clipboard.writeText($('#watch-url').value); toast('Link kopiert'); } catch { $('#watch-url').select(); toast('Link markiert – jetzt kopieren'); } };

    // Schnittstelle
    $('#api-ws').value = settings.wsUrl;
    $('#api-webhook').value = settings.webhookUrl;
    $('#api-token').value = settings.token;
    $('#api-detect-only').checked = settings.detectOnly;
    $('#btn-api-save').onclick = () => {
      settings.wsUrl = $('#api-ws').value.trim();
      settings.webhookUrl = $('#api-webhook').value.trim();
      settings.token = $('#api-token').value.trim();
      settings.detectOnly = $('#api-detect-only').checked;
      saveSettings();
      this.api.configure({ wsUrl: settings.wsUrl, webhookUrl: settings.webhookUrl, token: settings.token }, deviceId);
      if (this.mode !== 'online') { this.mode = settings.detectOnly ? 'detect' : 'local'; this.detectTurn = []; }
      this.render();
      toast('Schnittstelle übernommen');
    };
  },

  render() {
    const sum = this.summary();
    const modeLabel = { local: 'Lokales Spiel', online: 'Online-Spiel', detect: 'Nur Erkennung' }[this.mode];
    $('#mode-label').textContent = modeLabel;

    // Spieler
    const playersEl = $('#players');
    if (this.mode === 'detect') {
      playersEl.innerHTML = '<div class="player active"><div class="p-name">Würfe werden an die Schnittstelle weitergeleitet</div></div>';
      $('#leg-label').textContent = '';
    } else {
      $('#leg-label').textContent = this.isTraining()
        ? this.game.title()
        : this.isCricket()
        ? `Cricket · ${sum.config.cricketVariant === 'cutthroat' ? 'Cut-Throat' : 'Standard'} · Leg ${sum.legNo}`
        : this.isAtc()
        ? `Around the Clock · ${ATC_HIT_LABEL[sum.config.atcHit] || ''}${sum.config.atcBull ? ' · mit Bull' : ''}${sum.config.atcJump ? ' · Springen' : ''} · Leg ${sum.legNo}`
        : `${sum.config.startScore} · ${{ double: 'Double Out', master: 'Master Out', single: 'Single Out' }[sum.config.outMode]} · ${sum.setsToWin > 1 ? `Satz ${sum.setNo} · ` : ''}Leg ${sum.legNo}`;
      playersEl.innerHTML = sum.players.map((p, i) => `
        <div class="player ${i === sum.current && !sum.finished ? 'active' : ''} ${sum.winner === i ? 'winner' : ''}${p.out ? ' out' : ''}">
          <div class="p-name">${escapeHtml(p.name)}${this.mode === 'online' && i === this.myIndex ? ' <small>(du)</small>' : ''}${this.participant(i)?.bot ? ` <span class="bot">🤖 Ø ~${botLevel(this.participant(i).bot).average}</span>` : ''}</div>
          <div class="p-score-row"><div class="p-score">${escapeHtml(p.display ?? p.score)}</div>${this.lastRoundsHtml(i)}</div>
          <div class="p-stats">${this.isTraining()
            ? this.game.chips(i).map((c) => `<span>${escapeHtml(c)}</span>`).join('')
            : this.isCricket()
            ? `<span>Legs ${p.legs}</span><span>MPR ${p.mpr != null ? p.mpr.toFixed(2) : '–'}</span><span>Offen ${p.open.length}</span><span>Darts ${p.darts}</span>`
            : this.isAtc()
            ? `<span>Legs ${p.legs}</span><span>Ziel ${escapeHtml(p.display)}</span><span>Treffer ${p.hitRate != null ? fmtAvg(p.hitRate) + ' %' : '–'}</span><span>Darts ${p.darts}</span>`
            : ((a) => `${sum.setsToWin > 1 ? `<span>Sätze ${p.sets}</span><span>Legs ${p.setLegs}</span>` : `<span>Legs ${p.legs}</span>`}<span>Ø ${fmtAvg(a.match)}</span><span>First 9 ${fmtAvg(a.first9)}</span><span>Darts ${p.darts}</span>`)(liveAverages(this.game, i))}</div>
        </div>`).join('');
    }

    // Aufnahme
    const darts = sum.turn.darts;
    $$('#turn-darts .dart-box').forEach((b, i) => {
      const d = darts[i];
      let sub = '';
      const trNote = d && this.isTraining() ? this.game.dartNote(d) : null;
      if (d?.unknown) sub = '<em>nicht erkannt</em>';
      else if (trNote) sub = `<em>${escapeHtml(trNote)}</em>`;
      else if (d && this.isAtc() && !d.deferred) sub = d.hit ? '<em>✓ Treffer</em>' : '<em>kein Treffer</em>';
      else if (d && this.isCricket() && !d.deferred) sub = d.marks ? `<em>${d.marks} Mark${d.marks === 1 ? '' : 's'}${d.points ? ` · +${d.points}` : ''}</em>` : '<em>–</em>';
      else if (d?.deferred) sub = '<em>wartet</em>';
      else if (d?.corrected) sub = '<em>eingetragen</em>';
      else if (d && Number.isFinite(d.confidence)) sub = `<em>${Math.round(d.confidence * 100)} %</em>`;
      b.innerHTML = d ? `${d.unknown ? '?' : escapeHtml(d.name)}${sub}` : '–';
      b.classList.toggle('filled', !!d);
      b.classList.toggle('uncertain', !!d?.unknown);
      b.classList.toggle('selected', this.selected === i);
    });
    const trTurn = this.isTraining() ? this.game.turnInfo(sum) : null;
    $('#turn-total').textContent = trTurn ? trTurn.value : this.isAtc() ? `+${sum.turn.score}` : sum.turn.score;
    $('.turn-total small').textContent = trTurn ? trTurn.label : this.isAtc() ? 'Felder weiter' : this.isCricket() ? 'Marks' : 'Besuch';
    this.renderVisitSum(sum);

    // Nicht erkannter Dart: Auswahl anbieten, nie selbst entscheiden
    const ui = darts.findIndex((d) => d.unknown);
    const bar = $('#uncertain-bar');
    if (ui >= 0 && this.canEditTurn()) {
      const d = darts[ui];
      bar.hidden = false;
      bar.dataset.index = ui;
      $('#uncertain-text').textContent = `Dart ${ui + 1}: Punkte nicht erkannt (${(d.reasons || []).join(', ') || 'unsicher'}). Bitte auswählen oder eingeben – es wird nichts geraten.`;
      const guesses = [...new Set([...(d.guesses || []), 'Miss'])].slice(0, 5);
      $('#uncertain-choices').innerHTML = guesses.map((g) => `<button class="btn small${g === 'Miss' ? ' ghost' : ''}" data-guess="${escapeHtml(g)}">${g === 'Miss' ? 'Daneben / abgeprallt (0)' : escapeHtml(g)}</button>`).join('')
        + '<button class="btn small" data-guess="__fix">Anderes Feld …</button>';
    } else {
      bar.hidden = true;
    }
    this.renderCountdown(this.commits.countdownState());

    const movedCams = [...this.cams.values()].filter((c) => c.moved);
    let msg = '';
    if (this.scorerLost?.size) msg = `⚠️ Wertungskamera ohne Bild: ${[...this.scorerLost.keys()].map(escapeHtml).join(', ')} – ihre Treffer fehlen (es wird nicht auf eine andere Kamera umgestellt). Kamera prüfen oder unter „Alle Kameras“ deaktivieren. `;
    if (movedCams.length) msg += `⚠️ Kamera verschoben (${movedCams.map((c) => escapeHtml(c.name)).join(', ')}) – bitte neu kalibrieren. `;
    if (sum.finished && sum.tie) msg += `🤝 Punktgleich – ${escapeHtml(sum.players[sum.winner].name)} gewinnt nach Treffern/Darts`;
    else if (sum.finished) msg += `🏆 ${escapeHtml(sum.players[sum.winner].name)} gewinnt das Spiel!`;
    else if (sum.setOver) msg += `🏅 Satz an ${escapeHtml(sum.players[sum.current].name)} – „Weiter“ für den nächsten Satz`;
    else if (sum.legOver) msg += `🎯 Leg an ${escapeHtml(sum.players[sum.current].name)} – „Weiter“ für das nächste Leg`;
    else if (ui >= 0) msg += `Dart ${ui + 1} nicht erkannt – bitte eintragen, sonst geht es nicht weiter`;
    else if (sum.turn.bust) msg += '💥 Überworfen (Bust) – Darts ziehen';
    else if (sum.turn.checkout && (sum.mode === 'c121' || sum.mode === 'cotrain')) msg += `✅ ${escapeHtml(sum.players[sum.turn.player].name)} hat ${escapeHtml(sum.target)} geschafft – Darts ziehen`;
    else if (sum.turn.complete) msg += 'Darts ziehen …';
    else if (this.mode === 'online' && sum.current !== this.myIndex) msg += `${escapeHtml(sum.players[sum.current]?.name || 'Gegner')} ist am Wurf`;
    else if (this.isBotTurn()) msg += `🤖 ${escapeHtml(sum.players[sum.current].name)} wirft …`;
    $('#message').innerHTML = msg;
    $('#checkout').textContent = this.isTraining()
      ? this.game.hint(sum)
      : this.isCricket()
      ? (sum.finished || sum.legOver ? '' : `Offen: ${sum.players[sum.turn.player].open.map((n) => (n === 25 ? 'Bull' : n)).join(', ') || '– alles zu'}`)
      : this.isAtc()
      ? (sum.finished || sum.legOver ? '' : `Ziel: ${sum.targetLabel}`)
      : sum.checkout ? `Checkout: ${sum.checkout.join(' · ')}` : '';

    if (sum.turn.total != null) $('#turn-darts .dart-box').innerHTML = `${sum.turn.total}<em>Summe</em>`;
    this.board.setDarts(darts.map((d) => ({ ...d, uncertain: d.unknown, point: d.point || (d.unknown ? null : centerOf(d.number, d.multiplier)) })), this.selected);
    this.renderCamHints(darts);
    const trTarget = this.isTraining() && this.phase !== 'bulloff' ? this.game.boardTarget() : null;
    if (trTarget) this.board.setTarget(trTarget.number, trTarget.hit);
    else this.board.setTarget(this.isAtc() && !sum.finished && !sum.legOver && this.phase !== 'bulloff' ? sum.target : null, sum.config.atcHit);
    this.renderBullOff();
    this.renderMatchStats();
    $('#btn-next').textContent = this.canContinueMatch() ? 'Weiter spielen ›' : 'Weiter ›';
    this.renderAverage(sum);
    this.renderCricket(sum);

    // Kameras
    const n = [...this.cams.values()].filter((c) => c.calibrated).length;
    $('#chip-cams').textContent = `📷 ${n}/${this.cams.size}`;
    $('#chip-cams').classList.toggle('ok', n > 0 && !movedCams.length);
    $('#chip-cams').classList.toggle('warn', movedCams.length > 0);
    $('#cam-list').innerHTML = [...this.cams.entries()].map(([id, c]) => `
      <li><span class="dot ${c.moved ? 'bad' : c.calibrated ? 'ok' : 'warn'}"></span><span class="cam-color" style="border-color:${this.camColor(id)}"></span>${escapeHtml(c.name || id)}
      <small class="muted">${c.extra ? 'an diesem Gerät (USB)' : c.local ? 'dieses Gerät' : 'gekoppelt'} · ${c.moved ? 'verschoben – neu kalibrieren' : c.calibrated ? 'kalibriert' : 'nicht kalibriert'}${c.fps ? ` · ${c.fps} fps` : ''}${c.res ? ` · ${resLabel(c.res)}` : ''}</small>${this.viewHint(id, c)}</li>`).join('')
      || '<li class="muted small">Noch keine Kamera aktiv.</li>';
    this.renderMeasure();
    this.renderRemoteCams();
  },

  /**
   * Korrekturfenster: grüner Streifen am rechten Rand, jede Sekunde ein Stück kürzer;
   * nach dem Werten wieder voll und ruhig. (Die unsichtbare Leiste dient nur Bluetooth-Tasten.)
   */
  renderCountdown(st) {
    const bar = $('#commit-bar');
    const stripe = $('#commit-stripe');
    const fill = $('#commit-fill');
    clearInterval(this.countdownTimer);
    stripe.hidden = !settings.commitDelay || this.mode === 'detect';
    const full = () => { fill.style.height = '100%'; };
    if (!st) { bar.hidden = true; full(); return; }
    bar.hidden = false;
    const draw = () => {
      const s = this.commits.countdownState();
      if (!s) { bar.hidden = true; full(); clearInterval(this.countdownTimer); return; }
      const steps = Math.max(1, Math.round(s.totalMs / 1000));
      fill.style.height = s.paused ? '100%' : `${(Math.ceil(s.remainingMs / 1000) / steps) * 100}%`;
      $('#commit-text').textContent = s.paused
        ? 'Wertung angehalten – prüfen, dann „Jetzt werten“'
        : `Wertung in ${Math.ceil(s.remainingMs / 1000)} s – jetzt noch korrigieren`;
      $('#commit-progress').style.width = `${s.paused ? 100 : (s.remainingMs / s.totalMs) * 100}%`;
      $('#btn-commit-pause').hidden = s.paused;
    };
    draw();
    if (!st.paused) this.countdownTimer = setInterval(draw, 200);
  },

  canEditTurn() {
    return this.mode !== 'online' || this.game.state.turn.player === this.myIndex;
  },

  summary() {
    if (this.mode === 'detect') {
      const t = this.detectTurn;
      return {
        config: settings.game, matchId: this.detectMatchId, players: [], current: 0, legNo: 1, finished: false, legOver: false, winner: null, checkout: null,
        turn: { seq: this.detectSeq, player: 0, darts: t, score: t.reduce((a, d) => a + (d.unknown ? 0 : d.score), 0), complete: t.length >= 3, bust: false, unknown: t.filter((d) => d.unknown).length },
      };
    }
    return this.game.summary();
  },

  /** Sicht auf eine Aufnahme für die Wertung (siehe js/commit.js). */
  turnView(sum = this.summary()) {
    const t = sum.turn;
    const key = `${sum.matchId}:${t.seq}`;
    const detect = this.mode === 'detect';
    const player = detect ? null : { id: t.player, name: sum.players[t.player]?.name };
    const extra = [];
    if (t.bust) extra.push(['bust_detected', { player, score: sum.players[t.player]?.score }]);
    // Trainingsspiele haben keine Legs: ein Checkout bei 121 beendet nur einen Versuch
    if (t.checkout && !(this.isTraining() && !sum.finished)) {
      extra.push(['leg_completed', { winner: player, legNo: sum.legNo, legs: sum.players.map((p) => p.legs) }]);
      if (sum.setOver) extra.push(['set_completed', { winner: player, setNo: sum.setNo, sets: sum.players.map((p) => p.sets) }]);
      if (sum.finished) extra.push(['match_completed', { winner: player, players: sum.players }]);
    }
    return {
      key,
      signature: (t.total != null ? `total:${t.total}` : t.darts.map((d) => d.name).join(',')) + (t.bust ? '|bust' : '') + (t.checkout ? '|checkout' : ''),
      complete: !!t.complete,
      hasUnknown: t.darts.some((d) => d.unknown),
      mine: detect || this.mode !== 'online' || t.player === this.myIndex,
      dartKeys: t.darts.map((d, i) => this.dartKey(key, d, i)),
      payload: {
        player, score: t.score, bust: !!t.bust, checkout: !!t.checkout, darts: t.darts.map((d) => d.name), total: t.total ?? null,
        remaining: detect ? null : sum.players[t.player]?.score, leg: sum.legNo,
      },
      extra,
    };
  },

  dartKey(turnKey, d, i) { return d.rid || `${turnKey}:${i}`; },

  publishState() {
    const s = this.summary();
    this.api.send('score_updated', { mode: this.mode, ...s });
    this.hub?.broadcast({ t: 'state', state: { mode: this.mode, players: s.players, current: s.current, turn: s.turn, checkout: s.checkout, finished: s.finished } });
    this.watch?.publish(this.watchState(s));
  },

  /** Spielstand für Zuschauer: Spieler, Punkte, wer wirft, die letzten drei Darts. */
  watchState(s = this.summary()) {
    const last = s.turn.darts.length ? s.turn.darts.map((d) => (d.unknown ? '?' : d.name)) : (this.game?.state.turns.at(-1)?.darts || []);
    return {
      mode: this.mode, title: $('#leg-label')?.textContent || '',
      players: (s.players || []).map((p) => ({ name: p.name, score: p.display ?? p.score, legs: p.legs })),
      current: s.current, finished: s.finished, winner: s.winner,
      turn: { score: s.turn.score, bust: !!s.turn.bust, darts: s.turn.darts.map((d) => (d.unknown ? '?' : d.name)) },
      lastThree: last.slice(-3), checkout: s.checkout || null,
    };
  },

  // ---------- Live-Video: Perspektiven für Gegner und Zuschauer ----------
  /** Alle eigenen Perspektiven: Kamera dieses Geräts + Live-Bilder der Zusatzkameras. */
  streamList() {
    const out = [];
    const live = (id) => !this.registry || this.registry.live(id); // „Als Live-Kamera verwenden“ und aktiviert
    if (this.localCam?.running && this.localCam.stream && live(this.mainCamId())) out.push({ id: 'local', label: `${this.cams.get(this.mainCamId())?.name || deviceLabel()} (Hauptkamera)`, stream: this.localCam.stream, primary: true });
    if (this.usbCams) out.push(...this.usbCams.streams().filter((x) => live(x.id)));
    for (const [id, c] of this.cams) if (!c.local && c.stream && live(id)) out.push({ id, label: c.name || 'Zusatzkamera', stream: c.stream, primary: false });
    if (out.length && !out.some((x) => x.primary)) out[0].primary = true;
    return out;
  },

  updateStreams() {
    const list = this.streamList();
    this.online?.setStreams(list);
    this.watch?.setStreams(list);
    this.renderStatus();
  },

  /** Zuschauer-Link: Gegner sieht ohne DartKamm im Browser alle Perspektiven und den Spielstand. */
  async startWatch() {
    if (this.watch) return;
    const w = new WatchHub(settings);
    this.watch = w;
    w.on('viewers', (n) => { $('#watch-viewers').textContent = n ? `${n} von ${MAX_VIEWERS} Zuschauern verbunden` : 'Noch kein Zuschauer'; this.renderStatus(); });
    try {
      const code = await w.open();
      let url = `${location.origin}${location.pathname}?watch=${code}#watch`;
      // Zugangsschutz: Zuschauer brauchen eine Freigabe – der Verwalter bekommt sie gleich in den Link eingebaut
      const zInfo = $('#watch-zugang');
      zInfo.hidden = !zugang.aktiv;
      if (isAdmin()) {
        try {
          const j = await createLink({ role: 'watch', name: 'Zuschauer', next: `${location.pathname}?watch=${code}#watch` });
          url = j.url;
          zInfo.textContent = 'Der Link enthält eine Zuschauer-Freigabe (24 Stunden, mehrfach nutzbar, nur Zuschauen).';
        } catch (e) { zInfo.textContent = `Zuschauer-Freigabe nicht möglich (${e.message}) – Zuschauer kommen so nicht in die App.`; }
      } else if (zugang.aktiv) zInfo.textContent = 'DartKamm ist privat: Zuschauer brauchen eine Freigabe, die nur der Verwalter erstellen kann.';
      $('#watch-url').value = url;
      renderQr($('#watch-qr'), url);
      $('#watch-share').hidden = false;
      $('#btn-watch').hidden = true;
      $('#btn-watch-stop').hidden = false;
      w.setStreams(this.streamList());
      w.publish(this.watchState());
      if (!this.streamList().length) toast('Zuschauer-Link bereit – für das Live-Bild die Kamera starten', 4000);
    } catch (e) {
      this.watch = null;
      toast(`Zuschauer-Link nicht möglich: ${e.message || e.type}`, 4000);
    }
    this.renderStatus();
  },

  stopWatch() {
    this.watch?.close();
    this.watch = null;
    $('#watch-share').hidden = true;
    $('#btn-watch').hidden = false;
    $('#btn-watch-stop').hidden = true;
    this.renderStatus();
  },

  // ---------- Hintergrund: was iPadOS erlaubt ----------
  /** Seite ist (nicht mehr) sichtbar. Safari hält die Kamera im Hintergrund an – das ehrlich anzeigen. */
  onVisibility(visible) {
    const camOn = !!this.localCam?.running || !!this.usbCams?.anyRunning();
    if (!visible) {
      if (camOn) { this.hiddenAt = Date.now(); this.api.send('detection_paused', { reason: 'background', camera: 'local' }); }
      return;
    }
    if (this.hiddenAt) {
      const ms = Date.now() - this.hiddenAt;
      this.hiddenAt = null;
      this.api.send('detection_resumed', { pausedMs: ms });
      if (ms > 1500) this.showBackgroundWarning(`DartKamm war ${Math.round(ms / 1000)} s nicht im Vordergrund. In dieser Zeit hat die Kamera dieses Geräts nichts erkannt (iPadOS/Safari erlaubt keine Kamera im Hintergrund). Würfe aus dieser Zeit bitte prüfen oder eintragen.`);
    }
  },

  showBackgroundWarning(text, needsTap = false) {
    this.bgLimited = true;
    $('#bg-warning-text').textContent = text;
    $('#btn-bg-restart').hidden = !needsTap;
    $('#bg-warning').hidden = false;
    this.renderStatus();
  },

  logApi(line) {
    this.apiLog.unshift(`${new Date().toLocaleTimeString()} ${line}`);
    this.apiLog.length = Math.min(this.apiLog.length, 40);
    $('#api-log').textContent = this.apiLog.join('\n');
  },

  // ---------- Spiel ----------
  newLocalGame(cfg, { silent = false } = {}) {
    const { id, participants, starter, ...rest } = cfg; // jedes neue Spiel bekommt eine neue ID
    clearTimeout(this.botTimer); this.botTimer = null;
    this.matchRecorded = false;
    this.commits?.reset();
    this.game = createGame(rest);
    this.selected = -1;
    this.detectTurn = [];
    this.detectMatchId = newId();
    this.detectSeq = 1;
    if (!silent) this.api?.send('game_started', { config: this.game.config, participants: this.mode === 'local' ? this.participants : undefined });
    if (!silent) this.btMatchEvent('start');
  },

  onBoardTap(segment, point) {
    if (this.phase === 'bulloff') {
      if (this.isBotTurn()) return toast('Der Bot ist am Wurf');
      // Antippen ist ungenauer als die Kamera: ±3 mm Messunsicherheit
      this.bullRecord({ point, errMm: 3, source: 'manual' });
      return;
    }
    if (this.isBotTurn()) return toast('Der Bot ist am Wurf');
    this.manualDart(segment, point);
  },

  manualDart(segment, point) {
    if (this.selected >= 0) {
      this.action({ kind: 'correct', index: this.selected, n: segment.number, m: segment.multiplier, p: point });
      this.selected = -1;
      this.render();
      return;
    }
    // Ein offener, nicht erkannter Dart wird mit der nächsten Eingabe ausgefüllt
    const s = this.summary();
    const unknownIdx = s.turn.darts.findIndex((d) => d.unknown);
    if (unknownIdx >= 0 && this.canEditTurn()) {
      this.action({ kind: 'correct', index: unknownIdx, n: segment.number, m: segment.multiplier, p: point });
      return;
    }
    // Manuelle Eingabe bei voller Aufnahme startet automatisch die nächste
    if (s.turn.complete && !s.finished && this.canEditTurn()) {
      // Online würde der Dart sonst beim Gegner landen
      if (this.mode === 'online') return toast('Aufnahme vollständig – zum Ändern erst oben einen Dart antippen, sonst „Weiter“');
      this.action({ kind: 'next' });
    }
    this.addDart(segment, { point, source: 'manual' });
  },

  isMyTurn() {
    return this.mode !== 'online' || this.game.state.current === this.myIndex;
  },

  /** Laufen gerade kalibrierte Kameras? (für den Messmodus: manueller Dart = nicht erkannt) */
  activeCamCount() {
    return [...this.cams.values()].filter((c) => c.calibrated).length;
  },

  /**
   * Zentrale Stelle für jeden neuen Dart (Kamera, manuell, API).
   * segment = null und meta.unknown = true: Dart steckt, Feld aber nicht sicher → zählt nichts.
   */
  addDart(segment, meta = {}) {
    const rid = meta.rid || newId();
    if (this.mode === 'detect') {
      if (this.detectTurn.length >= 3) {
        if (meta.source === 'camera') return toast('Aufnahme voll – bitte Darts ziehen');
        if (this.detectTurn.some((d) => d.unknown)) return toast('Bitte zuerst den nicht erkannten Dart eintragen');
        this.detectAction({ kind: 'next' });
      }
      const d = meta.unknown
        ? { number: 0, multiplier: 0, score: 0, name: '?', unknown: true, guesses: meta.guesses, reasons: meta.reasons, point: meta.point, source: meta.source, rid, confidence: meta.confidence, errMm: meta.errMm }
        : { ...segment, point: meta.point, source: meta.source || 'manual', rid, confidence: meta.confidence, errMm: meta.errMm, method: meta.method, cams: meta.cams?.length };
      const before = this.detectTurn.slice();
      this.detectTurn.push(d);
      this.measureDart(d, meta);
      this.afterDetectChange(before);
      return;
    }
    if (!this.isMyTurn()) { toast('Der Gegner ist am Wurf'); return; }
    if (this.phase === 'bulloff') return;
    if (this.isBotTurn() !== (meta.source === 'bot')) {
      if (meta.source !== 'bot') toast('Der Bot ist am Wurf');
      return;
    }
    if (!this.game.canThrow()) {
      if (meta.source === 'camera') toast('Aufnahme beendet – bitte Darts ziehen');
      return;
    }
    const common = { p: meta.point, src: meta.source, rid, c: meta.confidence, e: meta.errMm, k: meta.cams?.length, why: meta.reasons, meta };
    if (meta.unknown) this.action({ kind: 'unknown', g: meta.guesses, ...common });
    else this.action({ kind: 'dart', n: segment.number, m: segment.multiplier, mt: meta.method, ...common });
  },

  /** Messmodus: neuer Dart (erkannt oder von Hand nachgetragen). */
  measureDart(d, meta) {
    if (!this.measure.active) return;
    if (meta.source === 'camera') {
      const predicted = d.unknown && d.point ? scoreAt(d.point.x, d.point.y) : d;
      this.measure.detection(d.rid, { segment: predicted, point: d.point, cams: meta.cams, setup: this.activeCamCount(), method: meta.method, refined: meta.refined, confidence: meta.confidence, errMm: meta.errMm, margin: meta.margin, uncertain: !!meta.unknown, reasons: meta.reasons, latencyMs: meta.latencyMs });
    } else if (meta.source === 'manual' && this.activeCamCount() > 0) {
      this.measure.missed(d.rid, d, d.point, this.activeCamCount());
    }
  },

  /**
   * Erzeugt die Dart-Ereignisse aus dem Vergleich zweier Stände derselben Aufnahme,
   * sagt Darts an und plant die Bestätigung nach dem Korrekturfenster.
   */
  emitDartEvents(beforeDarts, afterDarts, player, turnKey) {
    const payload = (d, i, extra = {}) => ({
      dartNumber: i + 1,
      player,
      segment: d.unknown ? null : { name: d.name, number: d.number, multiplier: d.multiplier, score: d.score },
      coordinates: d.point ? { x: +d.point.x.toFixed(1), y: +d.point.y.toFixed(1) } : null,
      confidence: Number.isFinite(d.confidence) ? d.confidence : null,
      errMm: Number.isFinite(d.errMm) ? d.errMm : null,
      uncertain: !!d.unknown,
      candidates: d.unknown ? d.guesses || [] : [],
      reasons: d.reasons || [],
      source: d.source || 'manual',
      method: d.method || null,
      cams: d.cams || 0,
      correctionStatus: d.corrected ? 'corrected' : 'none',
      ...extra,
    });
    afterDarts.forEach((d, i) => {
      const b = beforeDarts[i];
      const k = this.dartKey(turnKey, d, i);
      if (b && b.name === d.name) return;
      const snap = payload(d, i);
      if (!b) {
        this.api.send('dart_detected', snap);
        this.logApi(`Dart ${d.unknown ? 'nicht erkannt' : d.name}${d.source ? ` (${d.source})` : ''}`);
        this.speaker.dart(d);
        if (!d.unknown) this.commits.dartValue(k, () => snap);
        return;
      }
      this.api.send('dart_corrected', payload(d, i, { previous: b.unknown ? null : b.name }));
      this.logApi(`korrigiert ${b.name} → ${d.name}`);
      this.speaker.dart(d);
      if (d.unknown) this.commits.dartRevoked(k);
      else this.commits.dartChanged(k, () => snap);
    });
    for (let i = afterDarts.length; i < beforeDarts.length; i++) {
      this.api.send('dart_removed', payload(beforeDarts[i], i));
      this.commits.dartRevoked(this.dartKey(turnKey, beforeDarts[i], i));
    }
  },

  /** Nach jeder Änderung der laufenden Aufnahme: Wertung anstoßen und Gesamtpunkte ansagen. */
  updateCommit(sum) {
    const view = this.turnView(sum);
    const r = this.commits.update(view);
    const turnOver = sum.turn.complete || this.commits.advance; // vollständig oder bereits gezogen
    if (turnOver && !view.hasUnknown && ['started', 'restarted', 'committed'].includes(r)) this.speakTurn(sum);
    if (r === 'blocked') this.speaker.phrase('enterDart');
  },

  /** Weiter zur nächsten Aufnahme, nachdem gewertet wurde (vom Korrekturfenster ausgelöst). */
  advanceTurn() {
    this.action({ kind: 'next' }); // gleicher Weg wie der Knopf (auch im Nur-Erkennen-Modus), inkl. Doppel-Schutz
  },

  /**
   * Führt eine Spielaktion aus. Im Online-Spiel als Gast wird sie an den Host geschickt.
   * @param {{kind:'dart'|'unknown'|'next'|'undo'|'correct'|'flag', n?, m?, p?, index?}} a
   */
  action(a, from = 'me') {
    // Doppeltes „Weiter“ (Knopf + automatisch, iPhone, Pedal …) würde den nächsten Spieler mit 0 überspringen
    if (a.kind === 'next' && from === 'me') {
      const st = this.mode === 'detect' ? null : this.game.state;
      // Summen-Eingabe zählt als gefüllte Aufnahme (sie hat keine Einzeldarts)
      const inTurn = this.mode === 'detect' ? this.detectTurn.length : st.turn.darts.length || (st.turn.total != null ? 1 : 0);
      if (isRepeatedNext(this.lastNextAt, Date.now(), inTurn, !!st?.legOver)) {
        this.logApi('doppeltes „Weiter“ ignoriert');
        toast('Schon weitergeschaltet – für eine leere Aufnahme kurz warten und erneut „Weiter“', 2500);
        return;
      }
    }
    if (from === 'me' && this.mode !== 'detect') this.measureAction(a);
    if (this.mode === 'detect') { if (a.kind === 'next') this.lastNextAt = Date.now(); return this.detectAction(a); }

    if (a.kind === 'next' && from === 'me' && !this.game.state.legOver) {
      const view = this.turnView();
      if (view.hasUnknown) {
        toast('Erst den nicht erkannten Dart eintragen – es wird nichts geraten', 4000);
        this.speaker.phrase('enterDart');
        return;
      }
      // „Weiter“ heißt: Werte stimmen → sofort werten (Korrekturfenster überspringen)
      if (view.mine) this.commits.commitNow(view, { advance: false });
    }

    if (this.mode === 'online' && this.online?.role === 'guest' && from === 'me') {
      if (!this.isMyTurn() && !(a.kind === 'next' && this.game.state.legOver)) return toast('Der Gegner ist am Wurf');
      const { meta, ...wire } = a;
      this.online.send({ t: 'action', a: wire });
      return;
    }
    // Rechte prüfen (Online-Host)
    const actor = from === 'remote' ? 1 - this.myIndex : this.myIndex;
    if (this.mode === 'online' && this.game.state.current !== actor && !(a.kind === 'next' && this.game.state.legOver)) {
      if (from === 'me') toast('Der Gegner ist am Wurf');
      return;
    }
    const before = this.game.summary();
    const g = this.game;
    let ok = false;
    const cams = Number.isInteger(a.k) && a.k > 0 ? Array(Math.min(a.k, 8)).fill(0) : undefined;
    if (a.kind === 'dart') {
      ok = g.dart(seg(a.n, a.m), { point: a.p, source: a.src, reasons: a.why, rid: a.rid, confidence: a.c, errMm: a.e, method: a.mt, cams });
    } else if (a.kind === 'total') {
      ok = g.total(a.s, { checkoutDarts: a.d, source: a.src });
      if (!ok) toast('Diese Summe ist nicht möglich');
    } else if (a.kind === 'unknown') {
      ok = g.unknownDart({ guesses: a.g, reasons: a.why, point: a.p, rid: a.rid, source: a.src, confidence: a.c, errMm: a.e, cams });
    } else if (a.kind === 'next') {
      ok = g.next();
      if (ok) this.lastNextAt = Date.now();
    } else if (a.kind === 'undo') {
      if (this.mode === 'online' && !g.state.turn.darts.length) { if (from === 'me') toast('Nur Darts der laufenden Aufnahme können zurückgenommen werden'); return; }
      ok = g.undo();
    } else if (a.kind === 'correct') {
      ok = g.correct(a.index, seg(a.n, a.m), a.p);
    } else if (a.kind === 'flag') {
      ok = g.flag(a.index, String(a.reason || 'unsicher').slice(0, 40));
    }
    if (!ok) return;
    this.afterGameChange(before);
    if (this.mode === 'online') this.online.send({ t: 'game', game: g.toJSON(), by: from === 'remote' ? 'guest' : 'host' });
  },

  /** Messprotokoll für eigene Aktionen (vor der Ausführung, solange der alte Stand bekannt ist). */
  measureAction(a) {
    if (!this.measure.active || !this.game) return;
    const g = this.game;
    const turn = g.state.turn;
    if ((a.kind === 'dart' || a.kind === 'unknown') && g.canThrow() && this.isMyTurn()) {
      const d = a.kind === 'unknown' ? { unknown: true, rid: a.rid, point: a.p, name: '?' } : { ...seg(a.n, a.m), rid: a.rid, point: a.p };
      this.measureDart(d, { ...(a.meta || {}), source: a.src });
    } else if (a.kind === 'correct') {
      const act = g.dartAction(a.index);
      const rid = act?.rid;
      const bounce = a.n === 0 && (act?.why || []).includes('abgeprallt?');
      if (rid && bounce) this.measure.bounced(rid);
      else if (rid) this.measure.correction(rid, seg(a.n, a.m), a.p);
      else if (a.index === turn.darts.length && this.activeCamCount()) this.measure.missed(newId(), seg(a.n, a.m), a.p, this.activeCamCount());
    } else if (a.kind === 'undo') {
      const last = g.actions.at(-1);
      if (last?.type === 'dart' && last.rid && last.src === 'camera') this.measure.deleted(last.rid);
    }
  },

  detectAction(a) {
    const t = this.detectTurn;
    const before = t.map((d) => ({ ...d }));
    if (a.kind === 'undo' && t.length) {
      const d = t.pop();
      if (d.source === 'camera') this.measure.deleted(d.rid);
    }
    if (a.kind === 'next') {
      const view = this.turnView();
      if (view.hasUnknown) {
        toast('Erst den nicht erkannten Dart eintragen – es wird nichts geraten', 4000);
        this.speaker.phrase('enterDart');
        return;
      }
      if (t.length) this.commits.commitNow(view, { advance: false });
      this.detectTurn = [];
      this.detectSeq++;
      this.startPullWindow();
      this.resetCameras(false);
      this.afterChange();
      return;
    }
    if (a.kind === 'correct') {
      const old = t[a.index];
      const s = seg(a.n, a.m);
      if (old) {
        const bounce = a.n === 0 && (old.reasons || []).includes('abgeprallt?');
        if (bounce) this.measure.bounced(old.rid); else this.measure.correction(old.rid, s, a.p);
        t[a.index] = { ...old, ...s, unknown: false, guesses: undefined, corrected: true, point: a.p || (old.unknown ? old.point : undefined) };
      } else if (a.index === t.length && t.length < 3) {
        if (this.activeCamCount()) this.measure.missed(newId(), s, a.p, this.activeCamCount());
        t.push({ ...s, point: a.p, source: 'manual', rid: newId() });
      }
    }
    if (a.kind === 'flag' && t[a.index] && !t[a.index].unknown) {
      const old = t[a.index];
      t[a.index] = { ...old, number: 0, multiplier: 0, score: 0, name: '?', unknown: true, guesses: [old.name, 'Miss'], reasons: [...new Set([...(old.reasons || []), a.reason])] };
    }
    this.afterDetectChange(before);
  },

  afterDetectChange(before) {
    const sum = this.summary();
    this.emitDartEvents(before, this.detectTurn, null, this.turnView(sum).key);
    this.updateCommit(sum);
    this.afterChange();
  },

  /** Ansagen, Ereignisse und Wertung aus dem Vergleich vorher/nachher. */
  afterGameChange(before) {
    const after = this.game.summary();
    const playerInfo = (sum, i) => (sum.players[i] ? { id: i, name: sum.players[i].name } : null);
    const sameTurn = before.turn.seq === after.turn.seq;
    if (sameTurn) {
      this.emitDartEvents(before.turn.darts, after.turn.darts, playerInfo(after, after.turn.player), this.turnView(after).key);
    } else {
      // Aufnahme verlassen: noch nicht gewertete (z. B. die des Online-Gegners) jetzt werten –
      // nur vorwärts. Rückgängig in die vorige Aufnahme ist kein „gewertet“.
      if (after.turn.seq > before.turn.seq) { this.commits.turnLeft(this.turnView(before)); this.startPullWindow(); }
      if (after.turn.darts.length) this.emitDartEvents([], after.turn.darts, playerInfo(after, after.turn.player), this.turnView(after).key);
    }
    // Spiele, die mit „Weiter“ enden (letzte Runde/letzter Versuch der Trainingsspiele), haben keinen Checkout-Dart,
    // an dem die Wertung das Spielende meldet → hier melden (einmal je Spiel-ID)
    if (!before.finished && after.finished && this.game.actions.at(-1)?.type === 'next' && this.mode !== 'detect'
      && this.matchEndSent !== after.matchId) {
      this.matchEndSent = after.matchId;
      this.commits.emit('match_completed', { winner: playerInfo(after, after.winner), players: after.players });
    }
    const view = this.turnView(after);
    if (view.mine) this.updateCommit(after);
    else if (sameTurn && after.turn.complete && !before.turn.complete && !view.hasUnknown) this.speakTurn(after);
    if (!sameTurn) { this.selected = -1; this.resetCameras(false); }
    // Ohne Kamera meldet niemand das Ziehen: nach dem Korrekturfenster selbst weiterschalten
    if (sameTurn && view.mine && after.turn.complete && !before.turn.complete && !view.hasUnknown
      && !after.legOver && !after.finished && !this.isBotTurn() && !this.activeCamCount()) {
      this.commits.requestAdvance(this.turnView(after));
    }
    this.afterChange();
  },

  afterChange() {
    this.render();
    this.publishState();
    this.saveMatch();
    this.maybeBot();
  },

  // ---------- Kamera-Ereignisse ----------
  onCameraEvent(ev) {
    // Manueller Dartmodus: Kameras zählen nie mit (auch keine verspätete Meldung von vor dem Wechsel)
    if (this.playMode === 'manual' && ['dart', 'takeout', 'removal'].includes(ev.type)) return;
    const cam = this.cams.get(ev.camId);
    // Deaktivierte Kameras und Übersichtskameras: Erkennung wird nicht verwendet (sofort, auch bevor das
    // Zusatzgerät das Anhalten bestätigt hat)
    if ((ev.type === 'dart' || ev.type === 'takeout' || ev.type === 'removal') && !this.registry.scoring(ev.camId)) {
      if (ev.type === 'dart') this.logApi(`${cam?.name || 'Kamera'}: Treffer nicht verwendet (${this.registry.prefs(ev.camId).enabled ? 'Übersichtskamera' : 'in der App deaktiviert'})`);
      return;
    }
    switch (ev.type) {
      case 'dart':
        if (cam && !cam.local && ev.imgTip) cam.lastDart = { img: ev.imgTip, imgTail: ev.imgTail || ev.imgTip };
        this.fusion.add(ev);
        break;
      case 'takeout': this.onTakeout(); break;
      case 'removal': this.onRemoval(ev); break;
      case 'moved':
        if (cam && !cam.moved) {
          cam.moved = true;
          toast(`${cam.name}: Kamera wurde bewegt – bitte neu kalibrieren`, 5000);
          this.speaker.phrase('cameraMoved');
          this.api.send('camera_moved', { camera: { id: ev.camId, name: cam.name }, pixels: ev.pixels });
          this.render();
        }
        break;
      case 'calibRef':
        if (cam?.extra) this.usbCams?.calibRef(ev.camId, ev.image);
        else if (cam?.local) {
          const key = calibKey($('#local-cam-select').value || 'local');
          const rec = loadCalib(key);
          if (rec) store.set(key, { ...rec, ref: ev.image });
        }
        break;
      case 'uncalibrated': toast(`${cam?.name || 'Kamera'}: bitte zuerst kalibrieren`); break;
      case 'ended': if (cam?.extra) this.usbCams?.onEnded(ev.camId); else if (cam?.local) this.reviveLocalCam(); break;
      case 'reset': this.logApi(`${cam?.name || ev.camId}: ${ev.reason}`); break;
      default: break;
    }
  },

  /**
   * Weiter geschaltet, obwohl die Darts noch stecken: Beim Ziehen hält die Hand oft kurz still und
   * sähe wie ein neuer Dart aus. Bis die Scheibe leer ist (höchstens 8 s, jedes erkannte Ziehen
   * verlängert um 4 s) zählen Kamera-Treffer daher nicht für den nächsten Spieler.
   */
  startPullWindow() {
    if (this.boardDirty) this.pullUntil = Date.now() + 8000;
  },
  pulling() { return this.boardDirty && Date.now() < (this.pullUntil || 0); },

  onFusedDart(res, dets) {
    if (this.playMode === 'manual') return;
    // Vor dem letzten „Weiter“ erkannt, aber erst danach fertig ausgewertet → gehört NICHT dem nächsten Spieler
    if (Number.isFinite(res.detectedAt) && Number.isFinite(this.lastNextAt) && res.detectedAt < this.lastNextAt) {
      this.logApi(`Kamera-Treffer ${scoreAt(res.point.x, res.point.y).name} vor „Weiter“ erkannt – nicht der nächsten Aufnahme zugerechnet`);
      toast('Ein Treffer kam erst nach „Weiter“ an und wurde nicht gezählt – vorige Aufnahme bitte prüfen', 5000);
      return;
    }
    if (this.pulling()) { this.logApi('Kamera-Treffer ignoriert: Darts werden gerade gezogen'); return; }
    // Nur Kontrollkameras haben den Dart gesehen → nie automatisch werten, sondern zur Auswahl anbieten
    const usedDets = dets.filter((d) => !res.ignored?.includes(d.camId));
    if (checkOnly(usedDets, (id) => this.registry.scoring(id)) && !res.reasons.includes('nur Kontrollkamera')) {
      res = { ...res, uncertain: true, reasons: [...res.reasons, 'nur Kontrollkamera'] };
    }
    this.boardDirty = true;
    if (this.phase === 'bulloff' && this.mode === 'local') {
      if (this.isBotTurn()) return;
      // Für den Abstand zur Mitte zählt nur, ob die Spitze sicher gefunden wurde – nicht die Drahtnähe
      const doubt = res.reasons.filter((r) => r !== 'nahe am Draht' && r !== 'Kameras sehen verschiedene Felder'); // „nur Kontrollkamera“ bleibt ein Zweifel
      this.bullRecord({ point: res.point, errMm: res.errMm, source: 'camera', uncertain: doubt.length > 0 });
      return;
    }
    if (this.isBotTurn()) { this.logApi('Kamera-Dart ignoriert: Bot ist am Wurf'); return; }
    // Latenz: erste Bewegung vor dem Wurf (Kamerauhr → iPad-Uhr umgerechnet) bis jetzt
    const starts = dets.map((d) => (d.motionAt ? d.motionAt - (this.clockOffset.get(d.camId) || 0) : NaN)).filter(Number.isFinite);
    const latencyMs = starts.length ? Date.now() - Math.min(...starts) : NaN;
    const rid = newId();
    if (res.ignored?.length) this.logApi(`überstimmt: ${res.ignored.map((id) => this.cams.get(id)?.name || id).join(', ')} (Mehrheit der Kameras sieht etwas anderes)`);
    this.camHints.set(rid, { point: res.point, dets: dets.map((d) => ({ camId: d.camId, x: d.tip.x, y: d.tip.y })) });
    if (this.camHints.size > 60) this.camHints.delete(this.camHints.keys().next().value);
    const meta = {
      point: res.point, source: 'camera', cams: res.cams, method: res.method, rid,
      reasons: res.reasons, confidence: res.confidence, errMm: res.errMm, margin: res.margin,
      refined: dets.some((d) => d.refined), latencyMs,
    };
    // Nicht sicher → kein Wert. Der Dart belegt nur seinen Platz, bis der Spieler ihn einträgt.
    if (res.uncertain) this.addDart(null, { ...meta, unknown: true, guesses: res.candidates });
    else this.addDart(scoreAt(res.point.x, res.point.y), meta);
  },

  /** Ein Dart ist verschwunden, bevor gezogen wurde → möglicher Abpraller: Wert zurücknehmen. */
  onRemoval(ev) {
    if (this.pulling()) { this.pullUntil = Math.max(this.pullUntil, Date.now() + 4000); return; }
    if (!ev.at) return;
    const s = this.summary();
    if (s.turn.complete && !s.turn.darts.length) return;
    if (s.legOver || !this.canEditTurn()) return;
    const darts = this.mode === 'detect' ? this.detectTurn : this.game.state.turn.darts;
    // während des Ziehens (Aufnahme vollständig und gewertet) ist das normal
    if (s.turn.complete && this.commits.isCommitted(this.turnView(s))) return;
    let best = -1, bd = 30;
    darts.forEach((d, i) => {
      if (!d.point || d.source !== 'camera' || d.unknown) return;
      const dist = Math.hypot(d.point.x - ev.at.x, d.point.y - ev.at.y);
      if (dist < bd) { bd = dist; best = i; }
    });
    if (best < 0) return;
    this.action({ kind: 'flag', index: best, reason: 'abgeprallt?' });
    toast(`Dart ${best + 1} ist herausgefallen? Bitte prüfen`, 4000);
  },

  onTakeout() {
    const now = Date.now();
    this.boardDirty = false;
    this.pullUntil = 0;
    if (now - this.lastTakeout < 2500) return;
    this.lastTakeout = now;
    this.fusion.flush();
    if (this.phase === 'bulloff') {
      if (this.bull?.result && !this.bull.result.decided) this.bullRethrow();
      return;
    }
    if (this.isBotTurn()) return;
    this.api.send('takeout_detected', {});
    this.logApi('Darts gezogen');
    const sum = this.summary();
    const view = this.turnView(sum);
    if (this.mode !== 'detect') {
      const st = this.game.state;
      if (!this.isMyTurn() && !st.legOver) return;
      if (!st.turn.darts.length && !st.legOver) return; // nichts geworfen
      if (!st.turn.complete && !st.legOver && !settings.fillMiss) { this.resetCameras(false); return; }
    } else if (!this.detectTurn.length) return;
    const r = this.commits.requestAdvance(view);
    if (r === 'blocked') {
      this.resetCameras(false);
      toast('Dart nicht erkannt – bitte eintragen, dann geht es weiter', 4000);
      this.speaker.phrase('enterDart');
    } else if (r === 'started' && !sum.turn.complete) {
      this.speakTurn(sum); // Aufnahme mit weniger als 3 Darts
    }
    this.render();
  },

  resolveUnknown(guess) {
    const i = Number($('#uncertain-bar').dataset.index);
    if (!Number.isInteger(i)) return;
    if (guess === '__fix') {
      this.selected = i;
      this.render();
      toast(`Dart ${i + 1}: Tippe auf die richtige Stelle der Scheibe oder „Eingabe“`);
      return;
    }
    const s = parseSegment(guess);
    if (s) this.action({ kind: 'correct', index: i, n: s.number, m: s.multiplier });
  },

  // ---------- Messmodus ----------
  renderMeasure() {
    const m = this.measure;
    $('#measure-active').checked = m.active;
    const st = m.stats();
    const rows = [
      ['Darts gesamt', 'darts', ''], ['Erkennungsrate', 'erkennungsrate', ' %'], ['Feldgenauigkeit (sicher gewertet)', 'feldgenauigkeitSicher', ' %'],
      ['Falsch, obwohl sicher', 'falschSicher', ''], ['Nicht erkannt (Rückfrage)', 'unsicherQuote', ' %'], ['… Vermutung wäre richtig gewesen', 'unsicherAberRichtig', ' %'],
      ['Fehlalarme', 'fehlalarme', ''], ['Abpraller', 'abpraller', ''], ['Median Spitzenfehler', 'medianSpitzenfehlerMm', ' mm'], ['Median Latenz', 'medianLatenzMs', ' ms'],
    ];
    const cols = Object.keys(st);
    $('#measure-table').innerHTML = `<tr><th></th>${cols.map((c) => `<th>${c}</th>`).join('')}</tr>`
      + rows.map(([label, key, unit]) => `<tr><td>${label}</td>${cols.map((c) => `<td>${st[c][key] ?? '–'}${st[c][key] != null ? unit : ''}</td>`).join('')}</tr>`).join('');
    // Drahtregel: was wäre mit jeder Regel bei den gemessenen Darts passiert?
    $('#wire-rule').value = settings.wireRule;
    const w = m.wireReport();
    $('#wire-table').innerHTML = '<tr><th>Regel</th><th>automatisch</th><th>davon falsch</th><th>zusätzlich</th></tr>'
      + w.rules.map((r) => `<tr${r.id === settings.wireRule ? ' class="cur"' : ''}><td>${r.name}${r.id === w.recommend && w.darts >= 1 ? ' ✓' : ''}</td><td>${r.autoPct ?? '–'}${r.autoPct != null ? ' %' : ''}</td><td>${r.wrong}</td><td>${r.id === 'streng' ? '–' : `${r.neu} (${r.neuFalsch} falsch)`}</td></tr>`).join('');
    $('#wire-why').textContent = `${w.why} Grundlage: ${w.darts} geprüfte Darts.`;
    $('#btn-wire-apply').hidden = w.recommend === settings.wireRule;
    $('#btn-wire-apply').textContent = `Empfehlung übernehmen: ${WIRE_RULES[w.recommend].name}`;
  },

  setWireRule(id) {
    settings.wireRule = setWireRule(id).id;
    saveSettings();
    const r = WIRE_RULES[settings.wireRule];
    toast(`Drahtregel: ${r.name} (${r.text})`);
    this.logApi(`Drahtregel ${r.name}: ${r.text}`);
    this.renderMeasure();
  },

  exportMeasure() {
    deliverFile(this.measure.exportJSON(), `dartkamm-messung-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`);
  },

  resetCameras(manual) {
    this.fusion.clear();
    // Ohne Knopfdruck keine neue Referenz: Der Detektor erkennt das Ziehen selbst. Eine neue
    // Referenz mit Darts in der Scheibe ergäbe beim Ziehen „Phantom-Darts“.
    if (!manual) return;
    this.boardDirty = false;
    this.localCam?.resetReference();
    this.usbCams?.resetReference();
    this.hub?.broadcast({ t: 'cmd', cmd: 'reset' });
    toast('Neue Referenz – Scheibe sollte leer sein');
  },

  // ======================================================================
  // Dart-Zähler: Teilnehmer, Ausbullen, Bot, Statistik
  // ======================================================================

  /** Teilnehmer des aktuellen Spielerplatzes (lokale Spiele). */
  participant(i = this.game?.state.current) {
    return this.mode === 'local' ? this.participants?.[i] || null : null;
  },

  isBotTurn() {
    if (this.mode !== 'local') return false;
    if (this.phase === 'bulloff') return this.bull?.current != null && !!this.participants[this.bull.current]?.bot;
    return !!this.participant()?.bot;
  },

  /** Neues lokales Spiel mit Teilnehmern; optional mit Ausbullen. */
  startMatch(cfg, participants, starter = 'order', { series = null } = {}) {
    clearTimeout(this.botTimer); this.botTimer = null;
    this.series = series; // Gesamtstand über mehrere Matches („Weiter spielen“)
    this.rematchLegs = null;
    clearTimeout(this.bullStartTimer);
    clearTimeout(this.bullRethrowTimer);
    this.mode = 'local';
    this.participants = participants.map((p) => ({ ...p }));
    const base = { ...cfg, players: this.participants.map((p) => p.name) };
    this.matchCfg = base;
    this.matchRecorded = false;
    this.selected = -1;
    if (starter === 'bull' && this.participants.length > 1) {
      this.newLocalGame({ ...base, firstPlayer: 0 }, { silent: true });
      this.phase = 'bulloff';
      this.bull = new BullOff(this.participants);
      this.resetCameras(false);
      this.afterChange();
      return;
    }
    const first = starter === 'random' ? Math.floor(Math.random() * this.participants.length)
      : Number.isInteger(starter) && starter >= 0 && starter < this.participants.length ? starter : 0;
    this.phase = 'game';
    this.bull = null;
    this.newLocalGame({ ...base, firstPlayer: first });
    if (starter === 'random' && this.participants.length > 1) {
      toast(`${this.participants[first].name} beginnt (zufällig)`);
      this.speaker.phrase('starts', this.participants[first].name);
    }
    this.resetCameras(false);
    this.afterChange();
  },

  /** Ein Wurf beim Ausbullen (Kamera, Antippen, Bot oder „Daneben“). */
  bullRecord(t) {
    const b = this.bull;
    if (!b || b.current == null) return;
    const i = b.current;
    const name = this.participants[i].name;
    const r = b.record(t);
    if (!r.ok) {
      toast(r.reason, 4000);
      this.speaker.phrase('notIdentified');
      return;
    }
    const th = b.throws.get(i);
    if (Number.isFinite(th.dist)) this.speaker.phrase('bullDistance', name, Math.round(th.dist));
    else this.speaker.phrase('bullMiss', name);
    this.api.send('bull_throw', { player: { id: i, name }, distanceMm: Number.isFinite(th.dist) ? +th.dist.toFixed(1) : null, source: th.source });
    if (r.result) {
      if (r.result.decided) this.bullDecided(r.result.winner, true);
      else {
        this.speaker.phrase('throwAgain');
        // Nur Bots im Stechen: niemand würde „Nochmal“ drücken → selbst neu werfen lassen
        if (r.result.tie.every((k) => this.participants[k]?.bot)) {
          clearTimeout(this.bullRethrowTimer);
          this.bullRethrowTimer = setTimeout(() => this.bullRethrow(), 1800);
        }
      }
    }
    this.afterChange();
  },

  bullDecided(winner, auto) {
    const name = this.participants[winner].name;
    this.speaker.phrase('starts', name);
    this.api.send('bull_decided', { winner: { id: winner, name }, manual: !auto });
    clearTimeout(this.bullStartTimer);
    // kurz anzeigen, dann geht es los
    this.bullStartTimer = setTimeout(() => this.startAfterBull(winner), auto ? 2500 : 300);
  },

  startAfterBull(winner) {
    if (this.phase !== 'bulloff') return;
    this.phase = 'game';
    this.bull = null;
    this.newLocalGame({ ...this.matchCfg, firstPlayer: winner });
    this.startPullWindow(); // die Bull-Darts werden jetzt gezogen
    toast(`${this.participants[winner].name} beginnt`);
    this.afterChange();
  },

  bullRethrow() {
    if (!this.bull?.rethrow()) return;
    this.resetCameras(false);
    this.afterChange();
  },

  /**
   * Die letzten zwei Runden eines Spielers im laufenden Leg (neueste zuerst), als Kurztext je Spielart:
   * X01/121/Checkout: Punkte oder „Bust“, Cricket: Marks, Around the Clock: Felder weiter, Training: Punkte (+/−, ½).
   */
  lastRounds(i, n = 2) {
    const s = this.game?.state;
    if (!s?.turns) return [];
    const out = [];
    for (let k = s.turns.length - 1; k >= 0 && out.length < n; k--) {
      const t = s.turns[k];
      if (t.leg !== s.legNo) break;
      if (t.player !== i) continue;
      let txt;
      if (t.bust) txt = 'Bust';
      else if (this.isCricket()) txt = `${t.marks ?? t.score} M`;
      else if (this.isAtc()) txt = t.score > 0 ? `+${t.score}` : '0';
      else if (t.halved) txt = '½';
      else if (this.game.config.mode === 'bobs27' && Number.isFinite(t.delta)) txt = t.delta < 0 ? `−${-t.delta}` : `+${t.delta}`;
      else txt = String(t.score);
      out.push(txt);
    }
    return out;
  },

  lastRoundsHtml(i) {
    const r = this.lastRounds(i);
    if (!r.length) return '';
    return `<div class="p-last" title="Letzte Runden" aria-label="Letzte Runden: ${escapeHtml(r.join(', '))}">${r.map((t) => `<span>${escapeHtml(t)}</span>`).join('')}</div>`;
  },

  /** Knopf oben: zeigt, ob der Caller (Ansagen) an ist. */
  renderCaller() {
    const b = $('#btn-caller');
    if (!b) return;
    const on = !!settings.speech;
    b.textContent = on ? '🔊' : '🔇';
    b.setAttribute('aria-pressed', String(on));
    b.setAttribute('aria-label', on ? 'Caller (Ansagen) ist an – ausschalten' : 'Caller (Ansagen) ist aus – einschalten');
    b.classList.toggle('muted-off', !on);
  },

  /** Besuch über dem Tastenfeld (manueller Modus): wer wirft, Rest, die drei Darts, Summe, Korrektur-Hinweis. */
  renderVisitSum(sum) {
    const box = $('#visit-sum');
    if (!box || this.playMode !== 'manual') return;
    const t = sum.turn;
    const p = sum.players[t.player];
    const x01 = !this.isTraining() && !this.isAtc() && !this.isCricket();
    const darts = [0, 1, 2].map((i) => {
      const d = t.darts[i];
      const txt = t.total != null ? (i === 0 ? `Σ ${t.total}` : '') : d ? (d.unknown ? '?' : d.name) : '–';
      return `<button type="button" class="vs-dart${d ? ' filled' : ''}${this.selected === i ? ' sel' : ''}" data-vi="${i}" aria-label="Dart ${i + 1}${d ? `: ${escapeHtml(d.name)}` : ''} – antippen zum Korrigieren">${escapeHtml(txt)}</button>`;
    }).join('');
    const hint = this.selected >= 0 ? `Dart ${this.selected + 1} korrigieren – neuen Wert tippen` : t.darts.length ? 'Korrigieren: Dart antippen' : 'Punkte eingeben';
    box.innerHTML = `<div class="vs-head"><span>Besuch · <b>${escapeHtml(p?.name || '')}</b></span>${x01 && p ? `<span>Rest <b>${p.score}</b></span>` : ''}</div>
      <div class="vs-row">${darts}<span class="vs-total">${escapeHtml(String($('#turn-total').textContent))}</span></div>
      <small class="${this.selected >= 0 ? 'vs-fix' : 'muted'}">${hint}</small>`;
  },

  renderBullOff() {
    const panel = $('.score-panel');
    const on = this.phase === 'bulloff' && !!this.bull;
    panel.classList.toggle('bulloff-mode', on);
    $('#view-master').classList.toggle('bulloff-on', on); // manueller Modus: Scheibe zum Antippen einblenden
    $('#bulloff').hidden = !on;
    if (!on) return;
    const b = this.bull;
    const res = b.result;
    const cur = b.current;
    const best = res?.decided ? res.winner : null;
    const fmt = (d) => (Number.isFinite(d) ? `${d.toFixed(1)} mm` : 'daneben');
    $('#bulloff-list').innerHTML = b.order.map((i) => {
      const p = this.participants[i];
      const th = b.throws.get(i);
      const val = th ? fmt(th.dist) : i === cur ? 'wirft …' : '–';
      return `<li class="${i === cur ? 'now' : ''} ${i === best ? 'best' : ''}"><span>${escapeHtml(p.name)}${p.bot ? ' <small class="muted">Bot</small>' : ''}</span><b>${val}</b></li>`;
    }).join('');
    const st = $('#bulloff-status');
    st.className = 'bulloff-status';
    if (res?.decided) {
      st.classList.add('win');
      st.textContent = `🎯 ${this.participants[res.winner].name} beginnt${res.margin != null && Number.isFinite(res.margin) ? ` (${res.margin.toFixed(1)} mm näher)` : ''}`;
    } else if (res) {
      st.classList.add('tie');
      st.textContent = `${res.reason} – ${res.tie.map((i) => this.participants[i].name).join(' und ')} werfen neu (umgekehrte Reihenfolge). Darts ziehen oder „Neu werfen“.`;
    } else {
      st.textContent = `Runde ${b.round}: ${this.participants[cur].name} wirft auf die Mitte`;
    }
    $('#btn-bull-again').hidden = !(res && !res.decided);
    $('#btn-bull-miss').disabled = cur == null || this.isBotTurn();
    // Treffer auf der Scheibe anzeigen
    const marks = [];
    for (const [i, th] of b.throws) if (th.point) marks.push({ point: th.point, label: this.participants[i].name.slice(0, 2), bull: true });
    this.board.setDarts(marks, -1);
  },

  /** Bot wirft (beim Ausbullen und im Spiel) – mit Pausen, damit man zusehen kann. */
  maybeBot() {
    if (this.botTimer || this.mode !== 'local') return;
    if (this.phase === 'bulloff') {
      const b = this.bull;
      if (!b || b.current == null || !this.participants[b.current]?.bot) return;
      const lvl = botLevel(this.participants[b.current].bot);
      this.botTimer = setTimeout(() => {
        this.botTimer = null;
        if (this.phase !== 'bulloff' || !this.isBotTurn()) return;
        const t = bullThrow(lvl.sigma);
        this.bullRecord({ point: Math.hypot(t.point.x, t.point.y) > 225 ? null : t.point, errMm: 0, source: 'bot' });
      }, 1400);
      return;
    }
    const st = this.game.state;
    const part = this.participant();
    if (!part?.bot || st.finished) return;
    const delay = st.legOver ? 3000 : st.turn.complete ? 2200 : st.turn.darts.length ? 1100 : 1600;
    this.botTimer = setTimeout(() => {
      this.botTimer = null;
      const s2 = this.game.state;
      if (this.mode !== 'local' || this.phase !== 'game' || !this.participant()?.bot || s2.finished) return;
      if (s2.legOver || s2.turn.complete) { this.action({ kind: 'next' }); return; }
      const t = botDart(this.game, this.participant().bot);
      this.addDart(t.segment, { point: t.point, source: 'bot' });
    }, delay);
  },

  /** Am Spielende: Statistik anzeigen und (lokal) in den Spielerprofilen speichern. */
  renderMatchStats() {
    const box = $('#match-stats');
    const g = this.game;
    if (!g || !g.state.finished || this.mode === 'detect') { box.hidden = true; return; }
    if (this.mode === 'local' && !this.matchRecorded) {
      this.matchRecorded = true;
      const parts = g.config.players.map((_, i) => ({ profileId: this.participants?.[i]?.profileId || null, bot: this.participants?.[i]?.bot || null }));
      this.playerStore.recordMatch(g, parts);
      this.rematchLegs = g.config.legsToWin || 1;
    }
    const rows = this.isTraining()
      ? g.statRows()
      : this.isCricket()
      ? [['MPR (Marks pro Aufnahme)', 'mpr'], ['Marks', 'marks'], ['Punkte', 'points'], ['Darts', 'darts'], ['Beste Aufnahme (Marks)', 'bestTurnMarks'], ['5+ Marks', 'fiveMarks'], ['9 Marks', 'nineMarks'], ['Legs', 'legs']]
      : this.isAtc()
      ? [['Darts', 'darts'], ['Treffer', 'hits'], ['Trefferquote', 'hitRate'], ['Darts pro Feld', 'dartsPerTarget'], ['Bestes Leg (Darts)', 'bestLeg'], ['Legs', 'legs']]
      : [['Average', 'average'], ['First 9', 'first9'], ['Darts', 'darts'], ['180er', 's180'], ['140+', 's140'], ['100+', 's100'], ['Höchstes Checkout', 'highestCheckout'], ['Checkout-%', 'checkoutPct']];
    const stats = g.state.players.map((_, i) => g.playerStats(i));
    box.hidden = false;
    box.innerHTML = `<table class="measure"><tr><th>Statistik</th>${g.state.players.map((p) => `<th>${escapeHtml(p.name)}</th>`).join('')}</tr>`
      + rows.map(([label, k]) => `<tr><td>${label}</td>${stats.map((s) => `<td>${fmtStat(k, s[k])}</td>`).join('')}</tr>`).join('') + '</table>'
      + this.rematchHtml();
  },

  /** Nach dem Match: gleiche Spieler und Regeln, Anzahl Legs wählbar – startet erst mit „Weiter“. */
  canContinueMatch() {
    return this.mode === 'local' && this.phase === 'game' && !!this.game?.state.finished && !!this.participants?.length;
  },

  nextStarter() {
    const n = this.participants?.length || 1;
    return ((this.game?.config.firstPlayer ?? 0) + 1) % n;
  },

  rematchHtml() {
    if (!this.canContinueMatch()) return '';
    const legs = this.rematchLegs || this.game.config.legsToWin || 1;
    const names = this.game.state.players.map((p) => p.name);
    // Gesamtstand über alle Matches dieser Runde (das gerade beendete eingerechnet)
    const won = this.seriesWith(this.game.state.winner);
    const series = won.reduce((a, b) => a + b, 0) > 1
      ? `<div class="rematch-series">Gesamtstand: ${names.map((n, i) => `${escapeHtml(n)} <b>${won[i]}</b>`).join(' · ')}</div>` : '';
    const span = names.length === 2 && legs > 1 ? ` (höchstens ${2 * legs - 1} Legs)` : '';
    if (this.isTraining()) {
      return `<div class="rematch" id="rematch">
      <div><b>Nochmal spielen</b> <span class="muted small">– gleiche Spieler und Regeln</span></div>
      ${series}
      <p class="muted small">Es beginnt: <b>${escapeHtml(names[this.nextStarter()] || '')}</b></p>
      <button type="button" class="btn primary" id="btn-rematch">Weiter ›</button>
    </div>`;
    }
    return `<div class="rematch" id="rematch">
      <div><b>Weiter spielen</b> <span class="muted small">– gleiche Spieler und Regeln</span></div>
      ${series}
      <div class="rematch-legs">
        <span>Legs zum Sieg</span>
        <button type="button" class="btn small" data-rlegs="-1" aria-label="Weniger Legs"${legs <= 1 ? ' disabled' : ''}>−</button>
        <b id="rematch-legs">${legs}</b>
        <button type="button" class="btn small" data-rlegs="1" aria-label="Mehr Legs"${legs >= 21 ? ' disabled' : ''}>+</button>
      </div>
      <p class="muted small">${legs === 1 ? 'Ein Leg entscheidet.' : `Wer zuerst ${legs} Legs gewinnt${span}.`} Es beginnt: <b>${escapeHtml(names[this.nextStarter()] || '')}</b></p>
      <button type="button" class="btn primary" id="btn-rematch">Weiter ›</button>
    </div>`;
  },

  seriesWith(winner) {
    const n = this.game.state.players.length;
    const won = this.series?.length === n ? [...this.series] : Array(n).fill(0);
    if (winner != null && winner >= 0 && winner < n) won[winner]++;
    return won;
  },

  continueMatch() {
    if (!this.canContinueMatch()) return;
    const legs = this.rematchLegs || this.game.config.legsToWin || 1;
    const series = this.seriesWith(this.game.state.winner);
    const { firstPlayer, id, ...cfg } = { ...(this.matchCfg || this.game.config), legsToWin: legs };
    settings.game = { ...settings.game, legsToWin: legs };
    saveSettings();
    this.startMatch(cfg, this.participants, this.nextStarter(), { series });
    toast(`${this.isTraining() ? 'Neues Spiel' : 'Neues Match'} – ${this.participants[this.game.config.firstPlayer]?.name} beginnt`);
  },

  /** Aufnahme als Summe eintragen (Tastenfeld „Aufnahme“). */
  enterTotal(total, checkoutDarts) {
    const g = this.game;
    if (this.mode === 'detect') return toast('Im Modus „Nur Erkennung“ nicht möglich');
    if (!this.allowsTotal()) return toast('In diesem Spielmodus jeden Dart einzeln eintragen');
    const check = () => {
      if (this.isBotTurn()) return 'Der Bot ist am Wurf';
      if (!this.isMyTurn()) return 'Der Gegner ist am Wurf';
      return null;
    };
    let err = check();
    if (err) return toast(err);
    const seqBefore = g.state.turn.seq;
    if (g.state.turn.complete && !g.state.finished && !g.state.legOver) this.action({ kind: 'next' });
    // Nach dem Weiterschalten erneut prüfen – die Summe darf nie beim nächsten Spieler (oder Bot) landen
    err = check();
    if (err) return toast(err);
    if (g.state.turn.seq !== seqBefore && this.mode === 'online') return;
    if (g.state.turn.darts.length) return toast('In dieser Aufnahme sind schon Darts eingetragen');
    this.action({ kind: 'total', s: total, d: checkoutDarts });
  },

  isAtc() { return this.game?.config.mode === 'atc' && this.mode !== 'detect'; },
  isCricket() { return this.game?.config.mode === 'cricket' && this.mode !== 'detect'; },
  /** Trainings-/Partyspiele (121, Bob's 27, Shanghai, Halve-It, Highscore) mit eigener Anzeige-Schnittstelle. */
  isTraining() { return !!this.game?.isTraining && this.mode !== 'detect'; },
  isX01() { return this.mode !== 'detect' && !this.isAtc() && !this.isCricket() && !this.isTraining(); },
  /** Aufnahme als Summe eintragen: X01 und Highscore. */
  allowsTotal() { return this.isX01() || (this.isTraining() && this.game.config.mode === 'highscore'); },

  /** Ansage nach einer Aufnahme: X01 = Punkte, Around the Clock = nächstes Ziel. */
  speakTurn(sum) {
    if (this.isTraining()) {
      const text = this.game.speech(sum, settings.speechLang);
      if (text) { this.speaker.say(text); return; }
    }
    if (sum.mode === 'cricket' && !sum.turn.checkout) {
      this.speaker.say(phrase(settings.speechLang, 'cricketMarks', sum.turn.score));
      return;
    }
    if (sum.mode === 'atc' && !sum.turn.checkout) {
      const p = sum.players[sum.turn.player];
      if (p?.display && p.display !== '✓') this.speaker.say(phrase(settings.speechLang, 'atcTarget', p.display));
      return;
    }
    this.speaker.turn(sum.turn, sum.finished);
  },

  /** Cricket-Tafel: Marks je Feld und Spieler. */
  renderCricket(sum) {
    const box = $('#cricket-board');
    const on = this.isCricket() && this.phase !== 'bulloff';
    box.hidden = !on;
    if (!on) return;
    const sym = (m) => (m >= 3 ? '<span class="m3">⊗</span>' : m === 2 ? '✕' : m === 1 ? '/' : '');
    const cur = sum.turn.player;
    const head = `<tr><th></th>${sum.players.map((p, i) => `<th class="${i === cur ? 'cur' : ''}">${escapeHtml(p.name)}</th>`).join('')}</tr>`;
    const rows = CRICKET_NUMBERS.map((n) => {
      const dead = sum.players.every((p) => p.marks[n] >= 3);
      return `<tr class="${dead ? 'dead' : ''}"><td>${n === 25 ? 'Bull' : n}</td>${sum.players.map((p, i) => `<td class="${i === cur ? 'cur' : ''}">${sym(p.marks[n])}</td>`).join('')}</tr>`;
    }).join('');
    const pts = `<tr><td>Punkte</td>${sum.players.map((p, i) => `<td class="pts ${i === cur ? 'cur' : ''}">${p.score}</td>`).join('')}</tr>`;
    box.innerHTML = `<table>${head}${rows}${pts}</table>`;
  },

  /** Wurfpositionen des laufenden Spiels in die Spielerprofile übernehmen (für die Heatmap). */
  syncProfileThrows() {
    if (this.mode !== 'local' || !this.game) return;
    const byProfile = {};
    (this.participants || []).forEach((part, i) => {
      if (!part?.profileId || part.bot) return;
      byProfile[part.profileId] = this.game.state.dartLog.filter((e) => e.player === i && e.src !== 'bot');
    });
    if (Object.keys(byProfile).length) this.playerStore.syncThrows(this.game.config.id, byProfile);
  },

  /**
   * Heatmap anzeigen – für ein Profil (gespeicherte Darts, filterbar) oder für Punkte aus dem laufenden Spiel.
   */
  openHeatmap({ title, profileId = null, points = null }) {
    const dlg = $('#dlg-heat');
    $('#heat-title').textContent = title;
    $('#heat-filter-row').hidden = !profileId;
    if (!this.heatBoard) this.heatBoard = new BoardView($('#heat-board'));
    const draw = () => {
      const limit = Number($('#heat-filter').value) || 0;
      const list = profileId ? this.playerStore.throws(profileId, limit).map((t) => ({ x: t.x, y: t.y })) : points.map((t) => ({ x: t.x, y: t.y }));
      this.heatBoard.setHeat(list.length ? densityGrid(list) : null, list.length <= 400 ? list : []);
      const a = analyzeThrows(list);
      const st = $('#heat-stats');
      if (!a.count) {
        st.innerHTML = '<p>Noch keine Darts mit Position. Mit Kamera spielen oder Darts auf der Scheibe antippen.</p>';
        return;
      }
      const g = a.t20;
      st.innerHTML = `
        <p><b>${a.count}</b> Darts mit Position</p>
        ${g.count >= 5 ? `<p>Um <b>Triple 20</b> (${g.count} Darts im Umkreis von 45 mm):</p>
          <div class="big">im Mittel ${g.text}</div>
          <p>Streuradius ${g.spread.toFixed(1)} mm · Triple-20-Quote ${g.tripleRate.toFixed(1)} %</p>` : '<p>Zu wenige Darts um Triple 20 für eine Auswertung (mind. 5).</p>'}
        ${a.bull.count >= 5 ? `<p>Um das <b>Bull</b> (${a.bull.count} Darts): im Mittel ${a.bull.text}, Streuradius ${a.bull.spread.toFixed(1)} mm</p>` : ''}
        <table class="measure"><tr><th>Häufigste Felder</th><th>Darts</th><th>Anteil</th></tr>
        ${a.top.map((t) => `<tr><td>${t.name}</td><td>${t.count}</td><td>${t.pct.toFixed(1)} %</td></tr>`).join('')}</table>`;
    };
    $('#heat-filter').onchange = draw;
    draw();
    dlg.showModal();
  },

  // ---------- Mehrere Kameras: Live-Bilder und zusammengeführtes Bild ----------
  camColor(camId) {
    const palette = ['#ff9f43', '#a55eea', '#26de81', '#fd79a8', '#48dbfb', '#feca57'];
    const ids = [...this.cams.keys()];
    const i = ids.indexOf(camId);
    return palette[(i < 0 ? ids.length : i) % palette.length];
  },

  /** Empfohlene Aufstellung für 1–6 Kameras (Ergebnis des Kamera-Simulators). */
  renderPlacement() {
    const p = placementFor(Number($('#placement-n').value));
    $('#placement-svg').innerHTML = placementSvg(p.n);
    const r = p.result;
    $('#placement-text').innerHTML = `
      <ol>${p.cams.map((c) => `<li><b>${c.where}</b>: ${c.position}</li>`).join('')}</ol>
      <p>Jede Kamera auf die Scheibenmitte richten, ganze Scheibe im Bild, Blickwinkel ≈ ${p.tilt}° zur Scheibe (Abstand ≈ ${p.distance} cm).
      Nach dem Kalibrieren zeigt die Kameraliste den tatsächlichen Blickwinkel.</p>
      <p>${escapeHtml(p.note)}</p>
      ${p.risk ? `<p>Fehlwürfe können eine Kamera treffen: hier ≈ ${fmtAvg(p.risk.per10k)} von 10.000 Darts (bei Anfängern ≈ ${fmtAvg(p.risk.beginner)}).
      ${p.risk.safer ? `${escapeHtml(p.risk.safer.text)} nur ≈ ${fmtAvg(p.risk.safer.per10k)} – bei etwas mehr Rückfragen.` : ''}</p>` : ''}
      ${p.alternative ? `<p><b>Alternative</b> (im Bild gelb „A“): ${escapeHtml(p.alternative.label)}</p>
      <ol>${p.alternative.cams.map((c) => `<li><b>${c.where}</b>: ${c.position}</li>`).join('')}</ol>
      <p class="muted">Alternative im Simulator: ${fmtAvg(p.alternative.result.auto)} % automatisch gewertet, Kamera-Treffer ≈ ${fmtAvg(p.alternative.risk.per10k)} von 10.000 Darts (Anfänger ≈ ${fmtAvg(p.alternative.risk.beginner)}).</p>` : ''}
      <p class="muted">Im Simulator (virtuelle Spiele${p.misses ? ', mit Werfer und Fehlwürfen' : ''}): ${fmtAvg(r.auto)} % automatisch gewertet, ${fmtAvg(r.asked)} % Rückfrage,
      ${r.wrong ? `${r.wrong.toFixed(2)} % falsch` : 'keine Fehlwertung'}${r.missed >= 0.05 ? `, ${fmtAvg(r.missed)} % nicht gesehen` : ''}.
      ${p.misses ? `Darts neben der Scheibe: ${fmtAvg(p.misses.zero)} % automatisch als 0 gezählt, der Rest wird nachgefragt${p.misses.wrong ? '' : ', keiner als Feld gewertet'}.` : ''}
      Ohne Licht und Schatten gerechnet – an der echten Scheibe mit dem Messmodus prüfen.</p>`;
  },

  /** Aufstellungs-Check einer Kamera aus ihrer Kalibrierung (Blickwinkel, Auflösung, ganze Scheibe im Bild). */
  viewHint(id, c) {
    if (!c.calibrated || c.moved) return '';
    const node = c.node || (c.local ? this.localCam : null);
    const points = node ? node.calibration : c.calibPoints;
    const size = node ? { w: node.vw, h: node.vh } : c.size;
    const lens = node ? node.lens : c.calibLens;
    if (!points) return '';
    const key = JSON.stringify([points, size, lens]);
    if (c.viewKey !== key) { c.viewKey = key; c.view = assessView(points, size?.w ? size : undefined, lens); }
    const v = c.view;
    if (!v) return '';
    const lt = lensText(lens);
    return `<br><small class="view view-${v.rating}">${v.rating === 'gut' ? '✓' : '⚠️'} ${escapeHtml(v.text)}${lt ? ` · ${escapeHtml(lt)}` : ''}${v.notes.length ? ` – ${escapeHtml(v.notes.join('; '))}` : ''}</small>`;
  },

  /** Kalibrierung einer Zusatzkamera übernehmen (nur für die Anzeige der Ringe im Live-Bild). */
  setRemoteCalib(camId, points, lens = null) {
    const c = this.cams.get(camId);
    if (!c) return;
    c.calibPoints = points || null;
    c.calibLens = lens || null;
    try {
      c.map = points ? makeMapping(points, lens) : null;
    } catch { c.map = null; }
    c.Hinv = c.map?.Hinv || null;
  },

  /** Kacheln mit dem Live-Bild jeder Zusatzkamera (Video bleibt erhalten, nur Texte werden aktualisiert). */
  renderRemoteCams() {
    const box = $('#remote-cams');
    for (const [id, tile] of this.remoteTiles) {
      if (!this.cams.has(id)) { tile.el.remove(); this.remoteTiles.delete(id); }
    }
    for (const [id, c] of this.cams) {
      if (c.local) continue;
      let tile = this.remoteTiles.get(id);
      if (!tile) {
        const el = document.createElement('div');
        el.className = 'remote-cam';
        el.innerHTML = `<div class="remote-cam-head"><i></i><b></b><small></small></div>
          <div class="video-box"><video playsinline autoplay muted></video><canvas></canvas><span class="video-hint">Warte auf Live-Bild …</span></div>`;
        box.appendChild(el);
        tile = { el, video: el.querySelector('video'), canvas: el.querySelector('canvas'), hint: el.querySelector('.video-hint'), stream: null };
        this.remoteTiles.set(id, tile);
      }
      tile.el.querySelector('i').style.borderColor = this.camColor(id);
      tile.el.querySelector('b').textContent = c.name || id;
      tile.el.querySelector('small').textContent = c.moved ? 'verschoben – neu kalibrieren' : c.calibrated ? 'kalibriert · erkennt selbst und sendet die Treffer' : 'noch nicht kalibriert';
      if (c.stream !== tile.stream) {
        tile.stream = c.stream || null;
        tile.video.srcObject = tile.stream;
        if (tile.stream) tile.video.play().catch(() => {});
        tile.hint.hidden = !!tile.stream;
      }
    }
  },

  drawRemoteOverlays() {
    for (const [id, tile] of this.remoteTiles) {
      const c = this.cams.get(id);
      if (!c || !tile.stream) continue;
      const camLike = { Hinv: c.Hinv, boardToImage: (p) => c.map.toImage(p), lastDart: c.lastDart };
      drawOverlay(tile.canvas, tile.video, camLike);
    }
  },

  /** Zusammengeführtes Bild: Punkt jeder Kamera (Ring in Kamerafarbe) und Linie zum Ergebnis. */
  renderCamHints(darts) {
    const hints = [];
    const used = new Set();
    for (const d of darts) {
      const h = d.rid && this.camHints.get(d.rid);
      if (!h || d.corrected) continue;
      const to = d.point || h.point;
      for (const det of h.dets) {
        hints.push({ x: det.x, y: det.y, color: this.camColor(det.camId), to });
        used.add(det.camId);
      }
    }
    this.board.setCamHints(hints);
    const legend = $('#cam-legend');
    legend.hidden = !used.size;
    if (used.size) {
      legend.innerHTML = [...used].map((id) => `<span><i style="border-color:${this.camColor(id)}"></i>${escapeHtml(this.cams.get(id)?.name || 'Kamera')}</span>`).join('')
        + '<span><i class="res"></i>Ergebnis</span>';
    }
  },

  // ---------- Schnitt-Rechner ----------
  renderAverage(sum) {
    const box = $('#avg-box');
    const show = this.mode !== 'detect' && this.phase !== 'bulloff' && this.game;
    box.hidden = !show;
    if (!show) return;
    const i = sum.turn.player;
    $('#avg-name').textContent = sum.players[i]?.name || '';
    $('#btn-heat-game').hidden = false;
    if (this.isTraining()) {
      const b = this.game.avgBox(i);
      $('#avg-title').textContent = b.title;
      $('#avg-match').textContent = b.big;
      $('#avg-match').nextElementSibling.textContent = b.bigLabel;
      $('#avg-grid').innerHTML = b.cells.map(([k, v]) => `<div><small>${escapeHtml(k)}</small><b>${escapeHtml(v)}</b></div>`).join('');
      $('#btn-avg-calc').hidden = true;
      return;
    }
    if (this.isCricket()) {
      const st = this.game.playerStats(i);
      const pl = sum.players[i];
      $('#avg-title').textContent = 'Cricket';
      $('#avg-match').textContent = st.mpr != null ? st.mpr.toFixed(2) : '–';
      $('#avg-match').nextElementSibling.textContent = 'MPR – Marks pro Aufnahme';
      const cells = [
        ['Punkte', String(pl.score)],
        ['Offene Felder', pl.open.map((n) => (n === 25 ? 'Bull' : n)).join(', ') || '–'],
        ['Marks / Darts', `${st.marks} / ${st.darts}`],
        ['Beste Aufnahme', `${st.bestTurnMarks} Marks`],
        ['5+ Marks', String(st.fiveMarks)],
        ['Darts im Leg', String(this.game.state.players[i].legDarts)],
      ];
      $('#avg-grid').innerHTML = cells.map(([k, v]) => `<div><small>${k}</small><b>${escapeHtml(v)}</b></div>`).join('');
      $('#btn-avg-calc').hidden = true;
      return;
    }
    if (this.isAtc()) {
      const st = this.game.playerStats(i);
      const left = sum.players[i].score;
      $('#avg-match').textContent = st.hitRate != null ? `${fmtAvg(st.hitRate)} %` : '–';
      $('#avg-match').nextElementSibling.textContent = 'Trefferquote im Spiel';
      $('#avg-title').textContent = 'Trefferquote';
      const cells = [
        ['Ziel', sum.players[i].display],
        ['Felder noch offen', String(left)],
        ['Treffer / Darts', `${st.hits} / ${st.darts}`],
        ['Darts pro Feld', st.dartsPerTarget != null ? st.dartsPerTarget.toFixed(1) : '–'],
        ['Darts im Leg', String(st.legDarts)],
        ['Bei dieser Quote noch', st.dartsPerTarget && left ? `≈ ${Math.ceil(st.dartsPerTarget * left)} Darts` : '–'],
      ];
      $('#avg-grid').innerHTML = cells.map(([k, v]) => `<div><small>${k}</small><b>${escapeHtml(v)}</b></div>`).join('');
      $('#btn-avg-calc').hidden = true;
      return;
    }
    $('#avg-match').nextElementSibling.textContent = '3-Dart-Schnitt im Spiel';
    $('#avg-title').textContent = 'Schnitt';
    $('#btn-avg-calc').hidden = false;
    const a = liveAverages(this.game, i);
    $('#avg-match').textContent = fmtAvg(a.match);
    const cells = [
      ['Leg-Schnitt', fmtAvg(a.leg)],
      ['First 9', fmtAvg(a.first9)],
      ['Letzte 5 Aufnahmen', fmtAvg(a.last5)],
      ['Punkte pro Dart', fmtAvg(a.perDart)],
      ['Darts im Leg / Spiel', `${a.legDarts} / ${a.darts}`],
      ['Bei diesem Schnitt noch', a.projectedTurns ? `≈ ${a.projectedTurns} Aufnahme${a.projectedTurns === 1 ? '' : 'n'}` : '–'],
    ];
    $('#avg-grid').innerHTML = cells.map(([k, v]) => `<div><small>${k}</small><b>${v}</b></div>`).join('');
  },

  /** Schnitt ansagen – nach jeder Aufnahme oder am Leg-Ende (Einstellung „Schnitt ansagen“). */
  announceAverage(type, payload) {
    const mode = settings.avgSpeech;
    if (mode === 'off' || this.mode === 'detect' || !this.game || this.isTraining()) return;
    const lang = settings.speechLang;
    if (this.isCricket()) {
      if (type === 'leg_completed') {
        this.game.state.players.forEach((p, i) => {
          const st = this.game.playerStats(i);
          if (st.mpr != null) this.speaker.phrase('mpr', p.name, speakAvg(st.mpr, lang));
        });
      }
      return;
    }
    if (this.isAtc()) {
      // Around the Clock: am Leg-Ende die Trefferquote ansagen
      if (type === 'leg_completed') {
        this.game.state.players.forEach((p, i) => {
          const st = this.game.playerStats(i);
          if (st.hitRate != null) this.speaker.phrase('hitRate', p.name, speakAvg(st.hitRate, lang));
        });
      }
      return;
    }
    if (type === 'turn_completed' && mode === 'turn' && payload.player && !payload.checkout && !payload.corrected) {
      const a = liveAverages(this.game, payload.player.id);
      if (a.match != null) this.speaker.phrase('average', payload.player.name, speakAvg(a.match, lang));
    }
    if (type === 'leg_completed') {
      this.game.state.players.forEach((p, i) => {
        const a = liveAverages(this.game, i);
        if (a.leg != null) this.speaker.phrase('legAverage', p.name, speakAvg(a.leg, lang));
      });
    }
  },

  openCalc() {
    const upd = () => {
      const pts = Number($('#calc-points').value), darts = Number($('#calc-darts').value);
      const avg = threeDartAvg(pts, darts);
      $('#calc-avg-result').textContent = avg != null && pts >= 0
        ? `3-Dart-Schnitt ${fmtAvg(avg)} · ${fmtAvg(pts / darts)} Punkte pro Dart`
        : 'Bitte Punkte und Darts eingeben';
      const pts2 = Number($('#calc-points2').value), avg2 = Number($('#calc-avg').value);
      const need = dartsNeeded(pts2, avg2);
      $('#calc-darts-result').textContent = need ? `≈ ${need} Darts (${Math.ceil(need / 3)} Aufnahmen)` : 'Bitte Punkte und Schnitt eingeben';
    };
    for (const id of ['#calc-points', '#calc-darts', '#calc-points2', '#calc-avg']) $(id).oninput = upd;
    // Vorbelegung: aktueller Spieler mit seinen Punkten und Darts
    const i = this.game.state.turn.player;
    const a = liveAverages(this.game, i);
    if (a.darts) { $('#calc-points').value = a.points; $('#calc-darts').value = a.darts; }
    $('#calc-points2').value = this.game.config.startScore;
    if (a.match) $('#calc-avg').value = a.match.toFixed(1);
    upd();
    const g = this.game;
    $('#calc-table').innerHTML = '<tr><th>Spieler</th><th>Spiel</th><th>Leg</th><th>First 9</th><th>Letzte 5</th><th>Darts</th></tr>'
      + g.state.players.map((p, k) => {
        const s = liveAverages(g, k);
        return `<tr><td>${escapeHtml(p.name)}</td><td>${fmtAvg(s.match)}</td><td>${fmtAvg(s.leg)}</td><td>${fmtAvg(s.first9)}</td><td>${fmtAvg(s.last5)}</td><td>${s.darts}</td></tr>`;
      }).join('');
    $('#dlg-calc').showModal();
  },

  // ---------- Neues Spiel ----------
  openNewGame() {
    if (this.mode === 'online') {
      if (this.online?.role !== 'host') return toast('Nur der Gastgeber kann ein neues Spiel starten');
    }
    const f = $('#form-newgame');
    const g = settings.game;
    f.mode.value = ['atc', 'cricket'].includes(g.mode) || isTrainingMode(g.mode) ? g.mode : 'x01';
    f.coStart.value = String(g.coStart || 121);
    f.coRounds.value = g.coRounds || 10;
    f.coVisits.value = String(g.coVisits || 3);
    f.coFail.value = g.coFail === 'reset' ? 'reset' : 'stay';
    f.ctRange.value = ['all', 'low', 'mid', 'high'].includes(g.ctRange) ? g.ctRange : 'all';
    f.ctRounds.value = String([10, 20, 30, 50].includes(Number(g.ctRounds)) ? Number(g.ctRounds) : 20);
    f.ctVisits.value = String([1, 2, 3].includes(Number(g.ctVisits)) ? Number(g.ctVisits) : 1);
    f.bobsBull.checked = g.bobsBull !== false;
    f.bobsMinus.checked = !!g.bobsMinus;
    f.shRounds.value = String(Number(g.shRounds) === 20 ? 20 : 7);
    f.shWin.checked = g.shWin !== false;
    f.hsRounds.value = String(g.hsRounds || 10);
    f.cricketVariant.value = g.cricketVariant || 'standard';
    f.cricketLegs.value = g.legsToWin || 1;
    f.atcHit.value = g.atcHit || 'any';
    f.atcBull.checked = !!g.atcBull;
    f.atcJump.checked = !!g.atcJump;
    f.atcLegs.value = g.legsToWin || 1;
    const showMode = () => {
      $('#ng-atc').hidden = f.mode.value !== 'atc';
      $('#ng-cricket').hidden = f.mode.value !== 'cricket';
      $('#ng-x01').hidden = f.mode.value !== 'x01';
      for (const m of Object.keys(TRAINING_MODES)) $(`#ng-${m}`).hidden = f.mode.value !== m;
    };
    f.mode.onchange = showMode;
    showMode();
    f.startScore.value = String(g.startScore);
    f.outMode.value = g.outMode;
    f.inMode.value = g.inMode;
    f.legsToWin.value = g.legsToWin;
    f.setsToWin.value = String([1, 2, 3, 4, 5, 7].includes(Number(g.setsToWin)) ? Number(g.setsToWin) : 1);
    const legsLabel = () => { $('#ng-legs-label').textContent = Number(f.setsToWin.value) > 1 ? 'Legs je Satz' : 'Legs zum Sieg'; };
    f.setsToWin.onchange = legsLabel;
    legsLabel();
    f.starter.value = g.starter || 'bull';
    const online = this.mode === 'online';
    // Namen geänderter Profile übernehmen, gelöschte Profile als Gast behalten
    this.ngParts = (g.participants || g.players.map((name) => ({ name }))).map((p) => {
      const prof = p.profileId ? this.playerStore.get(p.profileId) : null;
      return prof ? { ...p, name: prof.name } : { ...p, profileId: null };
    });
    $$('#form-newgame .row, #form-newgame .participants').forEach((el) => { if (el.querySelector('#ng-profile, #ng-guest, #ng-bot') || el.id === 'ng-participants') el.hidden = online; });
    f.starter.closest('label').hidden = online;
    $('#ng-bot').innerHTML = BOT_LEVELS.map((l) => `<option value="${l.id}">Bot: ${l.name} (Ø ~${l.average})</option>`).join('');
    $('#ng-bot').value = '3';
    this.renderNgParts();
    const dlg = $('#dlg-newgame');
    dlg.onclose = () => {
      if (dlg.returnValue !== 'ok') return;
      const mode = ['atc', 'cricket'].includes(f.mode.value) || isTrainingMode(f.mode.value) ? f.mode.value : 'x01';
      const legsInput = mode === 'atc' ? f.atcLegs : mode === 'cricket' ? f.cricketLegs : f.legsToWin;
      const cfg = {
        mode,
        startScore: Number(f.startScore.value), outMode: f.outMode.value, inMode: f.inMode.value,
        legsToWin: isTrainingMode(mode) ? 1 : Math.max(1, Number(legsInput.value) || 1),
        setsToWin: mode === 'x01' ? Math.min(13, Math.max(1, Number(f.setsToWin.value) || 1)) : 1,
        atcHit: f.atcHit.value, atcBull: f.atcBull.checked, atcJump: f.atcJump.checked,
        cricketVariant: f.cricketVariant.value === 'cutthroat' ? 'cutthroat' : 'standard',
        coStart: Math.min(170, Math.max(2, Number(f.coStart.value) || 121)),
        coRounds: Math.min(50, Math.max(1, Number(f.coRounds.value) || 10)),
        coVisits: Math.min(5, Math.max(1, Number(f.coVisits.value) || 3)),
        coFail: f.coFail.value === 'reset' ? 'reset' : 'stay',
        ctRange: ['all', 'low', 'mid', 'high'].includes(f.ctRange.value) ? f.ctRange.value : 'all',
        ctRounds: Math.min(100, Math.max(1, Number(f.ctRounds.value) || 20)),
        ctVisits: Math.min(3, Math.max(1, Number(f.ctVisits.value) || 1)),
        bobsBull: f.bobsBull.checked, bobsMinus: f.bobsMinus.checked,
        shRounds: Number(f.shRounds.value) === 20 ? 20 : 7, shWin: f.shWin.checked,
        hsRounds: Math.min(30, Math.max(1, Number(f.hsRounds.value) || 10)),
      };
      // 121 spielt immer Double Out – das erzwingt das Spiel selbst; die gespeicherte X01-Auswahl bleibt unverändert
      if (online) {
        // Nur die Spielregeln merken – die Spielerliste der lokalen Spiele bleibt unverändert
        settings.game = { ...settings.game, ...cfg };
        saveSettings();
        this.newLocalGame({ ...cfg, players: this.game.config.players });
        this.online.send({ t: 'game', game: this.game.toJSON() });
        this.resetCameras(false);
        this.afterChange();
        return;
      }
      if (!this.ngParts.length) return;
      const starter = f.starter.value;
      settings.game = { ...settings.game, ...cfg, players: this.ngParts.map((p) => p.name), participants: this.ngParts, starter };
      if (this.mode === 'detect') { settings.detectOnly = false; $('#api-detect-only').checked = false; }
      saveSettings();
      this.startMatch(cfg, this.ngParts, starter);
    };
    dlg.showModal();
  },

  renderNgParts() {
    const parts = this.ngParts;
    $('#ng-participants').innerHTML = parts.map((p, i) => `
      <li><span>${i + 1}. ${escapeHtml(p.name)} <span class="tag">${p.bot ? 'Bot' : p.profileId ? 'Profil' : 'Gast'}</span></span>
        <button type="button" class="btn small ghost" data-ng="up" data-i="${i}" ${i ? '' : 'disabled'} aria-label="nach oben">↑</button>
        <button type="button" class="btn small ghost" data-ng="down" data-i="${i}" ${i < parts.length - 1 ? '' : 'disabled'} aria-label="nach unten">↓</button>
        <button type="button" class="btn small ghost" data-ng="del" data-i="${i}" aria-label="entfernen">✕</button></li>`).join('')
      || '<li class="muted">Noch niemand – Spieler, Gast oder Bot hinzufügen</li>';
    const avail = this.playerStore.list().filter((p) => !parts.some((x) => x.profileId === p.id));
    $('#ng-profile').innerHTML = avail.length
      ? avail.map((p) => `<option value="${p.id}">${escapeHtml(p.name)}</option>`).join('')
      : '<option value="">– keine weiteren Profile (unter 👥 anlegen) –</option>';
    $('#ng-add-profile').disabled = !avail.length || parts.length >= 8;
    $('#ng-add-guest').disabled = parts.length >= 8;
    $('#ng-add-bot').disabled = parts.length >= 8;
    $('#ng-start').disabled = this.mode !== 'online' && !parts.length;
    $('#ng-error').textContent = '';
  },

  bindNewGame() {
    const uniqueName = (name) => {
      let n = name, k = 2;
      while (this.ngParts.some((p) => p.name.toLowerCase() === n.toLowerCase())) n = `${name} ${k++}`;
      return n;
    };
    $('#ng-participants').onclick = (e) => {
      const b = e.target.closest('[data-ng]');
      if (!b) return;
      const i = Number(b.dataset.i);
      const p = this.ngParts;
      if (b.dataset.ng === 'del') p.splice(i, 1);
      if (b.dataset.ng === 'up' && i > 0) [p[i - 1], p[i]] = [p[i], p[i - 1]];
      if (b.dataset.ng === 'down' && i < p.length - 1) [p[i + 1], p[i]] = [p[i], p[i + 1]];
      this.renderNgParts();
    };
    $('#ng-add-profile').onclick = () => {
      const prof = this.playerStore.get($('#ng-profile').value);
      if (prof) this.ngParts.push({ name: uniqueName(prof.name), profileId: prof.id });
      this.renderNgParts();
    };
    $('#ng-add-guest').onclick = () => {
      const name = $('#ng-guest').value.trim();
      if (!name) { $('#ng-error').textContent = 'Bitte einen Namen für den Gast eingeben'; return; }
      this.ngParts.push({ name: uniqueName(name.slice(0, 20)) });
      $('#ng-guest').value = '';
      this.renderNgParts();
    };
    $('#ng-add-bot').onclick = () => {
      const lvl = Number($('#ng-bot').value);
      this.ngParts.push({ name: uniqueName(botName(lvl)), bot: lvl });
      this.renderNgParts();
    };
  },

  // ---------- Spielerverwaltung ----------
  openPlayers() {
    this.renderPlayers();
    $('#pl-detail').hidden = true;
    $('#dlg-players').showModal();
  },

  historyModeName(h) {
    return (isTrainingMode(h.mode) ? describeTraining(h) : h.mode === 'cricket'
      ? `Cricket${h.cricketVariant === 'cutthroat' ? ' (Cut-Throat)' : ''}`
      : h.mode === 'atc'
      ? `Around the Clock${h.atcHit === 'double' ? ' (Doubles)' : h.atcHit === 'triple' ? ' (Triples)' : ''}${h.atcBull ? ' + Bull' : ''}`
      : `${h.startScore} ${h.outMode === 'double' ? 'DO' : h.outMode === 'master' ? 'MO' : 'SO'}`) + (h.setsToWin > 1 ? ` · ${h.setsToWin} Sätze à ${h.legsToWin} Legs` : h.legsToWin > 1 ? ` · First to ${h.legsToWin}` : '');
  },

  /** „Entwicklung über die Zeit“ im Spieler-Detail (neu zeichnen bei Kennzahl-/Zeitraumwechsel). */
  renderProgress(id) {
    const box = $('#pg-box');
    if (!box) return;
    const avail = availableMetrics(this.playerStore.history, id);
    if (!avail.length) {
      box.innerHTML = '<p class="pg-empty">Noch keine abgeschlossenen Spiele mit diesem Spielerprofil – nach dem ersten Spiel erscheint hier der Verlauf.</p>';
      return;
    }
    const pick = avail.find((a) => a.metric.id === this.pgMetric) || avail[0];
    this.pgMetric = pick.metric.id;
    const range = ['all', '50', '20'].includes(this.pgRange) ? this.pgRange : 'all';
    const all = seriesFor(this.playerStore.history, id, pick.metric.id);
    const pts = range === 'all' ? all : all.slice(-Number(range));
    const vals = pts.map((p) => p.value);
    const cmp = compareFirstLast(vals, 10);
    const m = pick.metric;
    const sign = (d) => (d > 0 ? '▲ +' : d < 0 ? '▼ −' : '± ');
    box.innerHTML = `<div class="pg-filters">
        <label class="field">Kennzahl
          <select id="pg-metric">${avail.map((a) => `<option value="${a.metric.id}"${a.metric.id === m.id ? ' selected' : ''}>${escapeHtml(a.metric.label)} (${a.count})</option>`).join('')}</select>
        </label>
        <label class="field">Zeitraum
          <select id="pg-range"><option value="all">alle Spiele</option><option value="50">letzte 50</option><option value="20">letzte 20</option></select>
        </label>
      </div>
      <div class="pg-tiles">
        ${cmp ? `<div class="pg-tile"><small>Erste ${cmp.n} Spiele</small><b>${fmtMetric(cmp.first, m)}</b></div>
        <div class="pg-tile"><small>Letzte ${cmp.n} Spiele</small><b>${fmtMetric(cmp.last, m)}</b></div>
        <div class="pg-tile"><small>Veränderung</small><b>${sign(cmp.delta)}${fmtMetric(Math.abs(cmp.delta), m)}</b></div>` : ''}
        <div class="pg-tile"><small>Bestwert</small><b>${fmtMetric(Math.max(...vals), m)}</b></div>
      </div>
      <div class="pg-legend"><span><span class="pg-key dot"></span>einzelnes Spiel</span>${pts.length > 1 ? '<span><span class="pg-key line"></span>Schnitt der letzten 5 Spiele</span>' : ''}</div>
      <div id="pg-chart"></div>
      <details><summary>Als Tabelle</summary>
        <div class="table-wrap"><table class="measure"><tr><th>Datum</th><th>Modus</th><th>Wert</th><th>Schnitt (5)</th></tr>
        ${((avg) => pts.map((p, i) => ({ p, a: avg[i] })).reverse().slice(0, 200).map(({ p, a }) => `<tr><td>${new Date(p.t).toLocaleDateString('de-DE')}</td><td>${escapeHtml(this.historyModeName(p.entry))}</td><td>${fmtMetric(p.value, m)}</td><td>${fmtMetric(a, m)}</td></tr>`).join(''))(movingAverage(vals, 5))}
        </table></div>${pts.length > 200 ? '<p class="muted small">Die neuesten 200 Spiele sind aufgeführt.</p>' : ''}
      </details>`;
    $('#pg-range').value = range;
    $('#pg-metric').onchange = (e) => { this.pgMetric = e.target.value; this.renderProgress(id); };
    $('#pg-range').onchange = (e) => { this.pgRange = e.target.value; this.renderProgress(id); };
    renderProgressChart($('#pg-chart'), pts, m, (h) => this.historyModeName(h));
  },

  renderPlayers() {
    const list = this.playerStore.list();
    $('#pl-table').innerHTML = '<tr><th>Spieler</th><th>Spiele</th><th>Siege</th><th>Average</th><th>First 9</th><th>180er</th><th>Höchstes Checkout</th><th>Checkout-%</th><th></th></tr>'
      + (list.map((p) => {
        const s = this.playerStore.summary(p.id);
        return `<tr><td><a href="#" data-pl="show" data-id="${escapeHtml(p.id)}">${escapeHtml(p.name)}</a></td><td>${s.matches}</td><td>${s.wins}</td><td>${s.darts ? fmtAvg(s.average) : '–'}${s.atcMatches ? `<br><small class="muted">ATC ${fmtAvg(s.atcHitRate)} %</small>` : ''}</td><td>${s.first9Darts ? fmtAvg(s.first9) : '–'}</td><td>${s.s180}</td><td>${s.highestCheckout || '–'}</td><td>${s.checkoutPct != null ? fmtAvg(s.checkoutPct) + ' %' : '–'}</td>
          <td><button type="button" class="btn small ghost" data-pl="rename" data-id="${escapeHtml(p.id)}">Umbenennen</button> <button type="button" class="btn small ghost" data-pl="delete" data-id="${escapeHtml(p.id)}">Löschen</button></td></tr>`;
      }).join('') || '<tr><td colspan="9" class="muted">Noch keine Spieler angelegt.</td></tr>');
    const modeName = (h) => this.historyModeName(h);
    $('#pl-history').innerHTML = '<tr><th>Datum</th><th>Modus</th><th>Spieler (Average bzw. Trefferquote, Legs)</th><th>Sieger</th></tr>'
      + (this.playerStore.history.slice(0, 30).map((h) => `<tr><td>${new Date(h.date).toLocaleDateString('de-DE')} ${new Date(h.date).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}</td><td>${modeName(h)}</td>
        <td>${h.players.map((p) => `${escapeHtml(p.name)} (${isTrainingMode(h.mode) ? (h.mode === 'c121' ? `${p.successes ?? 0}× geschafft, bis ${p.result || '–'}` : h.mode === 'cotrain' ? `${p.result ?? '–'} % · ${p.successes ?? 0}/${p.attempts ?? '–'}` : `${p.result ?? '–'} Pkt.`) : h.mode === 'cricket' ? `${p.mpr != null ? p.mpr.toFixed(2) : '–'} MPR` : h.mode === 'atc' ? `${fmtAvg(p.hitRate)} %` : fmtAvg(p.average)}, ${p.legs})`).join(' · ')}</td><td>${escapeHtml(h.players[h.winner]?.name || '–')}</td></tr>`).join('')
        || '<tr><td colspan="4" class="muted">Noch keine abgeschlossenen Spiele.</td></tr>');
  },

  bindPlayers() {
    $('#pl-create').onclick = () => {
      try {
        this.playerStore.create($('#pl-new').value);
        $('#pl-new').value = '';
        $('#pl-error').textContent = '';
        this.renderPlayers();
      } catch (e) { $('#pl-error').textContent = e.message; }
    };
    $('#pl-new').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#pl-create').click(); } };
    $('#pl-detail').onclick = (e) => {
      const b = e.target.closest('[data-pl=heat]');
      if (!b) return;
      const p = this.playerStore.get(b.dataset.id);
      if (p) this.openHeatmap({ title: `Treffer-Heatmap – ${p.name}`, profileId: p.id });
    };
    $('#pl-table').onclick = (e) => {
      const b = e.target.closest('[data-pl]');
      if (!b) return;
      e.preventDefault();
      const id = b.dataset.id;
      const p = this.playerStore.get(id);
      if (!p) return;
      if (b.dataset.pl === 'rename') {
        const name = prompt('Neuer Name', p.name);
        if (name == null) return;
        try { this.playerStore.rename(id, name); $('#pl-error').textContent = ''; } catch (err) { $('#pl-error').textContent = err.message; }
      }
      if (b.dataset.pl === 'delete' && confirm(`Spieler „${p.name}“ und seine Gesamtstatistik löschen? (Der Spielverlauf bleibt erhalten.)`)) this.playerStore.remove(id);
      if (b.dataset.pl === 'heat') {
        this.openHeatmap({ title: `Treffer-Heatmap – ${p.name}`, profileId: id });
        return;
      }
      if (b.dataset.pl === 'show') {
        const s = this.playerStore.summary(id);
        const d = $('#pl-detail');
        d.hidden = false;
        d.innerHTML = `<h4>${escapeHtml(s.name)}</h4>
          <p class="small">Spiele ${s.matches} · Siege ${s.wins}${s.winRate != null ? ` (${s.winRate} %)` : ''} · Legs gewonnen ${s.legsWon} · Average ${fmtAvg(s.average)} · bester Spiel-Average ${fmtAvg(s.bestAverage)} · First 9 ${fmtAvg(s.first9)} · 180er ${s.s180} · 140+ ${s.s140} · 100+ ${s.s100} · Höchstes Checkout ${s.highestCheckout || '–'} · Checkout-% ${s.checkoutPct != null ? fmtAvg(s.checkoutPct) + ' %' : '–'} (${s.checkouts}/${s.dartsAtDouble} Darts aufs Finish)</p>
          <p class="small">Cricket: Spiele ${s.cricketMatches} · Siege ${s.cricketWins} · MPR ${s.cricketMpr != null ? s.cricketMpr.toFixed(2) : '–'}</p>
          ${s.trainingLine ? `<p class="small">${escapeHtml(s.trainingLine)}</p>` : ''}
          <p class="small">Treffer-Heatmap: ${s.throwCount} Darts mit Position <button type="button" class="btn small" data-pl="heat" data-id="${escapeHtml(id)}">🎯 Heatmap anzeigen</button></p>
          <p class="small">Around the Clock: Spiele ${s.atcMatches} · Siege ${s.atcWins} · Trefferquote ${s.atcHitRate != null ? fmtAvg(s.atcHitRate) + ' %' : '–'} · bestes Leg ${s.atcBestLeg != null ? s.atcBestLeg + ' Darts' : '–'}</p>
          <section class="pg"><h4>📈 Entwicklung über die Zeit</h4><div id="pg-box"></div></section>`;
        this.renderProgress(id);
        return;
      }
      this.renderPlayers();
    };
    $('#pl-clear-history').onclick = () => {
      if (confirm('Gesamten Spielverlauf löschen? Die Spielerstatistik bleibt erhalten.')) { this.playerStore.clearHistory(); this.renderPlayers(); }
    };
  },

  // ---------- Lokale Kamera ----------
  async toggleLocalCam() {
    if (this.localCam?.running) { this.stopLocalCam(); return; }
    // Start über den Knopf = ausdrücklich gewollt → in der App aktiviert
    if (!this.registry.prefs(this.mainCamId()).enabled) this.registry.set(this.mainCamId(), { enabled: true });
    if (await this.startLocalCam()) store.set('mainCamWant', true);
  },

  stopLocalCam() {
    this.usbCams?.noteStopped(this.localCam.track); // selbst gestoppt – kein Zeichen für die Ein-Kamera-Grenze
    this.localCam.stop();
    this.cams.delete(this.localCam.camId);
    store.set('mainCamWant', false);
    $('#btn-local-cam').textContent = 'Kamera starten';
    $('#btn-local-calib').disabled = true;
    $('#local-hint').hidden = false;
    if (!this.usbCams?.anyRunning()) keepAwake(false);
    if (this.usbCams?.limit) this.usbCams.startQueued(null); // Ein-Kamera-Gerät: wartende USB-Kamera übernimmt
    this.updateStreams();
    this.render();
  },

  async startLocalCam() {
    if (!this.localCam) {
      this.localCam = new CameraNode({ camId: deviceId + '-local', video: $('#local-video'), onEvent: (ev) => this.onCameraEvent(ev), resolution: settings.camRes });
      const loop = () => { if (this.localCam.running) drawOverlay($('#local-overlay'), $('#local-video'), this.localCam); requestAnimationFrame(loop); };
      requestAnimationFrame(loop);
    }
    try {
      let sel = $('#local-cam-select').value;
      this.mainStarting = true;
      this.localCam.setResolution(this.resFor(this.mainCamId()));
      const stream = await this.localCam.start(sel || undefined);
      if (this.localCam.usedFallback) { sel = ''; $('#local-cam-select').value = ''; store.set('localCamId', ''); toast('Gespeicherte Kamera nicht gefunden – Standardkamera wird benutzt', 4000); }
      this.localCam.setSensitivity(settings.sensitivity);
      const calib = loadCalib(calibKey(sel || 'local'));
      this.localCam.setCalibration(calib?.points || null, calib?.ref || null, calib?.lens || null);
      const defaultName = `${deviceLabel()} (dieses Gerät)`;
      this.cams.set(this.localCam.camId, { name: this.registry.prefs(this.localCam.camId).name || defaultName, defaultName, calibrated: !!calib, local: true, moved: false, node: this.localCam });
      $('#btn-local-cam').textContent = 'Kamera stoppen';
      $('#btn-local-calib').disabled = false;
      $('#local-hint').hidden = true;
      keepAwake(true);
      this.updateStreams();
      fillCameraSelect($('#local-cam-select'), sel);
      if (!calib && !this.localCam.usedFallback) toast('Bitte die Kamera jetzt kalibrieren');
      clearInterval(this.fpsTimer);
      this.fpsTimer = setInterval(() => {
        for (const c of this.cams.values()) if (c.node) { c.fps = c.node.fps; c.res = c.node.resolutionText; }
      }, 2000);
      this.render();
      return !!stream;
    } catch (e) {
      // iOS verweigert den Neustart nach dem Hintergrund oft ohne Antippen (NotAllowedError):
      // dann einen Knopf anbieten – ein Tipp darauf gilt als Nutzeraktion.
      if (e?.name === 'NotAllowedError' && this.reviving) this.showBackgroundWarning('Die Kamera wurde von iOS angehalten und kann nur nach einem Tipp wieder starten.', true);
      else toast(e.message || 'Kamera konnte nicht gestartet werden', 4000);
    } finally {
      this.mainStarting = false;
    }
    this.render();
    return false;
  },

  /** Kamera wurde vom System beendet (iOS: App-Wechsel, Anruf) → neu starten, sobald sichtbar. */
  reviveLocalCam() {
    const c = this.localCam;
    if (!c?.running || c.alive || document.visibilityState !== 'visible') return;
    if (Date.now() - (this.lastRevive || 0) < 3000) return;
    this.lastRevive = Date.now();
    toast('Kamera wird neu gestartet …');
    this.reviving = true;
    this.startLocalCam().finally(() => { this.reviving = false; });
  },

  async calibrateLocal() {
    const cam = this.localCam;
    if (!cam?.running) return;
    const sel = $('#local-cam-select').value || 'local';
    const res = await calibrate(cam.snapshot(), cam.calibration, cam.lens);
    if (!res) return;
    store.set(calibKey(sel), { points: res.points, lens: res.lens, at: Date.now(), size: { w: cam.vw, h: cam.vh } }); // Bild der leeren Scheibe folgt mit dem nächsten ruhigen Bild
    cam.setCalibration(res.points, null, res.lens);
    Object.assign(this.cams.get(cam.camId), { calibrated: true, moved: false });
    toast('Kalibrierung gespeichert');
    this.render();
  },

  // ---------- Zusatzkameras ----------
  /** Zugangsschutz: Kopplungs-QR mit eingebauter einmaliger Freigabe fürs iPhone (nur Verwalter). */
  async pairFreigabe() {
    const code = $('#pair-code').textContent.trim();
    if (!/^[A-Z0-9]{4,8}$/i.test(code)) { toast('Noch kein Kopplungscode – kurz warten'); return; }
    const btn = $('#btn-pair-freigabe');
    btn.disabled = true;
    try {
      const j = await createLink({ role: 'device', name: 'iPhone-Kamera', next: `${location.pathname}?join=${code}#camera` });
      renderQr($('#pair-qr'), j.url);
      $('#pair-freigabe-info').hidden = false;
      btn.hidden = true;
    } catch (e) { toast(`Freigabe nicht möglich: ${e.message}`, 4000); }
    btn.disabled = false;
  },

  async openHub() {
    this.hub = new DeviceHub(settings);
    this.hub.on('open', (code) => {
      $('#pair-code').textContent = code;
      store.set('pairCode', code);
      const url = `${location.origin}${location.pathname}?join=${code}#camera`;
      renderQr($('#pair-qr'), url);
      // neuer Code → Freigabe-QR bei Bedarf neu erstellen lassen
      $('#pair-freigabe').hidden = !isAdmin();
      $('#btn-pair-freigabe').hidden = false;
      $('#pair-freigabe-info').hidden = true;
    });
    this.hub.on('camera', (camId, info) => {
      const known = this.cams.has(camId);
      const prev = this.cams.get(camId) || {};
      // mehrere gleiche Geräte (z. B. zwei iPhones) unterscheidbar machen: „iPhone“, „iPhone 2“ …
      const base = String(info.name || 'Kamera').slice(0, 30);
      const taken = new Set([...this.cams].filter(([id]) => id !== camId).map(([, c]) => c.name));
      let name = prev.name?.startsWith(base) && !taken.has(prev.name) ? prev.name : base;
      for (let k = 2; taken.has(name); k++) name = `${base} ${k}`;
      const custom = this.registry.prefs(camId).name;
      if (custom) name = custom;
      this.cams.set(camId, { ...prev, name, calibrated: info.calibrated, local: false, moved: info.calibrated ? !!info.moved : false, size: info.size || prev.size || null, calibAt: info.calibAt || null, calibSize: info.calibSize || null, lastStatusAt: Date.now() });
      this.registry.remember(camId, { kind: 'companion', name });
      // in der App deaktiviert oder vom iPad angehalten → beim (Wieder-)Verbinden gleich wieder anhalten
      if (!this.registry.prefs(camId).enabled || this.compStopped.has(camId)) this.hub.send(camId, { t: 'cmd', cmd: 'pause' });
      this.setRemoteCalib(camId, info.calib, info.lens);
      if (!known) toast(`Kamera „${name}“ verbunden`);
      if (!known && this.lostCams.delete(camId)) this.api.send('connection_restored', { component: 'camera', camera: { id: camId, name } });
      this.hub.send(camId, { t: 'ping', a: Date.now() });
      this.render();
      this.publishState();
    });
    this.hub.on('stream', (camId, stream) => {
      const c = this.cams.get(camId);
      if (c) { c.stream = stream; this.renderRemoteCams(); this.updateStreams(); }
    });
    this.hub.on('cameraLeft', (camId) => {
      const c = this.cams.get(camId);
      this.cams.delete(camId);
      this.renderRemoteCams();
      this.updateStreams();
      this.lostCams.add(camId);
      this.api.send('connection_lost', { component: 'camera', camera: { id: camId, name: c?.name || camId } });
      toast(`Kamera „${c?.name || camId}“ getrennt`);
      this.render();
    });
    this.hub.on('message', (camId, msg) => {
      if (msg.t === 'det') this.onCameraEvent({ ...msg.ev, camId });
      else if (msg.t === 'status') {
        const c = this.cams.get(camId);
        if (c) {
          Object.assign(c, { fps: msg.fps, res: msg.res || '', calibrated: msg.calibrated, moved: !!msg.moved, hidden: !!msg.hidden, lastStatusAt: Date.now() });
          // active: läuft die Kamera dort wirklich? (Bestätigung – ältere Versionen melden es nicht)
          if (typeof msg.active === 'boolean') c.active = msg.active;
        }
      }
      else if (msg.t === 'note') toast(`${this.cams.get(camId)?.name || 'Zusatzkamera'}: ${String(msg.text || '').slice(0, 120)}`, 4000)
      else if (msg.t === 'pong' && Number.isFinite(msg.a) && Number.isFinite(msg.b)) {
        // Uhrabgleich wie bei NTP: Kamerauhr − iPad-Uhr, Mittelwert über die letzten Messungen
        const now = Date.now();
        const rtt = now - msg.a;
        const cc = this.cams.get(camId);
        if (cc) cc.rtt = rtt;
        if (rtt < 1000) {
          const off = msg.b - (msg.a + rtt / 2);
          const hist = (this.offsetHist ||= new Map()).get(camId) || [];
          hist.push(off); if (hist.length > 8) hist.shift();
          this.offsetHist.set(camId, hist);
          this.clockOffset.set(camId, hist.reduce((x, y) => x + y, 0) / hist.length);
        }
      }
      else if (msg.t === 'cmd') {
        if (msg.cmd === 'next') this.action({ kind: 'next' });
        if (msg.cmd === 'undo') this.action({ kind: 'undo' });
      }
    });
    try {
      await this.hub.open(store.get('pairCode', null));
    } catch (e) {
      $('#pair-code').textContent = 'offline';
      this.logApi(`Kopplung nicht möglich: ${e.message || e.type}`);
    }
    setInterval(() => { this.render(); this.hub.broadcast({ t: 'ping', a: Date.now() }); }, 4000);
  },

  // ---------- Online ----------
  async startOnline(kind, code) {
    const name = $('#online-name').value.trim() || 'Player';
    settings.myName = name;
    saveSettings();
    if (kind === 'join' && !code) return toast('Bitte Code eingeben');
    this.leaveOnline(true);
    const om = new OnlineMatch(settings, { name });
    this.online = om;
    $('#online-idle').hidden = true;
    $('#online-active').hidden = false;
    $('#chat').replaceChildren();
    om.on('status', (s) => { $('#online-status').textContent = s; });
    om.on('connected', ({ role, remoteName }) => this.onOnlineConnected(role, remoteName));
    om.on('message', (msg) => this.onOnlineMessage(msg));
    om.on('closed', (reason) => {
      if (this.online !== om) return;
      this.api.send('connection_lost', { component: 'online', reason });
      toast(reason, 4000);
      $('#online-status').textContent = reason;
      $('#chip-online').hidden = true;
      this.opponentLost = true;
      this.remoteWall.clear();
      this.endOnlineGame();
      this.renderStatus();
    });
    // Alle Perspektiven des Gegners (Hauptkamera + Zusatzkameras)
    om.on('remoteStream', (stream, meta) => { this.remoteWall.set(meta.camId || 'gegner', stream, { label: meta.label || 'Kamera des Gegners', primary: !!meta.primary }); this.renderStatus(); });
    om.on('remoteStreamEnded', (meta) => { this.remoteWall.remove(meta.camId || 'gegner'); });
    om.on('streaming', () => this.renderStatus());
    this.opponentLost = false;
    om.setStreams(this.streamList());
    try {
      if (kind === 'host') { const c = await om.host(); $('#online-status').innerHTML = `Code für deinen Gegner: <b class="code">${c}</b>`; }
      else if (kind === 'join') await om.join(code);
      else await om.quickMatch(lobbyKey(settings.game));
      if (kind === 'join' && !om.connected) throw new Error('Spiel nicht gefunden – Code prüfen');
    } catch (e) {
      toast(e.message || String(e.type || e), 4000);
      this.leaveOnline();
    }
  },

  onOnlineConnected(role, remoteName) {
    clearTimeout(this.botTimer); this.botTimer = null;
    this.mode = 'online';
    this.phase = 'game';
    this.bull = null;
    this.myIndex = role === 'host' ? 0 : 1;
    $('#chip-online').hidden = false;
    $('#chip-online').classList.add('ok');
    $('#online-status').innerHTML = `Verbunden mit <b>${escapeHtml(remoteName)}</b> · du bist ${role === 'host' ? 'Gastgeber' : 'Gast'}`;
    speaker.phrase('connected', remoteName);
    if (role === 'host') {
      const cfg = { ...settings.game, players: [settings.myName || 'Player 1', remoteName] };
      this.newLocalGame(cfg);
      this.prevTurnCount = 0;
      this.online.send({ t: 'game', game: this.game.toJSON() });
    }
    this.api.send('online_status', { status: 'connected', role, opponent: remoteName });
    this.afterChange();
  },

  onOnlineMessage(msg) {
    if (msg.t === 'chat') return this.addChat(this.online.remoteName, String(msg.text).slice(0, 120));
    if (msg.t === 'action' && this.online.role === 'host') {
      const a = sanitizeRemoteAction(msg.a);
      if (a) this.action(a, 'remote');
      return;
    }
    if (msg.t === 'game' && this.online.role === 'guest') {
      const before = this.game ? this.game.summary() : null;
      const turnsBefore = this.game ? this.game.state.turns.length : 0;
      this.game = gameFromJSON(msg.game);
      this.prevTurnCount = turnsBefore;
      if (before && before.config.id === this.game.config.id) this.afterGameChange(before);
      else { this.prevTurnCount = this.game.state.turns.length; this.afterChange(); }
    }
  },

  addChat(name, text) {
    const div = document.createElement('div');
    div.innerHTML = `<b>${escapeHtml(name)}:</b> ${escapeHtml(text)}`;
    $('#chat').prepend(div);
  },

  leaveOnline(silent) {
    if (this.online) {
      this.online.close();
      this.online = null;
      if (!silent) this.api.send('online_status', { status: 'left' });
    }
    $('#online-idle').hidden = false;
    $('#online-active').hidden = true;
    $('#chip-online').hidden = true;
    this.remoteWall.clear();
    this.opponentLost = false;
    this.endOnlineGame();
    this.renderStatus();
  },

  /** Online-Spiel ist vorbei: lokales Spiel (Teilnehmer und Spielerliste passend) wiederherstellen. */
  endOnlineGame() {
    if (this.mode !== 'online') return;
    this.mode = this.baseMode();
    this.restoreLocalGame();
    this.afterChange();
  },

  // ---------- Schnittstelle: eingehende Befehle ----------
  onApiCommand(cmd, via) {
    this.logApi(`← ${cmd.cmd} (${via})`);
    if (settings.token && via === 'postMessage' && cmd.token !== settings.token) return;
    switch (cmd.cmd) {
      case 'getState': this.publishState(); break;
      case 'dart': {
        const s = cmd.segment ? parseSegment(cmd.segment) : (Number.isInteger(cmd.number) ? seg(cmd.number, cmd.multiplier ?? 1) : null);
        if (s) this.addDart(s, { source: 'api' });
        break;
      }
      case 'next': this.action({ kind: 'next' }); break;
      case 'commit': this.commits.commitNow(this.turnView()); break;
      case 'undo': this.action({ kind: 'undo' }); break;
      case 'correct': {
        const s = parseSegment(cmd.segment);
        if (s && Number.isInteger(cmd.index)) this.action({ kind: 'correct', index: cmd.index, n: s.number, m: s.multiplier });
        break;
      }
      case 'newGame':
        if (this.mode === 'online') break;
        settings.game = { ...settings.game, ...(cmd.config || {}) };
        if (cmd.config?.players) settings.game.participants = settings.game.players.map((name) => ({ name: String(name).slice(0, 20) }));
        saveSettings();
        this.startMatch(settings.game, settings.game.participants, cmd.starter || 'order');
        break;
      case 'setMode':
        if (this.mode === 'online') break;
        this.mode = cmd.mode === 'detect' ? 'detect' : 'local';
        settings.detectOnly = this.mode === 'detect';
        saveSettings();
        this.afterChange();
        break;
      case 'resetReference': this.resetCameras(true); break;
      // Bestätigung, Spiel-Verknüpfung und Abgleich mit dem Empfänger (siehe docs/API.md)
      case 'ack': this.integration.onAck?.(cmd); break;
      case 'linkMatch': this.integration.linkMatch?.(cmd.matchId); break;
      case 'state': this.integration.onExternalState?.(cmd); break;
      default: break;
    }
  },
};

// ===========================================================================
// Zusatzkamera (iPhone)
// ===========================================================================
const camView = {
  inited: false,
  init() {
    if (this.inited) return;
    this.inited = true;
    const joinParam = new URLSearchParams(location.search).get('join');
    const code = joinParam || store.get('camJoinCode', '');
    $('#cam-code').value = code;
    $('#cam-sens').value = store.get('camSens', 1);
    $('#cam-res').value = store.get('camRes', '4k');
    this.cam = new CameraNode({ camId: deviceId + '-cam', video: $('#cam-video'), onEvent: (ev) => this.onEvent(ev), resolution: $('#cam-res').value });
    this.link = null;
    fillCameraSelect($('#cam-select'), store.get('camDeviceSel', ''));

    $('#btn-cam-connect').onclick = () => this.connect();
    $('#btn-cam-start').onclick = () => this.toggleCam();
    $('#btn-cam-calib').onclick = () => this.calibrate();
    $('#btn-cam-reref').onclick = () => { this.cam.resetReference(); toast('Neue Referenz'); };
    $('#btn-cam-next').onclick = () => this.link?.send({ t: 'cmd', cmd: 'next' });
    $('#btn-cam-undo').onclick = () => this.link?.send({ t: 'cmd', cmd: 'undo' });
    $('#btn-cam-lock').onclick = async () => {
      if (!this.cam.running) return toast('Zuerst die Kamera starten');
      const locked = await this.cam.lockCameraSettings();
      toast(locked.length ? 'Kamera-Einstellungen gesperrt' : 'Dieser Browser erlaubt kein Sperren – Helligkeitsausgleich ist aktiv', 4000);
    };
    $('#cam-sens').oninput = (e) => { const v = Number(e.target.value); this.cam.setSensitivity(v); store.set('camSens', v); };
    $('#cam-select').onchange = (e) => { store.set('camDeviceSel', e.target.value); if (this.cam.running) this.startCam(); };
    $('#cam-res').onchange = (e) => { store.set('camRes', e.target.value); this.cam.setResolution(e.target.value); if (this.cam.running) this.startCam(); };
    const loop = () => { if (this.cam.running) drawOverlay($('#cam-overlay'), $('#cam-video'), this.cam); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
    setInterval(() => this.sendStatus(), 3000);
    if (joinParam) this.connect();
  },

  async connect() {
    const code = $('#cam-code').value.trim().toUpperCase();
    if (!code) return toast('Code vom Hauptgerät eingeben');
    store.set('camJoinCode', code);
    this.link?.close();
    this.link = new CameraLink(settings, { camId: this.cam.camId, name: deviceLabel(), calibrated: !!this.cam.H, calib: this.cam.calibration, lens: this.cam.lens, size: this.cam.vw ? { w: this.cam.vw, h: this.cam.vh } : null });
    this.link.on('status', (text, ok) => { $('#cam-conn').textContent = text; $('#cam-conn').classList.toggle('ok', ok); });
    this.link.on('message', (msg) => {
      if (msg.t === 'cmd') this.onMasterCmd(msg);
      if (msg.t === 'ping') this.link.send({ t: 'pong', a: msg.a, b: Date.now() }); // Uhrabgleich
      if (msg.t === 'state') this.renderState(msg.state);
    });
    try { await this.link.connect(code); } catch (e) { toast(e.message || 'Verbindung fehlgeschlagen'); }
    if (this.pausedByMaster) this.sendStatus();
    else if (!this.cam.running) await this.startCam();
    else this.link.setPreviewStream(this.cam.stream);
  },

  /** Zustand ans Hauptgerät: active = Kamera läuft hier wirklich (Bestätigung für „aktiviert/angehalten“). */
  sendStatus(extra = {}) {
    this.link?.send({ t: 'status', fps: this.cam.fps, res: this.cam.resolutionText, calibrated: !!this.cam.H, moved: this.cam.moved, active: !!this.cam.running, paused: !!this.pausedByMaster, ...extra });
  },

  /** Befehle des Hauptgeräts (zentrale Kameraverwaltung am iPad). */
  async onMasterCmd(msg) {
    switch (msg.cmd) {
      case 'reset': this.cam.resetReference(); break;
      case 'pause':
        this.pausedByMaster = true;
        if (this.cam.running) this.stopCam();
        $('#cam-paused').hidden = false;
        break;
      case 'resume':
        this.pausedByMaster = false;
        $('#cam-paused').hidden = true;
        if (!this.cam.running) await this.startCam();
        break;
      case 'res':
        if (!['hd', '4k'].includes(msg.value)) break;
        $('#cam-res').value = msg.value;
        store.set('camRes', msg.value);
        this.cam.setResolution(msg.value);
        if (this.cam.running) await this.startCam();
        break;
      case 'lock': {
        const locked = this.cam.running ? await this.cam.lockCameraSettings() : null;
        const text = locked == null ? 'Kamera läuft nicht – nichts gesperrt' : locked.length ? 'Belichtung/Fokus gesperrt' : 'Dieser Browser erlaubt kein Sperren – Helligkeitsausgleich ist aktiv';
        this.link?.send({ t: 'note', text });
        break;
      }
      default: break;
    }
    this.sendStatus();
  },

  stopCam() {
    this.cam.stop();
    $('#btn-cam-start').textContent = 'Kamera starten';
    $('#btn-cam-calib').disabled = true;
    $('#cam-hint').hidden = false;
    $('#cam-hint').textContent = 'Kamera aus';
    keepAwake(false);
  },

  async toggleCam() {
    if (this.cam.running) {
      this.stopCam();
      this.sendStatus();
      return;
    }
    this.pausedByMaster = false; // hier bewusst gestartet
    $('#cam-paused').hidden = true;
    await this.startCam();
    this.sendStatus();
  },

  async startCam() {
    try {
      let sel = $('#cam-select').value;
      await this.cam.start(sel || undefined);
      if (this.cam.usedFallback) { sel = ''; $('#cam-select').value = ''; store.set('camDeviceSel', ''); toast('Gespeicherte Kamera nicht gefunden – Standardkamera wird benutzt', 4000); }
      this.cam.setSensitivity(Number($('#cam-sens').value));
      $('#cam-res-info').textContent = `Kamerabild: ${resLabel(this.cam.resolutionText)}${this.cam.resolution === '4k' && this.cam.vw < 3000 ? ' – mehr gibt dieses Gerät im Browser nicht her' : ''}`;
      const calib = loadCalib(calibKey('cam-' + (sel || 'default')));
      this.cam.setCalibration(calib?.points || null, calib?.ref || null, calib?.lens || null);
      $('#btn-cam-start').textContent = 'Kamera stoppen';
      $('#btn-cam-calib').disabled = false;
      $('#cam-hint').hidden = true;
      keepAwake(true);
      this.link?.updateInfo({ calibrated: !!calib, calib: calib?.points || null, lens: this.cam.lens, size: { w: this.cam.vw, h: this.cam.vh }, calibAt: calib?.at || null, calibSize: calib?.size || null });
      this.link?.setPreviewStream(this.cam.stream); // Live-Bild fürs iPad
      fillCameraSelect($('#cam-select'), sel);
      if (!calib && !this.cam.usedFallback) toast('Bitte jetzt kalibrieren');
    } catch (e) {
      toast(e.message || 'Kamera konnte nicht gestartet werden', 4000);
    }
  },

  /** iPhone im Hintergrund: Safari hält die Kamera an – dem iPad sofort melden (soweit iOS das noch zulässt). */
  onVisibility(visible) {
    this.sendStatus({ fps: visible ? this.cam.fps : 0, hidden: !visible });
  },

  reviveCam() {
    const c = this.cam;
    if (!c?.running || c.alive || document.visibilityState !== 'visible') return;
    if (Date.now() - (this.lastRevive || 0) < 3000) return;
    this.lastRevive = Date.now();
    toast('Kamera wird neu gestartet …');
    this.startCam();
  },

  async calibrate() {
    const res = await calibrate(this.cam.snapshot(), this.cam.calibration, this.cam.lens);
    if (!res) return;
    const meta = { at: Date.now(), size: { w: this.cam.vw, h: this.cam.vh } };
    store.set(calibKey('cam-' + ($('#cam-select').value || 'default')), { points: res.points, lens: res.lens, ...meta });
    this.cam.setCalibration(res.points, null, res.lens);
    this.link?.updateInfo({ calibrated: true, moved: false, calib: res.points, lens: res.lens, size: meta.size, calibAt: meta.at, calibSize: meta.size });
    toast('Kalibrierung gespeichert');
  },

  onEvent(ev) {
    if (ev.type === 'dart') {
      const { camId, ...rest } = ev;
      this.link?.send({ t: 'det', ev: rest });
      $('#cam-hint').hidden = false;
      $('#cam-hint').textContent = `Treffer erkannt (${Math.round(ev.confidence * 100)} %)`;
      setTimeout(() => { if (this.cam.running) $('#cam-hint').hidden = true; }, 1500);
    } else if (ev.type === 'uncalibrated') {
      toast('Bitte zuerst kalibrieren');
    } else if (ev.type === 'ended') {
      this.reviveCam();
    } else if (ev.type === 'calibRef') {
      const key = calibKey('cam-' + ($('#cam-select').value || 'default'));
      const rec = loadCalib(key);
      if (rec) store.set(key, { ...rec, ref: ev.image });
    } else if (ev.type === 'moved') {
      toast('Kamera wurde bewegt – bitte neu kalibrieren', 5000);
      this.link?.send({ t: 'det', ev: { type: 'moved', pixels: ev.pixels } });
    } else if (['takeout', 'reset', 'removal'].includes(ev.type)) {
      const { camId, ...rest } = ev;
      this.link?.send({ t: 'det', ev: rest });
    }
  },

  renderState(st) {
    if (!st) return;
    const el = $('#remote-score');
    if (st.mode === 'detect') {
      el.innerHTML = `<div class="rs-turn">${st.turn.darts.map((d) => d.name).join(' · ') || '–'} <b>${st.turn.score}</b></div>`;
      return;
    }
    const p = st.players[st.current];
    el.innerHTML = `
      <div class="rs-players">${st.players.map((q, i) => `<span class="${i === st.current ? 'active' : ''}">${escapeHtml(q.name)} <b>${escapeHtml(q.display ?? q.score)}</b></span>`).join('')}</div>
      <div class="rs-turn">${st.turn.darts.map((d) => d.name).join(' · ') || '–'} <b>${st.turn.score}</b></div>
      ${st.checkout ? `<div class="rs-co">${st.checkout.join(' · ')}</div>` : ''}
      ${p ? '' : ''}`;
  },
};

// ===========================================================================
// Zuschauer-Ansicht (Browser des Gegners, ohne DartKamm-Konto oder Installation)
// ===========================================================================
const watchView = {
  inited: false,
  init() {
    if (this.inited) return;
    this.inited = true;
    const code = new URLSearchParams(location.search).get('watch') || '';
    this.wall = new VideoWall($('#watch-wall'), { emptyText: 'Warte auf das Live-Bild …' });
    this.queue = new DelayedQueue();
    this.holdMs = 60;
    this.calls = new Map(); // camId → call (für die Statistik)
    $('#btn-watch-layout').onclick = (e) => { const side = this.wall.layout !== 'side'; this.wall.setLayout(side ? 'side' : 'main'); e.target.textContent = side ? 'Großes Bild' : 'Nebeneinander'; };
    if (!/^[A-Z0-9]{10}$/i.test(code)) { $('#watch-conn').textContent = 'Ungültiger Link'; return; }
    const c = new WatchClient(settings);
    this.client = c;
    c.on('status', (text, ok) => { $('#watch-conn').textContent = text; $('#watch-conn').classList.toggle('ok', !!ok); });
    c.on('closed', (reason) => { $('#watch-conn').textContent = reason; $('#watch-conn').classList.remove('ok'); this.warn('Verbindung unterbrochen – die Übertragung wurde beendet oder das Netz ist weg.'); });
    c.on('stream', (stream, meta, call) => { this.wall.set(meta.camId || 'kamera', stream, { label: meta.label || 'Kamera', primary: !!meta.primary }); this.calls.set(meta.camId || 'kamera', call); });
    c.on('streamEnded', (meta) => { this.wall.remove(meta.camId || 'kamera'); this.calls.delete(meta.camId || 'kamera'); });
    // Spielstand erst anzeigen, wenn das Video so weit ist (Video steckt im Puffer, Daten sind schneller)
    c.on('state', (st) => this.queue.push({ kind: 'state', st }, Date.now()));
    c.on('event', (ev) => this.queue.push({ kind: 'event', ev }, Date.now()));
    c.connect(code).catch((e) => { $('#watch-conn').textContent = `Keine Verbindung: ${e.message || e.type}`; });
    setInterval(() => this.flush(), 100);
    setInterval(() => this.checkVideo(), 1000);
  },

  flush() {
    for (const it of this.queue.due(Date.now(), this.holdMs)) {
      if (it.kind === 'state') this.renderState(it.st);
      if (it.kind === 'event' && it.ev.type === 'turn') this.flashTurn(it.ev);
    }
  },

  async checkVideo() {
    const n = this.wall.count;
    $('#watch-stream').textContent = n ? `Live · ${n} Perspektive${n === 1 ? '' : 'n'}` : 'Kein Video';
    $('#watch-stream').classList.toggle('ok', n > 0);
    // Verzögerung und Qualität aus der WebRTC-Statistik der Hauptperspektive
    const call = this.calls.get(this.wall.mainId) || this.calls.values().next().value;
    const pc = call?.peerConnection;
    if (pc) {
      try {
        const stats = [...(await pc.getStats()).values()];
        const d = estimateVideoDelay(stats);
        this.holdMs = d.holdMs;
        const q = this.prevStats ? connectionQuality(this.prevStats, stats, 1000) : null;
        this.prevStats = stats;
        $('#watch-sync').textContent = d.videoDelayMs != null ? `Video-Verzögerung ≈ ${d.videoDelayMs} ms – der Spielstand wird passend zum Bild angezeigt.` : '';
        if (q) { $('#watch-quality').textContent = q.text; $('#watch-quality').className = `small q-${q.level}`; }
        this.quality = q;
      } catch { /* Statistik nicht verfügbar */ }
    }
    const frozen = this.wall.frames().filter((f) => isFrozen(f.lastFrameAt, Date.now()));
    if (frozen.length) this.warn(`Bild eingefroren: ${frozen.map((f) => f.label).join(', ')} – Verbindung schwach oder Kamera angehalten.`);
    else if (this.quality?.level === 'schlecht') this.warn(this.quality.text);
    else $('#watch-warning').hidden = true;
  },

  warn(text) { $('#watch-warning').textContent = `⚠️ ${text}`; $('#watch-warning').hidden = false; },

  renderState(st) {
    if (!st) return;
    this.state = st;
    const players = st.players.map((p, i) => `<div class="w-player${i === st.current && !st.finished ? ' active' : ''}${st.winner === i ? ' winner' : ''}"><span>${escapeHtml(p.name)}</span><b>${escapeHtml(p.score)}</b><small>Legs ${p.legs ?? 0}</small></div>`).join('');
    const cur = st.players[st.current];
    $('#watch-score').innerHTML = `
      <div class="w-title">${escapeHtml(st.title || '')}</div>
      <div class="w-players">${players}</div>
      <div class="w-turn">${st.finished ? `🏆 ${escapeHtml(st.players[st.winner]?.name || '')} gewinnt` : `Am Wurf: <b>${escapeHtml(cur?.name || '–')}</b>`}</div>
      <div class="w-last"><small>Letzte Darts</small> ${st.lastThree.length ? st.lastThree.map((d) => `<span class="w-dart">${escapeHtml(d)}</span>`).join('') : '–'}</div>
      ${st.checkout ? `<div class="w-co">Checkout: ${st.checkout.map(escapeHtml).join(' · ')}</div>` : ''}`;
  },

  flashTurn(ev) {
    const el = $('#watch-score');
    el.classList.remove('flash');
    void el.offsetWidth;
    el.classList.add('flash');
    $('#watch-conn').title = `${ev.player || ''}: ${ev.bust ? 'Bust' : ev.score}`;
  },
};

// ===========================================================================
// Tastenfeld & Einstellungen
// ===========================================================================
const keypad = {
  mult: 1,
  /**
   * @param {string} title
   * @param {(s)=>void} cb Einzel-Dart
   * @param {{allowTotal?:boolean, remaining?:()=>number, minCheckoutDarts?:(n)=>number|null, onTotal?:(t,d)=>void}} opts
   */
  open(title, cb, opts = {}) {
    const dlg = $('#dlg-keypad');
    $('#keypad-title').textContent = title;
    this.title = title;
    this.cb = cb;
    this.opts = opts;
    this.setMult(1);
    if (!this.built) this.build(dlg);
    $('#keypad-mode').hidden = !opts.allowTotal;
    this.setMode(opts.allowTotal && store.get('keypadMode', 'dart') === 'total' ? 'total' : 'dart');
    this.setTotal('');
    dlg.showModal();
  },
  build(dlg) {
    const keys = $('#keys');
    for (let n = 1; n <= 20; n++) keys.appendChild(Object.assign(document.createElement('button'), { type: 'button', textContent: n, value: n }));
    for (const [label, val] of [['25 (Single-Bull)', '25'], ['Bull (50)', 'B'], ['Daneben', '0']]) {
      keys.appendChild(Object.assign(document.createElement('button'), { type: 'button', textContent: label, value: val, className: 'wide' }));
    }
    keys.onclick = (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      const r = padSegment(b.value, this.mult);
      if (r.error) return toast(r.error);
      this.cb?.(r.segment);
      this.setMult(1);
      if (this.title.includes('korrigieren') || master.summary().turn.darts.length >= 3) dlg.close();
    };
    $$('#dlg-keypad .mult button').forEach((b) => { b.onclick = () => this.setMult(Number(b.dataset.mult)); });
    $$('#keypad-mode button').forEach((b) => {
      b.onclick = () => { this.setMode(b.dataset.kmode); store.set('keypadMode', b.dataset.kmode); };
    });
    const pad = $('#numpad');
    for (const k of ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', 'OK']) {
      const label = k === 'del' ? '⌫' : k;
      pad.appendChild(Object.assign(document.createElement('button'), { type: 'button', textContent: label, value: k, className: k === 'OK' ? 'ok' : '' }));
    }
    pad.onclick = (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.value === 'del') { this.setTotal(this.total.slice(0, -1)); return; }
      if (b.value === 'OK') { this.submitTotal(dlg); return; }
      if (this.total.length < 3) this.setTotal(this.total + b.value);
    };
    $('#checkout-darts').onclick = (e) => {
      const b = e.target.closest('[data-darts]');
      if (!b) return;
      this.opts.onTotal?.(Number(this.total), Number(b.dataset.darts));
      dlg.close();
    };
    this.built = true;
  },
  setMode(m) {
    this.mode = m;
    $$('#keypad-mode button').forEach((b) => b.classList.toggle('active', b.dataset.kmode === m));
    $('#keypad-total').hidden = m !== 'total';
    $('#keypad-darts').hidden = m === 'total';
  },
  setTotal(v) {
    this.total = v.replace(/^0+(?=\d)/, '');
    const n = Number(this.total || 0);
    $('#total-display').textContent = this.total || '0';
    $('#total-display').classList.toggle('bad', !isPossibleTotal(n));
    $('#checkout-darts').hidden = true;
  },
  submitTotal(dlg) {
    const n = Number(this.total || 0);
    if (!isPossibleTotal(n)) {
      toast(n > 180 ? 'Mehr als 180 geht nicht' : `${n} ist mit drei Darts nicht möglich`);
      return;
    }
    const rest = this.opts.remaining?.();
    const min = n === rest ? this.opts.minCheckoutDarts?.(rest) : null;
    if (min) {
      // Checkout: mit wie vielen Darts? (für Average und Statistik)
      const box = $('#checkout-darts');
      box.hidden = false;
      box.innerHTML = '<span class="small">Checkout – mit wie vielen Darts?</span>'
        + [1, 2, 3].filter((d) => d >= min).map((d) => `<button type="button" class="btn small primary" data-darts="${d}">${d}</button>`).join('');
      return;
    }
    this.opts.onTotal?.(n);
    dlg.close();
  },
  setMult(m) {
    this.mult = m;
    $$('#dlg-keypad .mult button').forEach((b) => b.classList.toggle('active', Number(b.dataset.mult) === m));
  },
};

function openSettings() {
  const f = $('#form-settings');
  f.speech.checked = settings.speech;
  f.speechLang.value = settings.speechLang;
  f.commitDelay.checked = settings.commitDelay;
  f.avgSpeech.value = settings.avgSpeech;
  f.commitSeconds.value = settings.commitSeconds;
  f.fillMiss.checked = settings.fillMiss;
  f.sensitivity.value = settings.sensitivity;
  f.camRes.value = settings.camRes;
  f.peerHost.value = settings.peerHost;
  f.peerPort.value = settings.peerPort;
  f.peerPath.value = settings.peerPath;
  f.iceServers.value = settings.iceServers || '';
  const dlg = $('#dlg-settings');
  dlg.onclose = () => {
    if (dlg.returnValue !== 'ok') return;
    settings.speech = f.speech.checked;
    if (!settings.speech) { try { window.speechSynthesis?.cancel(); } catch { /* nicht verfügbar */ } }
    master.renderCaller?.();
    settings.speechLang = f.speechLang.value === 'en' ? 'en' : 'de';
    settings.commitDelay = f.commitDelay.checked;
    settings.avgSpeech = ['off', 'leg', 'turn'].includes(f.avgSpeech.value) ? f.avgSpeech.value : 'leg';
    settings.commitSeconds = Math.min(30, Math.max(1, Math.round(Number(f.commitSeconds.value) || 5)));
    settings.fillMiss = f.fillMiss.checked;
    settings.sensitivity = Number(f.sensitivity.value);
    const resChanged = settings.camRes !== f.camRes.value;
    settings.camRes = f.camRes.value === 'hd' ? 'hd' : '4k';
    settings.peerHost = f.peerHost.value.trim();
    settings.peerPort = f.peerPort.value.trim();
    settings.peerPath = f.peerPath.value.trim();
    const ice = f.iceServers.value.trim();
    if (ice && !parseIceServers(ice)) toast('TURN-Server: ungültiges Format – nicht übernommen', 5000);
    else settings.iceServers = ice;
    saveSettings();
    master.localCam?.setSensitivity(settings.sensitivity);
    master.localCam?.setResolution(master.resFor(master.mainCamId()));
    master.usbCams?.applySettings({ sensitivity: settings.sensitivity });
    for (const s of master.usbCams?.slots || []) master.usbCams.run(s.id).node?.setResolution(master.resFor(master.usbCamId(s)));
    toast(resChanged && master.localCam?.running ? 'Gespeichert – neue Auflösung ab dem nächsten Kamerastart' : 'Gespeichert');
  };
  dlg.showModal();
}

function renderQr(el, text) {
  /* global qrcode */
  if (typeof qrcode === 'undefined') { el.textContent = ''; return; }
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  el.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
}

function deviceLabel() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad|Macintosh/.test(ua) && 'ontouchend' in document) return 'iPad';
  if (/Android/.test(ua)) return 'Android';
  return 'Kamera';
}

// ===========================================================================
// Datensicherung
// ===========================================================================
const STORE_PREFIX = 'dartcam.';

function readAllData() {
  const out = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k?.startsWith(STORE_PREFIX)) continue;
      try { out[k.slice(STORE_PREFIX.length)] = JSON.parse(localStorage.getItem(k)); } catch { /* ungültiger Eintrag */ }
    }
  } catch { /* privat-Modus */ }
  return out;
}

function writeAllData(data, { clear }) {
  if (clear) {
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k?.startsWith(STORE_PREFIX)) keys.push(k); }
    keys.forEach((k) => localStorage.removeItem(k));
  }
  for (const [k, v] of Object.entries(data)) localStorage.setItem(STORE_PREFIX + k, JSON.stringify(v));
}

/** Lobby fürs Schnellspiel: nur Spieler mit denselben Spielregeln treffen sich. */
function lobbyKey(g) {
  if (isTrainingMode(g.mode)) return trainingLobbyKey(g);
  if (g.mode === 'cricket') return `cr-${g.cricketVariant === 'cutthroat' ? 'ct' : 'st'}`;
  if (g.mode === 'atc') return `atc-${g.atcHit || 'any'}${g.atcBull ? '-b' : ''}${g.atcJump ? '-j' : ''}`;
  return `x${Number(g.startScore) || 501}-${(g.inMode || 'single')[0]}${(g.outMode || 'double')[0]}`;
}

/**
 * Datei an den Nutzer geben. Auf iPhone/iPad über das Teilen-Menü („In Dateien sichern“),
 * weil Downloads in der Home-Bildschirm-App unzuverlässig sind; sonst als Download.
 */
async function deliverFile(text, name, type = 'application/json') {
  const blob = new Blob([text], { type });
  const touch = navigator.maxTouchPoints > 1 && typeof File === 'function';
  if (touch && navigator.canShare) {
    const file = new File([blob], name, { type });
    if (navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name }); return true; } catch (e) { if (e?.name === 'AbortError') return false; }
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  return true;
}

async function saveBackup() {
  const data = readAllData();
  delete data.match; // laufendes Spiel gehört zum Gerät, nicht in die Sicherung
  const ok = await deliverFile(JSON.stringify(createBackup(data), null, 1), `dartkamm-sicherung-${new Date().toISOString().slice(0, 10)}.json`);
  if (ok) toast('Sicherung erstellt');
}

async function loadBackup(file) {
  let parsed;
  try { parsed = parseBackup(await file.text()); } catch (e) { toast(e.message, 5000); return; }
  const s = parsed.summary;
  $('#restore-summary').innerHTML = `<p>Sicherung vom <b>${new Date(parsed.backup.createdAt).toLocaleString('de-DE')}</b> enthält:</p>
    <ul><li>${s.players} Spieler${s.players ? ` (${s.playerNames.map(escapeHtml).join(', ')})` : ''}</li>
    <li>${s.matches} Spiele im Verlauf, ${s.throws} Darts mit Position</li>
    <li>${s.calibrations} Kamera-Kalibrierung(en)${s.hasSettings ? ', Einstellungen' : ''}</li>
    <li>${s.measureRecords} Einträge im Messprotokoll</li></ul>
    ${s.skipped ? `<p class="small">⚠️ ${s.skipped} beschädigte Einträge werden übersprungen.</p>` : ''}`;
  const dlg = $('#dlg-restore');
  dlg.onclose = () => {
    if (!['merge', 'replace'].includes(dlg.returnValue)) return;
    const current = readAllData();
    const result = dlg.returnValue === 'merge' ? mergeData(current, parsed.backup.data) : replaceData(current, parsed.backup.data);
    try {
      writeAllData(result, { clear: dlg.returnValue === 'replace' });
    } catch (e) {
      toast(`Speichern fehlgeschlagen: ${e.message}`, 5000);
      return;
    }
    toast('Sicherung geladen – App startet neu');
    setTimeout(() => location.reload(), 900);
  };
  dlg.showModal();
}

/** Prüft Aktionen des Online-Gegners, bevor der Gastgeber sie anwendet. */
function sanitizeRemoteAction(a) {
  if (!a || typeof a !== 'object') return null;
  if (!['dart', 'unknown', 'next', 'undo', 'correct', 'flag', 'total'].includes(a.kind)) return null;
  const out = { kind: a.kind };
  if (a.kind === 'total') {
    if (!isPossibleTotal(a.s)) return null;
    out.s = a.s;
    if ([1, 2, 3].includes(a.d)) out.d = a.d;
    return out;
  }
  if (a.kind === 'dart' || a.kind === 'correct') {
    const validSeg = (a.n === 25 && (a.m === 1 || a.m === 2)) || (a.n === 0 && a.m === 0) || (Number.isInteger(a.n) && a.n >= 1 && a.n <= 20 && [1, 2, 3].includes(a.m));
    if (!validSeg) return null;
    out.n = a.n; out.m = a.m;
  }
  if (['correct', 'flag'].includes(a.kind)) {
    if (!Number.isInteger(a.index) || a.index < 0 || a.index > 2) return null;
    out.index = a.index;
  }
  if (a.p && Number.isFinite(a.p.x) && Number.isFinite(a.p.y)) out.p = { x: +a.p.x, y: +a.p.y };
  if (a.kind === 'unknown' && Array.isArray(a.g)) out.g = a.g.slice(0, 5).map((x) => String(x).slice(0, 8));
  if (a.kind === 'dart' || a.kind === 'unknown') {
    out.src = a.src === 'camera' ? 'camera' : 'manual';
    if (Array.isArray(a.why)) out.why = a.why.slice(0, 4).map((x) => String(x).slice(0, 40));
    if (typeof a.rid === 'string') out.rid = a.rid.slice(0, 64);
    if (Number.isFinite(a.c)) out.c = Math.min(1, Math.max(0, a.c));
    if (Number.isFinite(a.e)) out.e = Math.min(1000, Math.max(0, a.e));
    // Anzahl Kameras: kleine ganze Zahl (sonst würde Array(k) beim Gastgeber riesig werden oder abstürzen)
    if (Number.isInteger(a.k) && a.k >= 1 && a.k <= 8) out.k = a.k;
    if (typeof a.mt === 'string') out.mt = a.mt.slice(0, 20);
  }
  if (a.kind === 'flag') out.reason = String(a.reason || 'unsicher').slice(0, 40);
  return out;
}

/** Kennzahlen einheitlich formatieren (Averages und Quoten mit einer Nachkommastelle). */
function fmtStat(key, v) {
  if (v == null || v === '') return '–';
  if (key === 'mpr') return Number(v).toFixed(2);
  if (['average', 'first9', 'checkoutPct', 'bestAverage', 'hitRate', 'dartsPerTarget'].includes(key)) return Number(v).toFixed(1) + (key === 'checkoutPct' || key === 'hitRate' ? ' %' : '');
  return String(v);
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ===========================================================================
// Start
// ===========================================================================
function boot() {
  // Zugangsschutz (nur auf der veröffentlichten Seite aktiv): Rolle dieses Geräts holen, Verwalter-Knöpfe zeigen
  loadZugang().then(() => { const el = $('#pair-freigabe'); if (el) el.hidden = !isAdmin(); });
  // iOS spielt Sprache erst ab, wenn eine Ansage einmal durch eine Berührung ausgelöst wurde.
  // Ansagen kommen aber meist von der Kamera → beim ersten Antippen still „freischalten“.
  const unlock = () => { if (speaker.unlock()) { document.removeEventListener('touchend', unlock, true); document.removeEventListener('click', unlock, true); } };
  document.addEventListener('touchend', unlock, true);
  document.addEventListener('click', unlock, true);
  $$('[data-go]').forEach((b) => { b.addEventListener('click', () => showView(b.dataset.go)); });
  // Beim Eintippen bleibt die Seite stehen: das angetippte Bedienfeld behält seine Lage,
  // auch wenn darüber Leisten erscheinen oder verschwinden (Safari hat keine Scroll-Verankerung).
  installScrollAnchor({
    selector: '.dart-pad-wrap, .actions, .turn, .players, .avg-box, .bulloff',
    observe: $$('.score-panel > *'),
  });
  $('#btn-home-players').addEventListener('click', () => { showView('master'); master.openPlayers(); });
  // Startbildschirm: Modus wählen. Läuft ein Spiel, geht es darin weiter (im gewählten Modus), sonst „Spiel auswählen“.
  $$('[data-play]').forEach((b) => b.addEventListener('click', () => {
    if (!master.setPlayMode(b.dataset.play)) return;
    const running = master.inited ? master.matchInProgress() : !!savedMatchInfo();
    showView('master');
    if (!running) master.openNewGame();
  }));
  $('#btn-home-resume').addEventListener('click', () => showView('master'));
  renderHomeResume();
  if (!window.isSecureContext) $('#https-warning').hidden = false;
  const params = new URLSearchParams(location.search);
  const hash = location.hash.replace('#', '');
  if (params.get('watch')) showView('watch');
  else if (params.get('join') || hash === 'camera') showView('camera');
  else if (hash === 'master') showView('master');
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

// PeerJS & QR werden mit "defer" geladen und sind beim Ausführen dieses Moduls verfügbar
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();

// für Tests/Debugging
window.dartcam = { master, camView, watchView, settings };
