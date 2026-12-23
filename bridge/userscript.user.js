// ==UserScript==
// @name         DartKamm → Web-Dart-App
// @namespace    dartcam
// @version      1.3
// @description  Trägt die von DartKamm erkannten Aufnahmen in das Score-Eingabefeld EIGENER Web-Seiten ein.
// @match        http://localhost/*
// @match        http://127.0.0.1/*
// @exclude      *://*dartcounter.net/*
// @exclude      *://*dartsscorer.app/*
// @exclude      *://*dartsscorer180.live/*
// @grant        none
// ==/UserScript==
//
// Funktionsweise: verbindet sich mit der DartKamm-Bridge (WebSocket) und tippt nach jeder
// abgeschlossenen Aufnahme die Punktzahl in das Eingabefeld und bestätigt mit Enter.
//
// Anpassen: @match um die eigene Seite ergänzen (Standard: nur localhost) und INPUT_SELECTOR auf das
// Score-Eingabefeld setzen (Rechtsklick → Untersuchen).
//
// Rückmeldung an DartKamm: Nach dem Eintragen meldet das Skript „entered“ (eingetragen). Es kann NICHT
// prüfen, ob die Seite den Wert wirklich angenommen hat – DartKamm zeigt deshalb „Eingetragen – Ziel-App
// bestätigt nicht“ und nie „erfolgreich“.
//
// WICHTIG: Nur auf eigenen Seiten oder auf Seiten verwenden, deren Nutzungsbedingungen
// automatisierte Eingaben erlauben. Dies ist KEINE offizielle Integration irgendeiner Dart-App.
// Für DartCounter und Darts Scorer 180 wurde keine offizielle Schnittstelle gefunden
// (siehe docs/MACHBARKEIT.md) – dort bitte nicht verwenden.

(function () {
  'use strict';

  // Seiten ohne Erlaubnis für automatische Eingaben – hier nie etwas tun (zusätzlich zu @exclude)
  const BLOCKED = [/dartcounter\.net$/i, /dartsscorer\.app$/i, /dartsscorer180\.live$/i];
  if (BLOCKED.some((re) => re.test(location.hostname))) return;

  const BRIDGE_URL = 'ws://localhost:8787/ws?role=client'; // ggf. &token=…
  const INPUT_SELECTOR = 'input[type="number"], input[type="tel"], input[name*="score" i]';
  const MODE = 'turn'; // 'turn' = Summe der Aufnahme eintragen, 'dart' = jeden Dart einzeln (Segmentname)
  const SUBMIT_WITH_ENTER = true;

  let ws;
  const badge = document.createElement('div');
  badge.style.cssText = 'position:fixed;right:8px;bottom:8px;z-index:2147483647;padding:4px 10px;border-radius:12px;font:12px system-ui;background:#333;color:#fff;opacity:.85';
  badge.textContent = 'DartKamm: …';
  document.documentElement.appendChild(badge);

  function setValue(input, value) {
    const proto = Object.getPrototypeOf(input);
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    input.focus();
    if (setter) setter.call(input, String(value)); else input.value = String(value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    if (SUBMIT_WITH_ENTER) {
      for (const type of ['keydown', 'keypress', 'keyup']) {
        input.dispatchEvent(new KeyboardEvent(type, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
      }
      input.form?.requestSubmit?.();
    }
  }

  function enter(value, msg) {
    const input = document.querySelector(INPUT_SELECTOR);
    if (!input) {
      badge.textContent = 'DartKamm: Eingabefeld nicht gefunden';
      ack(msg, 'rejected', 'Eingabefeld nicht gefunden');
      return;
    }
    remember(msg.eventId); // erst jetzt: Eine abgelehnte Aufnahme darf beim nächsten Versuch noch eingetragen werden
    setValue(input, value);
    badge.textContent = `DartKamm: ${value} eingetragen`;
    ack(msg, 'entered');
  }

  // Rückmeldung an DartKamm (über die Bridge). Doppelte Ereignisse (gleiche eventId) nur einmal eintragen.
  // Gemerkt wird auch über ein Neuladen der Seite hinweg (manche Seiten laden nach dem Absenden neu).
  const DONE_KEY = 'dartkamm-eingetragen';
  const done = new Set((() => { try { return JSON.parse(sessionStorage.getItem(DONE_KEY)) || []; } catch { return []; } })());
  function remember(id) {
    if (!id) return;
    done.add(id);
    try { sessionStorage.setItem(DONE_KEY, JSON.stringify([...done].slice(-200))); } catch { /* gesperrter Speicher */ }
  }
  function ack(msg, status, reason) {
    if (ws?.readyState === 1 && msg?.eventId) ws.send(JSON.stringify({ cmd: 'ack', eventId: msg.eventId, matchId: msg.matchId, status, reason }));
  }

  function connect() {
    ws = new WebSocket(BRIDGE_URL);
    ws.onopen = () => { badge.textContent = 'DartKamm: verbunden'; badge.style.background = '#1e8f4e'; };
    ws.onclose = () => { badge.textContent = 'DartKamm: getrennt'; badge.style.background = '#a33'; setTimeout(connect, 3000); };
    ws.onmessage = (e) => {
      let msg;
      try { msg = JSON.parse(e.data); } catch { return; }
      // Nur bestätigte Werte eintragen (unsichere Darts werden erst nach Prüfung bestätigt)
      if (msg.eventId && done.has(msg.eventId)) { ack(msg, 'entered'); return; } // Wiederholung: nicht doppelt eintragen
      if (MODE === 'turn' && msg.type === 'turn_completed') {
        if (!msg.payload.corrected) enter(msg.payload.bust ? 0 : msg.payload.score, msg);
        else { // schon eingetragen, der neue Wert ersetzt ihn nicht von selbst
          badge.textContent = `DartKamm: Korrektur auf ${msg.payload.bust ? 0 : msg.payload.score} – bitte von Hand ändern`;
          ack(msg, 'rejected', 'Korrektur bitte in der Ziel-App von Hand ändern');
        }
      }
      if (MODE === 'turn' && msg.type === 'turn_revoked') { // eingetragene Aufnahme wieder entfernen kann das Skript nicht
        badge.textContent = `DartKamm: ${msg.payload.bust ? 0 : msg.payload.score} zurückgenommen – bitte von Hand entfernen`;
        ack(msg, 'rejected', 'Rücknahme bitte in der Ziel-App von Hand');
      }
      if (MODE === 'dart' && msg.type === 'dart_confirmed') enter(msg.payload.segment.name, msg);
    };
  }
  connect();
})();
