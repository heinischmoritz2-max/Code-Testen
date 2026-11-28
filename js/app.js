// DartCam – App-Steuerung (Hauptgerät, Zusatzkamera, Online, Schnittstelle)

import { scoreAt, seg, parseSegment, centerOf } from './board.js';
import { X01Game, newId } from './game.js';
import { MeasureLog } from './measure.js';
import { BoardView } from './boardview.js';
import { CameraNode } from './camera.js';
import { calibrate } from './calibration.js';
import { FusionCollector } from './fusion.js';
import { DeviceHub, CameraLink, OnlineMatch } from './net.js';
import { ExternalApi } from './api.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// ---------------------------------------------------------------------------
// Persistenz
// ---------------------------------------------------------------------------
const store = {
  get(key, fallback) {
    try { const v = localStorage.getItem('dartcam.' + key); return v === null ? fallback : JSON.parse(v); } catch { return fallback; }
  },
  set(key, value) { try { localStorage.setItem('dartcam.' + key, JSON.stringify(value)); } catch { /* privat-Modus */ } },
};

const DEFAULT_SETTINGS = {
  speech: true,
  fillMiss: true,
  sensitivity: 1,
  myName: '',
  peerHost: '', peerPort: '', peerPath: '',
  wsUrl: '', webhookUrl: '', token: '', detectOnly: false,
  game: { startScore: 501, outMode: 'double', inMode: 'single', legsToWin: 1, players: ['Spieler 1', 'Spieler 2'] },
};
const settings = { ...DEFAULT_SETTINGS, ...store.get('settings', {}) };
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

function speak(text) {
  if (!settings.speech || !('speechSynthesis' in window)) return;
  try {
    const u = new SpeechSynthesisUtterance(String(text));
    u.lang = 'de-DE';
    u.rate = 1.05;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  } catch { /* egal */ }
}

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
  if (document.visibilityState === 'visible' && (master.localCam?.running || camView.cam?.running)) keepAwake(true);
});

function showView(name) {
  $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + name));
  if (name === 'master') master.init();
  if (name === 'camera') camView.init();
  history.replaceState(null, '', name === 'home' ? location.pathname : `${location.pathname}#${name}`);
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
  if (canvas.width !== Math.round(r.width * dpr)) { canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr); }
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!cam.Hinv || !video.videoWidth) return;
  // object-fit: contain → Bildbereich berechnen
  const vr = video.videoWidth / video.videoHeight;
  const cr = canvas.width / canvas.height;
  let w = canvas.width, h = canvas.height, ox = 0, oy = 0;
  if (vr > cr) { h = w / vr; oy = (canvas.height - h) / 2; } else { w = h * vr; ox = (canvas.width - w) / 2; }
  const P = (x, y) => { const p = cam.boardToImage({ x, y }); return [ox + p.x * w, oy + p.y * h]; };
  ctx.strokeStyle = 'rgba(0,255,255,0.55)';
  ctx.lineWidth = 1.5 * dpr;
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
      expectedCams: () => [...this.cams.values()].filter((c) => c.calibrated).length || 1,
      onResult: (res, dets) => this.onFusedDart(res, dets),
    });
    this.clockOffset = new Map(); // camId → Uhrdifferenz (Kamera minus iPad) in ms
    this.lostCams = new Set();
    this.measure = new MeasureLog({ load: () => store.get('measure', null), save: (d) => store.set('measure', d) });
    this.api = new ExternalApi({
      getMatchId: () => (this.mode === 'detect' ? this.detectMatchId : this.game?.config.id) || null,
      onCommand: (cmd, via) => this.onApiCommand(cmd, via),
      onStatus: (s) => { $('#api-status').textContent = s; const c = $('#chip-api'); c.hidden = s === 'aus'; c.classList.toggle('ok', s === 'verbunden'); },
    });
    this.api.configure({ wsUrl: settings.wsUrl, webhookUrl: settings.webhookUrl, token: settings.token }, deviceId);
    this.mode = settings.detectOnly ? 'detect' : 'local';
    this.newLocalGame(settings.game);
    this.bindUi();
    this.openHub();
    fillCameraSelect($('#local-cam-select'), store.get('localCamId', ''));
    this.render();
  },

  // ---------- UI ----------
  bindUi() {
    $('#btn-undo').onclick = () => this.action({ kind: 'undo' });
    $('#btn-next').onclick = () => this.action({ kind: 'next' });
    $('#btn-keypad').onclick = () => keypad.open(this.selected >= 0 ? `Dart ${this.selected + 1} korrigieren` : 'Dart eintragen', (s) => this.manualDart(s));
    $('#btn-new-game').onclick = () => this.openNewGame();
    $('#btn-settings').onclick = () => openSettings();
    $$('#turn-darts .dart-box').forEach((b) => {
      b.onclick = () => {
        const i = Number(b.dataset.i);
        this.selected = this.selected === i ? -1 : i;
        this.render();
        if (this.selected >= 0) toast(`Dart ${i + 1}: Tippe auf die Scheibe oder „Eingabe“`);
      };
    });
    $$('.tab').forEach((t) => {
      t.onclick = () => {
        $$('.tab').forEach((x) => x.classList.toggle('active', x === t));
        $$('.tab-body').forEach((x) => x.classList.toggle('active', x.dataset.tab === t.dataset.tab));
      };
    });
    $('#btn-unc-ok').onclick = () => this.resolveUncertain('ok');
    $('#btn-unc-bounce').onclick = () => this.resolveUncertain('bounce');
    $('#btn-unc-fix').onclick = () => this.resolveUncertain('fix');
    $('#measure-active').onchange = (e) => {
      this.measure.setActive(e.target.checked, $('#measure-label').value.trim());
      toast(e.target.checked ? 'Messmodus an – jeder Dart wird protokolliert' : 'Messmodus aus');
      this.renderMeasure();
    };
    $('#measure-label').value = this.measure.label;
    $('#measure-label').onchange = (e) => this.measure.setActive(this.measure.active, e.target.value.trim());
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
      $('#leg-label').textContent = `${sum.config.startScore} · ${{ double: 'Double Out', master: 'Master Out', single: 'Single Out' }[sum.config.outMode]} · Leg ${sum.legNo}`;
      playersEl.innerHTML = sum.players.map((p, i) => `
        <div class="player ${i === sum.current && !sum.finished ? 'active' : ''} ${sum.winner === i ? 'winner' : ''}">
          <div class="p-name">${escapeHtml(p.name)}${this.mode === 'online' && i === this.myIndex ? ' <small>(du)</small>' : ''}</div>
          <div class="p-score">${p.score}</div>
          <div class="p-stats"><span>Legs ${p.legs}</span><span>Ø ${p.average.toFixed(1)}</span><span>Darts ${p.darts}</span></div>
        </div>`).join('');
    }

    // Aufnahme
    const darts = sum.turn.darts;
    $$('#turn-darts .dart-box').forEach((b, i) => {
      const d = darts[i];
      b.innerHTML = d
        ? `${escapeHtml(d.name)}${d.uncertain ? '<sup>?</sup>' : ''}${Number.isFinite(d.confidence) ? `<em>${Math.round(d.confidence * 100)} %</em>` : d.corrected ? '<em>korrigiert</em>' : ''}`
        : '–';
      b.classList.toggle('filled', !!d);
      b.classList.toggle('uncertain', !!d?.uncertain);
      b.classList.toggle('selected', this.selected === i);
    });
    $('#turn-total').textContent = sum.turn.score;

    // Rückfrage bei unsicheren Darts
    const ui = darts.findIndex((d) => d.uncertain);
    const bar = $('#uncertain-bar');
    if (ui >= 0 && this.canEditTurn()) {
      const d = darts[ui];
      bar.hidden = false;
      bar.dataset.index = ui;
      $('#uncertain-text').textContent = `Dart ${ui + 1} unsicher: ${d.name} – ${(d.reasons || []).join(', ') || 'geringe Sicherheit'}${Number.isFinite(d.errMm) ? ` (±${d.errMm} mm)` : ''}`;
    } else {
      bar.hidden = true;
    }

    const movedCams = [...this.cams.values()].filter((c) => c.moved);
    let msg = '';
    if (movedCams.length) msg = `⚠️ Kamera verschoben (${movedCams.map((c) => escapeHtml(c.name)).join(', ')}) – bitte neu kalibrieren. `;
    if (sum.finished) msg += `🏆 ${escapeHtml(sum.players[sum.winner].name)} gewinnt das Spiel!`;
    else if (sum.legOver) msg += `🎯 Leg an ${escapeHtml(sum.players[sum.current].name)} – „Weiter“ für das nächste Leg`;
    else if (ui >= 0 && sum.turn.complete) msg += 'Bitte den unsicheren Dart prüfen, dann Darts ziehen';
    else if (sum.turn.bust) msg += '💥 Überworfen (Bust) – Darts ziehen';
    else if (sum.turn.complete) msg += 'Darts ziehen …';
    else if (this.mode === 'online' && sum.current !== this.myIndex) msg += `${escapeHtml(sum.players[sum.current]?.name || 'Gegner')} ist am Wurf`;
    $('#message').innerHTML = msg;
    $('#checkout').textContent = sum.checkout ? `Checkout: ${sum.checkout.join(' · ')}` : '';

    this.board.setDarts(darts.map((d) => ({ ...d, point: d.point || centerOf(d.number, d.multiplier) })), this.selected);

    // Kameras
    const n = [...this.cams.values()].filter((c) => c.calibrated).length;
    $('#chip-cams').textContent = `📷 ${n}/${this.cams.size}`;
    $('#chip-cams').classList.toggle('ok', n > 0 && !movedCams.length);
    $('#chip-cams').classList.toggle('warn', movedCams.length > 0);
    $('#cam-list').innerHTML = [...this.cams.entries()].map(([id, c]) => `
      <li><span class="dot ${c.moved ? 'bad' : c.calibrated ? 'ok' : 'warn'}"></span>${escapeHtml(c.name || id)}
      <small class="muted">${c.local ? 'dieses Gerät' : 'gekoppelt'} · ${c.moved ? 'verschoben – neu kalibrieren' : c.calibrated ? 'kalibriert' : 'nicht kalibriert'}${c.fps ? ` · ${c.fps} fps` : ''}</small></li>`).join('')
      || '<li class="muted small">Noch keine Kamera aktiv.</li>';
    this.renderMeasure();
  },

  canEditTurn() {
    return this.mode !== 'online' || this.game.state.turn.player === this.myIndex;
  },

  summary() {
    if (this.mode === 'detect') {
      return {
        config: settings.game, matchId: this.detectMatchId, players: [], current: 0, legNo: 1, finished: false, legOver: false, winner: null, checkout: null,
        turn: { player: 0, darts: this.detectTurn, score: this.detectTurn.reduce((a, d) => a + d.score, 0), complete: this.detectTurn.length >= 3, bust: false },
      };
    }
    return this.game.summary();
  },

  publishState() {
    const s = this.summary();
    this.api.send('score_updated', { mode: this.mode, ...s });
    this.hub?.broadcast({ t: 'state', state: { mode: this.mode, players: s.players, current: s.current, turn: s.turn, checkout: s.checkout, finished: s.finished } });
  },

  logApi(line) {
    this.apiLog.unshift(`${new Date().toLocaleTimeString()} ${line}`);
    this.apiLog.length = Math.min(this.apiLog.length, 40);
    $('#api-log').textContent = this.apiLog.join('\n');
  },

  // ---------- Spiel ----------
  newLocalGame(cfg) {
    const { id, ...rest } = cfg; // jedes neue Spiel bekommt eine neue ID
    this.game = new X01Game(rest);
    this.selected = -1;
    this.detectTurn = [];
    this.detectMatchId = newId();
    this.prevTurnCount = 0;
    this.api?.send('game_started', { config: this.game.config });
  },

  openNewGame() {
    if (this.mode === 'online') {
      if (this.online?.role !== 'host') return toast('Nur der Gastgeber kann ein neues Spiel starten');
    }
    const f = $('#form-newgame');
    const g = settings.game;
    f.startScore.value = String(g.startScore);
    f.outMode.value = g.outMode;
    f.inMode.value = g.inMode;
    f.legsToWin.value = g.legsToWin;
    f.players.value = (this.mode === 'online' ? this.game.config.players : g.players).join('\n');
    f.players.disabled = this.mode === 'online';
    const dlg = $('#dlg-newgame');
    dlg.onclose = () => {
      if (dlg.returnValue !== 'ok') return;
      const cfg = {
        startScore: Number(f.startScore.value), outMode: f.outMode.value, inMode: f.inMode.value,
        legsToWin: Math.max(1, Number(f.legsToWin.value) || 1),
        players: f.players.value.split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 8),
      };
      if (!cfg.players.length) cfg.players = ['Spieler 1'];
      if (this.mode === 'online') {
        cfg.players = this.game.config.players;
        settings.game = { ...settings.game, ...cfg, players: settings.game.players };
        this.newLocalGame(cfg);
        this.online.send({ t: 'game', game: this.game.toJSON() });
      } else {
        settings.game = cfg;
        if (this.mode === 'detect') { this.mode = 'local'; settings.detectOnly = false; $('#api-detect-only').checked = false; }
        this.newLocalGame(cfg);
      }
      saveSettings();
      this.resetCameras(false);
      this.afterChange();
    };
    dlg.showModal();
  },

  onBoardTap(segment, point) {
    this.manualDart(segment, point);
  },

  manualDart(segment, point) {
    if (this.selected >= 0) {
      this.action({ kind: 'correct', index: this.selected, n: segment.number, m: segment.multiplier, p: point });
      this.selected = -1;
      this.render();
      return;
    }
    // Manuelle Eingabe bei voller Aufnahme startet automatisch die nächste
    const s = this.summary();
    if (this.mode !== 'detect' && s.turn.complete && !s.finished && this.isMyTurn()) this.action({ kind: 'next' });
    this.addDart(segment, { point, source: 'manual' });
  },

  isMyTurn() {
    return this.mode !== 'online' || this.game.state.current === this.myIndex;
  },

  /** Laufen gerade kalibrierte Kameras? (für den Messmodus: manueller Dart = nicht erkannt) */
  activeCamCount() {
    return [...this.cams.values()].filter((c) => c.calibrated).length;
  },

  /** Zentrale Stelle für jeden neuen Dart (Kamera, manuell, API). */
  addDart(segment, meta = {}) {
    if (this.mode === 'detect') {
      if (this.detectTurn.length >= 3) {
        if (meta.source === 'camera') return toast('Aufnahme voll – bitte Darts ziehen');
        if (this.detectTurn.some((d) => d.uncertain)) return toast('Bitte zuerst den unsicheren Dart prüfen');
        this.detectFinishTurn(); this.detectTurn = []; this.detectSent = false;
      }
      const d = {
        ...segment, point: meta.point, source: meta.source || 'manual', rid: meta.rid || newId(),
        uncertain: !!meta.uncertain, reasons: meta.reasons, confidence: meta.confidence, errMm: meta.errMm,
        method: meta.method, cams: meta.cams?.length,
      };
      const before = this.detectTurn.slice();
      this.detectTurn.push(d);
      this.measureDart(d, meta);
      this.emitDartEvents(before, this.detectTurn, null);
      if (this.detectTurn.length === 3) this.detectFinishTurn();
      this.afterChange();
      return;
    }
    if (!this.isMyTurn()) { toast('Der Gegner ist am Wurf'); return; }
    if (!this.game.canThrow()) {
      if (meta.source === 'camera') toast('Aufnahme beendet – bitte Darts ziehen');
      return;
    }
    this.action({
      kind: 'dart', n: segment.number, m: segment.multiplier, p: meta.point, src: meta.source,
      u: meta.uncertain ? 1 : 0, why: meta.reasons, rid: meta.rid || newId(),
      c: meta.confidence, e: meta.errMm, mt: meta.method, k: meta.cams?.length, meta,
    });
  },

  /** Messmodus: neuer Dart (erkannt oder von Hand nachgetragen). */
  measureDart(d, meta) {
    if (!this.measure.active) return;
    if (meta.source === 'camera') {
      this.measure.detection(d.rid, { segment: d, point: d.point, cams: meta.cams, method: meta.method, refined: meta.refined, confidence: meta.confidence, errMm: meta.errMm, uncertain: meta.uncertain, reasons: meta.reasons, latencyMs: meta.latencyMs });
    } else if (meta.source === 'manual' && this.activeCamCount() > 0) {
      this.measure.missed(d.rid, d, d.point, this.activeCamCount());
    }
  },

  /** Nur-Erkennung: Aufnahme an die Schnittstelle melden (einmal pro Aufnahme, nur ohne offene Rückfragen). */
  detectFinishTurn(corrected = false) {
    if (!this.detectTurn.length || this.detectSent) return;
    if (this.detectTurn.some((d) => d.uncertain)) return;
    this.detectSent = true;
    const total = this.detectTurn.reduce((a, d) => a + d.score, 0);
    this.api.send('turn_completed', { player: null, score: total, bust: false, darts: this.detectTurn.map((d) => d.name), corrected });
    this.logApi(`turn ${total}${corrected ? ' (korrigiert)' : ''}`);
    if (!corrected) speak(total);
  },

  /**
   * Erzeugt die Dart-Ereignisse aus dem Vergleich zweier Stände derselben Aufnahme.
   * So entstehen für lokale Spiele, Gastgeber und Gast (Online) dieselben Ereignisse.
   */
  emitDartEvents(beforeDarts, afterDarts, player) {
    const payload = (d, i, extra = {}) => ({
      dartNumber: i + 1,
      player,
      segment: { name: d.name, number: d.number, multiplier: d.multiplier, score: d.score },
      coordinates: d.point ? { x: +d.point.x.toFixed(1), y: +d.point.y.toFixed(1) } : null,
      confidence: Number.isFinite(d.confidence) ? d.confidence : null,
      errMm: Number.isFinite(d.errMm) ? d.errMm : null,
      uncertain: !!d.uncertain,
      reasons: d.reasons || [],
      source: d.source || 'manual',
      method: d.method || null,
      cams: d.cams || 0,
      correctionStatus: d.corrected ? 'corrected' : d.confirmed ? 'confirmed' : 'none',
      ...extra,
    });
    afterDarts.forEach((d, i) => {
      const b = beforeDarts[i];
      if (!b) {
        this.api.send('dart_detected', payload(d, i));
        if (!d.uncertain) this.api.send('dart_confirmed', payload(d, i, { confirmation: 'automatisch' }));
        this.logApi(`dart ${d.name}${d.uncertain ? ' (unsicher)' : ''}${d.source ? ` (${d.source})` : ''}`);
      } else if (b.name !== d.name) {
        this.api.send('dart_corrected', payload(d, i, { previous: b.name }));
        this.logApi(`korrigiert ${b.name} → ${d.name}`);
      } else if (b.uncertain && !d.uncertain) {
        this.api.send('dart_confirmed', payload(d, i, { confirmation: 'spieler' }));
      }
    });
    for (let i = afterDarts.length; i < beforeDarts.length; i++) {
      this.api.send('dart_removed', payload(beforeDarts[i], i));
    }
  },

  /**
   * Führt eine Spielaktion aus. Im Online-Spiel als Gast wird sie an den Host geschickt.
   * @param {{kind:'dart'|'next'|'undo'|'correct'|'confirm'|'flag', n?, m?, p?, index?}} a
   */
  action(a, from = 'me') {
    if (from === 'me' && this.mode !== 'detect') this.measureAction(a);
    if (this.mode === 'detect') return this.detectAction(a);

    if (a.kind === 'next' && from === 'me' && this.canEditTurn()) {
      // „Weiter“ trotz offener Rückfrage = Spieler übernimmt die angezeigten Werte
      for (const i of this.game.uncertainDarts()) this.action({ kind: 'confirm', index: i });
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
    if (a.kind === 'dart') {
      ok = g.dart(seg(a.n, a.m), {
        point: a.p, source: a.src, uncertain: !!a.u, reasons: a.why, rid: a.rid,
        confidence: a.c, errMm: a.e, method: a.mt, cams: a.k ? Array(a.k).fill(0) : undefined,
      });
    } else if (a.kind === 'next') {
      ok = g.next();
    } else if (a.kind === 'undo') {
      if (this.mode === 'online' && !g.state.turn.darts.length) { toast('Nur Darts der laufenden Aufnahme können zurückgenommen werden'); return; }
      ok = g.undo();
    } else if (a.kind === 'correct') {
      ok = g.correct(a.index, seg(a.n, a.m), a.p);
    } else if (a.kind === 'confirm') {
      ok = g.confirm(a.index);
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
    if (a.kind === 'dart' && g.canThrow() && this.isMyTurn()) {
      this.measureDart({ ...seg(a.n, a.m), rid: a.rid, point: a.p }, { ...(a.meta || {}), source: a.src });
    } else if (a.kind === 'correct') {
      const rid = g.dartAction(a.index)?.rid;
      if (rid && a.bounce) this.measure.bounced(rid);
      else if (rid) this.measure.correction(rid, seg(a.n, a.m), a.p);
      else if (a.index === turn.darts.length && this.activeCamCount()) this.measure.missed(newId(), seg(a.n, a.m), a.p, this.activeCamCount());
    } else if (a.kind === 'confirm') {
      const rid = g.dartAction(a.index)?.rid;
      if (rid) this.measure.confirm(rid);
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
      this.detectSent = false;
    }
    if (a.kind === 'next') {
      t.forEach((d) => { if (d.uncertain) { d.uncertain = false; d.confirmed = true; this.measure.confirm(d.rid); } });
      this.emitDartEvents(before, t, null);
      this.detectFinishTurn();
      this.detectTurn = []; this.detectSent = false; this.resetCameras(false);
      this.afterChange();
      return;
    }
    if (a.kind === 'correct') {
      const old = t[a.index];
      if (old) {
        if (a.bounce) this.measure.bounced(old.rid); else this.measure.correction(old.rid, seg(a.n, a.m), a.p);
        t[a.index] = { ...old, ...seg(a.n, a.m), uncertain: false, corrected: true };
      } else if (a.index === t.length && t.length < 3) {
        const s = seg(a.n, a.m);
        if (this.activeCamCount()) this.measure.missed(newId(), s, a.p, this.activeCamCount());
        t.push({ ...s, point: a.p, source: 'manual', rid: newId() });
      }
    }
    if (a.kind === 'confirm' && t[a.index]?.uncertain) {
      t[a.index] = { ...t[a.index], uncertain: false, confirmed: true };
      this.measure.confirm(t[a.index].rid);
    }
    if (a.kind === 'flag' && t[a.index]) {
      t[a.index] = { ...t[a.index], uncertain: true, confirmed: false, reasons: [...new Set([...(t[a.index].reasons || []), a.reason])] };
    }
    this.emitDartEvents(before, t, null);
    if (this.detectSent && a.kind === 'correct') { this.detectSent = false; this.detectFinishTurn(true); }
    else if (t.length === 3) this.detectFinishTurn();
    this.afterChange();
  },

  /** Ansagen und Schnittstellen-Ereignisse aus dem Vergleich vorher/nachher. */
  afterGameChange(before) {
    const after = this.game.summary();
    const turns = this.game.state.turns;
    const playerInfo = (i) => (after.players[i] ? { id: i, name: after.players[i].name } : null);
    const sameTurn = before.current === after.current && before.legNo === after.legNo && before.turn.player === after.turn.player
      && !(before.turn.complete && !after.turn.complete && after.turn.darts.length === 0 && before.turn.darts.length > 0);
    if (sameTurn) this.emitDartEvents(before.turn.darts, after.turn.darts, playerInfo(after.turn.player));
    if (after.turn.bust && !before.turn.bust) this.api.send('bust_detected', { player: playerInfo(after.turn.player), score: after.players[after.turn.player].score });
    if (turns.length > (this.prevTurnCount ?? turns.length)) {
      for (const t of turns.slice(this.prevTurnCount)) {
        const p = after.players[t.player];
        this.api.send('turn_completed', { player: playerInfo(t.player), score: t.score, bust: t.bust, checkout: t.checkout, darts: t.darts, remaining: p.score, leg: t.leg });
        this.logApi(`Aufnahme ${p.name}: ${t.bust ? 'Bust' : t.score}`);
      }
    }
    this.prevTurnCount = turns.length;
    const tb = before.turn, ta = after.turn;
    if (ta.checkout && !tb.checkout) {
      speak('Leg gewonnen!');
      this.api.send('leg_completed', { winner: playerInfo(after.current), legNo: after.legNo, legs: after.players.map((p) => p.legs) });
      if (after.finished) this.api.send('match_completed', { winner: playerInfo(after.winner), players: after.players });
    } else if (ta.bust && !tb.bust) speak('Überworfen');
    else if (sameTurn && ta.complete && !tb.complete && !ta.darts.some((d) => d.uncertain)) speak(ta.score === 0 ? 'Keine Punkte' : ta.score);
    if (!sameTurn) { this.selected = -1; this.resetCameras(false); }
    this.afterChange();
  },

  afterChange() {
    this.render();
    this.publishState();
  },

  // ---------- Kamera-Ereignisse ----------
  onCameraEvent(ev) {
    const cam = this.cams.get(ev.camId);
    switch (ev.type) {
      case 'dart': this.fusion.add(ev); break;
      case 'takeout': this.onTakeout(); break;
      case 'removal': this.onRemoval(ev); break;
      case 'moved':
        if (cam && !cam.moved) {
          cam.moved = true;
          toast(`${cam.name}: Kamera wurde bewegt – bitte neu kalibrieren`, 5000);
          speak('Kamera bewegt. Bitte neu kalibrieren.');
          this.api.send('camera_moved', { camera: { id: ev.camId, name: cam.name }, pixels: ev.pixels });
          this.render();
        }
        break;
      case 'calibRef':
        if (cam?.local) {
          const key = calibKey($('#local-cam-select').value || 'local');
          const rec = loadCalib(key);
          if (rec) store.set(key, { ...rec, ref: ev.image });
        }
        break;
      case 'uncalibrated': toast(`${cam?.name || 'Kamera'}: bitte zuerst kalibrieren`); break;
      case 'reset': this.logApi(`${cam?.name || ev.camId}: ${ev.reason}`); break;
      default: break;
    }
  },

  onFusedDart(res, dets) {
    const s = scoreAt(res.point.x, res.point.y);
    // Latenz: erste Bewegung vor dem Wurf (Kamerauhr → iPad-Uhr umgerechnet) bis jetzt
    const starts = dets.map((d) => (d.motionAt ? d.motionAt - (this.clockOffset.get(d.camId) || 0) : NaN)).filter(Number.isFinite);
    const latencyMs = starts.length ? Date.now() - Math.min(...starts) : NaN;
    this.addDart(s, {
      point: res.point, source: 'camera', cams: res.cams, method: res.method, rid: newId(),
      uncertain: res.uncertain, reasons: res.reasons, confidence: res.confidence, errMm: res.errMm,
      refined: dets.some((d) => d.refined), latencyMs,
    });
  },

  /** Ein Dart ist verschwunden, bevor gezogen wurde → möglicher Abpraller. */
  onRemoval(ev) {
    if (!ev.at) return;
    const s = this.summary();
    if (s.turn.complete || s.legOver || !this.canEditTurn()) return;
    const darts = this.mode === 'detect' ? this.detectTurn : this.game.state.turn.darts;
    let best = -1, bd = 30;
    darts.forEach((d, i) => {
      if (!d.point || d.source !== 'camera') return;
      const dist = Math.hypot(d.point.x - ev.at.x, d.point.y - ev.at.y);
      if (dist < bd) { bd = dist; best = i; }
    });
    if (best < 0) return;
    this.action({ kind: 'flag', index: best, reason: 'abgeprallt?' });
    toast(`Dart ${best + 1} ist herausgefallen? Bitte prüfen`, 4000);
  },

  onTakeout() {
    const now = Date.now();
    if (now - this.lastTakeout < 2500) return;
    this.lastTakeout = now;
    this.fusion.flush();
    this.api.send('takeout_detected', {});
    this.logApi('Darts gezogen');
    const s = this.summary();
    if (s.turn.darts.some((d) => d.uncertain)) {
      // nie automatisch weiter, solange ein Dart unsicher ist
      this.resetCameras(false);
      toast('Erst den unsicheren Dart prüfen – dann „Weiter“', 4000);
      return;
    }
    if (this.mode === 'detect') { this.action({ kind: 'next' }); return; }
    const st = this.game.state;
    if (!this.isMyTurn() && !st.legOver) return;
    if (!st.turn.darts.length && !st.legOver) return; // nichts geworfen
    if (!st.turn.complete && !st.legOver && !settings.fillMiss) { this.resetCameras(false); return; }
    this.action({ kind: 'next' });
  },

  resolveUncertain(kind) {
    const i = Number($('#uncertain-bar').dataset.index);
    if (!Number.isInteger(i)) return;
    if (kind === 'ok') this.action({ kind: 'confirm', index: i });
    if (kind === 'bounce') this.action({ kind: 'correct', index: i, n: 0, m: 0, bounce: true });
    if (kind === 'fix') {
      this.selected = i;
      this.render();
      toast(`Dart ${i + 1}: Tippe auf die richtige Stelle der Scheibe oder „Eingabe“`);
    }
  },

  // ---------- Messmodus ----------
  renderMeasure() {
    const m = this.measure;
    $('#measure-active').checked = m.active;
    const st = m.stats();
    const rows = [
      ['Darts gesamt', 'darts', ''], ['Erkennungsrate', 'erkennungsrate', ' %'], ['Feldgenauigkeit (sicher gewertet)', 'feldgenauigkeitSicher', ' %'],
      ['Falsch, obwohl sicher', 'falschSicher', ''], ['Rückfragen (unsicher)', 'unsicherQuote', ' %'], ['… davon doch richtig', 'unsicherAberRichtig', ' %'],
      ['Fehlalarme', 'fehlalarme', ''], ['Abpraller', 'abpraller', ''], ['Median Spitzenfehler', 'medianSpitzenfehlerMm', ' mm'], ['Median Latenz', 'medianLatenzMs', ' ms'],
    ];
    const cols = Object.keys(st);
    $('#measure-table').innerHTML = `<tr><th></th>${cols.map((c) => `<th>${c}</th>`).join('')}</tr>`
      + rows.map(([label, key, unit]) => `<tr><td>${label}</td>${cols.map((c) => `<td>${st[c][key] ?? '–'}${st[c][key] != null ? unit : ''}</td>`).join('')}</tr>`).join('');
  },

  exportMeasure() {
    const blob = new Blob([this.measure.exportJSON()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `dartcam-messung-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  },

  resetCameras(manual) {
    this.fusion.clear();
    // kurz warten, damit die Hand aus dem Bild ist
    setTimeout(() => {
      this.localCam?.resetReference();
      this.hub?.broadcast({ t: 'cmd', cmd: 'reset' });
    }, manual ? 0 : 600);
    if (manual) toast('Neue Referenz – Scheibe sollte leer sein');
  },

  // ---------- Lokale Kamera ----------
  async toggleLocalCam() {
    if (this.localCam?.running) {
      this.localCam.stop();
      this.cams.delete(this.localCam.camId);
      $('#btn-local-cam').textContent = 'Kamera starten';
      $('#btn-local-calib').disabled = true;
      $('#local-hint').hidden = false;
      keepAwake(false);
      this.render();
      return;
    }
    await this.startLocalCam();
  },

  async startLocalCam() {
    if (!this.localCam) {
      this.localCam = new CameraNode({ camId: deviceId + '-local', video: $('#local-video'), onEvent: (ev) => this.onCameraEvent(ev) });
      const loop = () => { if (this.localCam.running) drawOverlay($('#local-overlay'), $('#local-video'), this.localCam); requestAnimationFrame(loop); };
      requestAnimationFrame(loop);
    }
    try {
      const sel = $('#local-cam-select').value;
      const stream = await this.localCam.start(sel || undefined);
      this.localCam.setSensitivity(settings.sensitivity);
      const calib = loadCalib(calibKey(sel || 'local'));
      this.localCam.setCalibration(calib?.points || null, calib?.ref || null);
      this.cams.set(this.localCam.camId, { name: 'Diese Kamera', calibrated: !!calib, local: true, moved: false });
      $('#btn-local-cam').textContent = 'Kamera stoppen';
      $('#btn-local-calib').disabled = false;
      $('#local-hint').hidden = true;
      keepAwake(true);
      this.online?.setLocalStream(stream);
      fillCameraSelect($('#local-cam-select'), sel);
      if (!calib) toast('Bitte die Kamera jetzt kalibrieren');
      clearInterval(this.fpsTimer);
      this.fpsTimer = setInterval(() => {
        const c = this.cams.get(this.localCam.camId);
        if (c) { c.fps = this.localCam.fps; }
      }, 2000);
    } catch (e) {
      toast(e.message || 'Kamera konnte nicht gestartet werden', 4000);
    }
    this.render();
  },

  async calibrateLocal() {
    const cam = this.localCam;
    if (!cam?.running) return;
    const sel = $('#local-cam-select').value || 'local';
    const pts = await calibrate(cam.snapshot(), cam.calibration);
    if (!pts) return;
    store.set(calibKey(sel), { points: pts }); // Bild der leeren Scheibe folgt mit dem nächsten ruhigen Bild
    cam.setCalibration(pts);
    Object.assign(this.cams.get(cam.camId), { calibrated: true, moved: false });
    toast('Kalibrierung gespeichert');
    this.render();
  },

  // ---------- Zusatzkameras ----------
  async openHub() {
    this.hub = new DeviceHub(settings);
    this.hub.on('open', (code) => {
      $('#pair-code').textContent = code;
      store.set('pairCode', code);
      const url = `${location.origin}${location.pathname}?join=${code}#camera`;
      renderQr($('#pair-qr'), url);
    });
    this.hub.on('camera', (camId, info) => {
      const known = this.cams.has(camId);
      const prev = this.cams.get(camId) || {};
      this.cams.set(camId, { ...prev, name: info.name, calibrated: info.calibrated, local: false, moved: info.calibrated ? !!info.moved : false });
      if (!known) toast(`Kamera „${info.name}“ verbunden`);
      if (!known && this.lostCams.delete(camId)) this.api.send('connection_restored', { component: 'camera', camera: { id: camId, name: info.name } });
      this.hub.send(camId, { t: 'ping', a: Date.now() });
      this.render();
      this.publishState();
    });
    this.hub.on('cameraLeft', (camId) => {
      const c = this.cams.get(camId);
      this.cams.delete(camId);
      this.lostCams.add(camId);
      this.api.send('connection_lost', { component: 'camera', camera: { id: camId, name: c?.name || camId } });
      toast(`Kamera „${c?.name || camId}“ getrennt`);
      this.render();
    });
    this.hub.on('message', (camId, msg) => {
      if (msg.t === 'det') this.onCameraEvent({ ...msg.ev, camId });
      else if (msg.t === 'status') { const c = this.cams.get(camId); if (c) { c.fps = msg.fps; c.calibrated = msg.calibrated; c.moved = !!msg.moved; } }
      else if (msg.t === 'pong' && Number.isFinite(msg.a) && Number.isFinite(msg.b)) {
        // Uhrabgleich wie bei NTP: Kamerauhr − iPad-Uhr, Mittelwert über die letzten Messungen
        const now = Date.now();
        const rtt = now - msg.a;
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
    const name = $('#online-name').value.trim() || 'Spieler';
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
    om.on('closed', (reason) => { this.api.send('connection_lost', { component: 'online', reason }); toast(reason, 4000); $('#online-status').textContent = reason; this.mode = settings.detectOnly ? 'detect' : 'local'; this.render(); $('#chip-online').hidden = true; });
    om.on('remoteStream', (stream) => { const v = $('#remote-video'); v.srcObject = stream; v.play().catch(() => {}); });
    if (this.localCam?.stream) om.setLocalStream(this.localCam.stream);
    try {
      if (kind === 'host') { const c = await om.host(); $('#online-status').innerHTML = `Code für deinen Gegner: <b class="code">${c}</b>`; }
      else if (kind === 'join') await om.join(code);
      else await om.quickMatch(String(settings.game.startScore));
      if (kind === 'join' && !om.connected) throw new Error('Spiel nicht gefunden – Code prüfen');
    } catch (e) {
      toast(e.message || String(e.type || e), 4000);
      this.leaveOnline();
    }
  },

  onOnlineConnected(role, remoteName) {
    this.mode = 'online';
    this.myIndex = role === 'host' ? 0 : 1;
    $('#chip-online').hidden = false;
    $('#chip-online').classList.add('ok');
    $('#online-status').innerHTML = `Verbunden mit <b>${escapeHtml(remoteName)}</b> · du bist ${role === 'host' ? 'Gastgeber' : 'Gast'}`;
    speak(`Verbunden mit ${remoteName}`);
    if (role === 'host') {
      const cfg = { ...settings.game, players: [settings.myName || 'Spieler 1', remoteName] };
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
      this.game = X01Game.fromJSON(msg.game);
      this.prevTurnCount = turnsBefore;
      if (before && before.config.startScore === this.game.config.startScore) this.afterGameChange(before);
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
    $('#remote-video').srcObject = null;
    if (this.mode === 'online') {
      this.mode = settings.detectOnly ? 'detect' : 'local';
      this.newLocalGame(settings.game);
      this.afterChange();
    }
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
      case 'confirm': if (Number.isInteger(cmd.index)) this.action({ kind: 'confirm', index: cmd.index }); break;
      case 'undo': this.action({ kind: 'undo' }); break;
      case 'correct': {
        const s = parseSegment(cmd.segment);
        if (s && Number.isInteger(cmd.index)) this.action({ kind: 'correct', index: cmd.index, n: s.number, m: s.multiplier });
        break;
      }
      case 'newGame':
        if (this.mode === 'online') break;
        settings.game = { ...settings.game, ...(cmd.config || {}) };
        saveSettings();
        this.mode = 'local';
        this.newLocalGame(settings.game);
        this.prevTurnCount = 0;
        this.afterChange();
        break;
      case 'setMode':
        if (this.mode === 'online') break;
        this.mode = cmd.mode === 'detect' ? 'detect' : 'local';
        settings.detectOnly = this.mode === 'detect';
        saveSettings();
        this.afterChange();
        break;
      case 'resetReference': this.resetCameras(true); break;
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
    this.cam = new CameraNode({ camId: deviceId + '-cam', video: $('#cam-video'), onEvent: (ev) => this.onEvent(ev) });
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
    const loop = () => { if (this.cam.running) drawOverlay($('#cam-overlay'), $('#cam-video'), this.cam); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
    setInterval(() => this.link?.send({ t: 'status', fps: this.cam.fps, calibrated: !!this.cam.H, moved: this.cam.moved }), 3000);
    if (joinParam) this.connect();
  },

  async connect() {
    const code = $('#cam-code').value.trim().toUpperCase();
    if (!code) return toast('Code vom Hauptgerät eingeben');
    store.set('camJoinCode', code);
    this.link?.close();
    this.link = new CameraLink(settings, { camId: this.cam.camId, name: deviceLabel(), calibrated: !!this.cam.H });
    this.link.on('status', (text, ok) => { $('#cam-conn').textContent = text; $('#cam-conn').classList.toggle('ok', ok); });
    this.link.on('message', (msg) => {
      if (msg.t === 'cmd' && msg.cmd === 'reset') this.cam.resetReference();
      if (msg.t === 'ping') this.link.send({ t: 'pong', a: msg.a, b: Date.now() }); // Uhrabgleich
      if (msg.t === 'state') this.renderState(msg.state);
    });
    try { await this.link.connect(code); } catch (e) { toast(e.message || 'Verbindung fehlgeschlagen'); }
    if (!this.cam.running) this.startCam();
  },

  async toggleCam() {
    if (this.cam.running) {
      this.cam.stop();
      $('#btn-cam-start').textContent = 'Kamera starten';
      $('#btn-cam-calib').disabled = true;
      $('#cam-hint').hidden = false;
      keepAwake(false);
      return;
    }
    this.startCam();
  },

  async startCam() {
    try {
      const sel = $('#cam-select').value;
      await this.cam.start(sel || undefined);
      this.cam.setSensitivity(Number($('#cam-sens').value));
      const calib = loadCalib(calibKey('cam-' + (sel || 'default')));
      this.cam.setCalibration(calib?.points || null, calib?.ref || null);
      $('#btn-cam-start').textContent = 'Kamera stoppen';
      $('#btn-cam-calib').disabled = false;
      $('#cam-hint').hidden = true;
      keepAwake(true);
      this.link?.updateInfo({ calibrated: !!calib });
      fillCameraSelect($('#cam-select'), sel);
      if (!calib) toast('Bitte jetzt kalibrieren');
    } catch (e) {
      toast(e.message || 'Kamera konnte nicht gestartet werden', 4000);
    }
  },

  async calibrate() {
    const pts = await calibrate(this.cam.snapshot(), this.cam.calibration);
    if (!pts) return;
    store.set(calibKey('cam-' + ($('#cam-select').value || 'default')), { points: pts });
    this.cam.setCalibration(pts);
    this.link?.updateInfo({ calibrated: true, moved: false });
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
      <div class="rs-players">${st.players.map((q, i) => `<span class="${i === st.current ? 'active' : ''}">${escapeHtml(q.name)} <b>${q.score}</b></span>`).join('')}</div>
      <div class="rs-turn">${st.turn.darts.map((d) => d.name).join(' · ') || '–'} <b>${st.turn.score}</b></div>
      ${st.checkout ? `<div class="rs-co">${st.checkout.join(' · ')}</div>` : ''}
      ${p ? '' : ''}`;
  },
};

// ===========================================================================
// Tastenfeld & Einstellungen
// ===========================================================================
const keypad = {
  mult: 1,
  open(title, cb) {
    const dlg = $('#dlg-keypad');
    $('#keypad-title').textContent = title;
    this.title = title;
    this.cb = cb;
    this.setMult(1);
    if (!this.built) {
      const keys = $('#keys');
      for (let n = 1; n <= 20; n++) keys.appendChild(Object.assign(document.createElement('button'), { type: 'button', textContent: n, value: n }));
      for (const [label, val] of [['25', '25'], ['Bull', 'B'], ['Daneben', '0']]) {
        keys.appendChild(Object.assign(document.createElement('button'), { type: 'button', textContent: label, value: val, className: 'wide' }));
      }
      keys.onclick = (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        let s;
        if (b.value === 'B') s = seg(25, 2);
        else if (b.value === '25') s = seg(25, 1);
        else if (b.value === '0') s = seg(0, 0);
        else s = seg(Number(b.value), this.mult);
        this.cb?.(s);
        this.setMult(1);
        if (this.title.includes('korrigieren') || master.summary().turn.darts.length >= 3) dlg.close();
      };
      $$('#dlg-keypad .mult button').forEach((b) => { b.onclick = () => this.setMult(Number(b.dataset.mult)); });
      this.built = true;
    }
    dlg.showModal();
  },
  setMult(m) {
    this.mult = m;
    $$('#dlg-keypad .mult button').forEach((b) => b.classList.toggle('active', Number(b.dataset.mult) === m));
  },
};

function openSettings() {
  const f = $('#form-settings');
  f.speech.checked = settings.speech;
  f.fillMiss.checked = settings.fillMiss;
  f.sensitivity.value = settings.sensitivity;
  f.peerHost.value = settings.peerHost;
  f.peerPort.value = settings.peerPort;
  f.peerPath.value = settings.peerPath;
  const dlg = $('#dlg-settings');
  dlg.onclose = () => {
    if (dlg.returnValue !== 'ok') return;
    settings.speech = f.speech.checked;
    settings.fillMiss = f.fillMiss.checked;
    settings.sensitivity = Number(f.sensitivity.value);
    settings.peerHost = f.peerHost.value.trim();
    settings.peerPort = f.peerPort.value.trim();
    settings.peerPath = f.peerPath.value.trim();
    saveSettings();
    master.localCam?.setSensitivity(settings.sensitivity);
    toast('Gespeichert');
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

/** Prüft Aktionen des Online-Gegners, bevor der Gastgeber sie anwendet. */
function sanitizeRemoteAction(a) {
  if (!a || typeof a !== 'object') return null;
  if (!['dart', 'next', 'undo', 'correct', 'confirm', 'flag'].includes(a.kind)) return null;
  const out = { kind: a.kind };
  if (a.kind === 'dart' || a.kind === 'correct') {
    const validSeg = (a.n === 25 && (a.m === 1 || a.m === 2)) || (a.n === 0 && a.m === 0) || (Number.isInteger(a.n) && a.n >= 1 && a.n <= 20 && [1, 2, 3].includes(a.m));
    if (!validSeg) return null;
    out.n = a.n; out.m = a.m;
  }
  if (['correct', 'confirm', 'flag'].includes(a.kind)) {
    if (!Number.isInteger(a.index) || a.index < 0 || a.index > 2) return null;
    out.index = a.index;
  }
  if (a.p && Number.isFinite(a.p.x) && Number.isFinite(a.p.y)) out.p = { x: +a.p.x, y: +a.p.y };
  if (a.kind === 'dart') {
    out.src = a.src === 'camera' ? 'camera' : 'manual';
    out.u = a.u ? 1 : 0;
    if (Array.isArray(a.why)) out.why = a.why.slice(0, 4).map((x) => String(x).slice(0, 40));
    if (typeof a.rid === 'string') out.rid = a.rid.slice(0, 64);
    for (const k of ['c', 'e', 'k']) if (Number.isFinite(a[k])) out[k] = a[k];
    if (typeof a.mt === 'string') out.mt = a.mt.slice(0, 20);
  }
  if (a.kind === 'flag') out.reason = String(a.reason || 'unsicher').slice(0, 40);
  return out;
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ===========================================================================
// Start
// ===========================================================================
function boot() {
  $$('[data-go]').forEach((b) => { b.addEventListener('click', () => showView(b.dataset.go)); });
  if (!window.isSecureContext) $('#https-warning').hidden = false;
  const params = new URLSearchParams(location.search);
  const hash = location.hash.replace('#', '');
  if (params.get('join') || hash === 'camera') showView('camera');
  else if (hash === 'master') showView('master');
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

// PeerJS & QR werden mit "defer" geladen und sind beim Ausführen dieses Moduls verfügbar
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();

// für Tests/Debugging
window.dartcam = { master, camView, settings };
