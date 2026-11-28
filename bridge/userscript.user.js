// ==UserScript==
// @name         DartKamm → Web-Dart-App
// @namespace    dartcam
// @version      1.0
// @description  Trägt die von DartKamm erkannten Aufnahmen automatisch in das Score-Eingabefeld einer Web-Dart-App ein.
// @match        *://*/*
// @grant        none
// ==/UserScript==
//
// Funktionsweise: verbindet sich mit der DartKamm-Bridge (WebSocket) und tippt nach jeder
// abgeschlossenen Aufnahme die Punktzahl in das Eingabefeld und bestätigt mit Enter.
//
// Anpassen: @match auf die gewünschte Seite einschränken und INPUT_SELECTOR auf das
// Score-Eingabefeld der jeweiligen Web-App setzen (Rechtsklick → Untersuchen).
//
// WICHTIG: Nur auf eigenen Seiten oder auf Seiten verwenden, deren Nutzungsbedingungen
// automatisierte Eingaben erlauben. Dies ist KEINE offizielle Integration irgendeiner Dart-App.
// Für DartCounter und Darts Scorer 180 wurde keine offizielle Schnittstelle gefunden
// (siehe docs/MACHBARKEIT.md) – dort bitte nicht verwenden.

(function () {
  'use strict';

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

  function enter(value) {
    const input = document.querySelector(INPUT_SELECTOR);
    if (!input) { badge.textContent = 'DartKamm: Eingabefeld nicht gefunden'; return; }
    setValue(input, value);
    badge.textContent = `DartKamm: ${value} eingetragen`;
  }

  function connect() {
    ws = new WebSocket(BRIDGE_URL);
    ws.onopen = () => { badge.textContent = 'DartKamm: verbunden'; badge.style.background = '#1e8f4e'; };
    ws.onclose = () => { badge.textContent = 'DartKamm: getrennt'; badge.style.background = '#a33'; setTimeout(connect, 3000); };
    ws.onmessage = (e) => {
      let msg;
      try { msg = JSON.parse(e.data); } catch { return; }
      // Nur bestätigte Werte eintragen (unsichere Darts werden erst nach Prüfung bestätigt)
      if (MODE === 'turn' && msg.type === 'turn_completed' && !msg.payload.corrected) enter(msg.payload.bust ? 0 : msg.payload.score);
      if (MODE === 'dart' && msg.type === 'dart_confirmed') enter(msg.payload.segment.name);
    };
  }
  connect();
})();
