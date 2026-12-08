// Offline-Unterstützung: eigene Dateien zuerst aus dem Netz (damit Aktualisierungen
// sofort ankommen), ohne Netz aus dem Zwischenspeicher. Bibliotheken vom CDN tragen
// ihre Version in der Adresse und kommen deshalb zuerst aus dem Zwischenspeicher.
const NAME = 'lernkarten-v1';
const GRUNDGERUEST = ['./', 'index.html', 'css/app.css', 'js/app.js', 'js/planer.js', 'js/speicher.js', 'js/import.js', 'js/darstellung.js', 'icon.svg', 'manifest.webmanifest', 'decks/index.json'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(NAME).then((c) => c.addAll(GRUNDGERUEST)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((namen) => Promise.all(namen.filter((n) => n !== NAME).map((n) => caches.delete(n))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const anfrage = e.request;
  if (anfrage.method !== 'GET') return;
  const eigen = new URL(anfrage.url).origin === location.origin;
  const merke = (antwort) => {
    if (antwort.ok || antwort.type === 'opaque') {
      const kopie = antwort.clone();
      caches.open(NAME).then((c) => c.put(anfrage, kopie));
    }
    return antwort;
  };
  if (eigen) {
    e.respondWith(fetch(anfrage).then(merke).catch(() => caches.match(anfrage, { ignoreSearch: true }).then((r) => r || caches.match('index.html'))));
  } else {
    e.respondWith(caches.match(anfrage).then((r) => r || fetch(anfrage).then(merke)));
  }
});
