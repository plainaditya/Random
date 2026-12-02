'use strict';

const CACHE_NAME = 'nulltrace-offline-v4';
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './assets/icon.svg',
  './styles/app.css',
  './src/core/crc32.js',
  './src/core/inflate.js',
  './src/core/zip.js',
  './src/core/metadata.js',
  './src/core/heicForensics.js',
  './src/core/mediaForensics.js',
  './src/core/pdfForensics.js',
  './src/core/svgSanitizer.js',
  './src/core/zipForensics.js',
  './src/core/dlpScanner.js',
  './src/core/stegAnalyzer.js',
  './src/core/pixelForensics.js',
  './src/core/audioForensics.js',
  './src/core/cryptoVault.js',
  './src/core/smartSnap.js',
  './src/core/autoDetect.js',
  './src/core/faceDetect.js',
  './src/core/hexInspector.js',
  './src/core/geoGazetteer.js',
  './src/core/reportGenerator.js',
  './src/core/redactor.js',
  './src/core/sampleGenerator.js',
  './src/core/prefs.js',
  './src/core/workerBridge.js',
  './src/workers/forensicWorker.js',
  './src/ui/icons.js',
  './src/ui/commandPalette.js',
  './src/ui/vaultView.js',
  './src/ui/dlpView.js',
  './src/ui/cryptoModal.js',
  './src/ui/exportController.js',
  './src/ui/batchView.js',
  './src/ui/app.js',
  './src/ui/main.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(event.request))
  );
});
