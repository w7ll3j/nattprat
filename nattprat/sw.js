// Service worker: ett litet program som webbläsaren kör vid sidan av sidan.
// Det enda den gör är att spara appens egna filer, så att Nattprat startar utan internet.
// Byt siffran i VERSION när du har ändrat någon fil, annars visas den gamla versionen.

const VERSION = 'nattprat-2';
const FILER = [
  './', 'index.html', 'stil.css', 'manifest.webmanifest', 'typsnitt/familjen-grotesk.woff2',
  'ikoner/ikon-180.png', 'ikoner/ikon-192.png', 'ikoner/ikon-512.png',
  'js/app.js', 'js/dom.js', 'js/natt.js', 'js/morgon.js', 'js/lager.js', 'js/mikrofon.js',
  'js/ljudarbetare.js', 'js/nattvakt.js', 'js/ljudkod.js', 'js/rost.js', 'js/rost-vikter.js',
];

self.addEventListener('install', (h) => {
  // cache: 'reload' hämtar färska filer från servern i stället för webbläsarens gamla kopior.
  h.waitUntil(caches.open(VERSION)
    .then((c) => c.addAll(FILER.map((f) => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (h) => {
  h.waitUntil(caches.keys()
    .then((namn) => Promise.all(namn.filter((n) => n.startsWith('nattprat-') && n !== VERSION).map((n) => caches.delete(n))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (h) => {
  if (h.request.method !== 'GET' || new URL(h.request.url).origin !== location.origin) return;
  h.respondWith(caches.open(VERSION)
    .then((c) => c.match(h.request, { ignoreSearch: true }))
    .then((svar) => svar ?? fetch(h.request)));
});
