// Service Worker: App offline-fähig machen (Netzwerk zuerst, Cache als Rückfall)
const CACHE = 'dartcam-v40';
const ASSETS = [
  './', 'index.html', 'styles.css', 'manifest.webmanifest', 'icons/icon.svg',
  'js/app.js', 'js/board.js', 'js/boardview.js', 'js/calibration.js', 'js/calibrefine.js', 'js/lens.js', 'js/camera.js', 'js/detector.js', 'js/localcams.js', 'js/keypad.js', 'js/turnchange.js', 'js/scrollanchor.js', 'js/camregistry.js', 'js/camcenter.js', 'js/zugang.js',
  'js/fusion.js', 'js/game.js', 'js/homography.js', 'js/net.js', 'js/api.js', 'js/measure.js', 'js/speech.js', 'js/commit.js', 'js/bot.js', 'js/bulloff.js', 'js/players.js', 'js/average.js', 'js/atc.js', 'js/training.js', 'js/progress.js', 'js/cricket.js', 'js/heatmap.js', 'js/backup.js', 'js/setupcheck.js', 'js/placement.js', 'js/integration/config.js', 'js/integration/retry.js', 'js/integration/log.js', 'js/integration/turn.js', 'js/integration/adapter.js', 'js/integration/api-adapter.js', 'js/integration/companion.js', 'js/integration/manager.js', 'js/integration/ui.js', 'js/videowall.js', 'js/videosync.js',
  'js/bt/strings.js', 'js/bt/gopro.js', 'js/bt/standard.js', 'js/bt/backends.js', 'js/bt/manager.js', 'js/bt/hid.js', 'js/bt/ui.js',
  'vendor/peerjs.min.js', 'vendor/qrcode-generator.js',
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/_zugang/')) return; // Zugangsverwaltung nie zwischenspeichern
  e.respondWith(
    fetch(e.request).then((res) => {
      // Zugangsschutz meldet „Gerät nicht (mehr) freigegeben“ → Offline-Kopie der App von diesem Gerät entfernen
      if (res.headers.get('x-dartkamm-zugang') === 'gesperrt') {
        caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k)))).then(() => self.registration.unregister()).catch(() => {});
        return res;
      }
      // nur erfolgreiche Antworten für offline merken (keine 404-/Fehlerseiten)
      // (Speicher voll o. Ä. darf die Antwort nicht stören; waitUntil: erst fertig speichern, dann schlafen legen)
      if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {})); }
      return res;
    // nur die eigene Kopie: gleich nach einem Update liegt kurz noch die alte daneben, und alte und neue Dateien passen nicht zusammen
    }).catch(() => caches.open(CACHE).then((c) => c.match(e.request, { ignoreSearch: true }))),
  );
});
