const CACHE_NAME = 'f7-v8-winning-score-results';
const ASSETS = [
    './',
    './index.html',
    './style.css',
    './app.js',
    './scoring.mjs',
    './manifest.json',
    './icon-192.webp',
    './icon-512.webp'
];

self.addEventListener('install', e => {
    e.waitUntil(
        caches.open(CACHE_NAME).then(c => c.addAll(ASSETS))
    );
});

// Necessary for installability
self.addEventListener('fetch', e => {
    e.respondWith(
        caches.match(e.request).then(res => res || fetch(e.request))
    );
});

self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key)))).then(() => self.clients.claim())); });
