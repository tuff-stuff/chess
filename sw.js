// Service worker: makes the browser ask the server for a newer copy of the site's own files on
// every load (a quick "not changed" when nothing changed), so after an update a page never mixes
// new files with old saved ones. With no connection it falls back to the saved copy.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return; // Firebase, CDNs: untouched
  // A page load can't be copied with new options, so it is fetched again by its address.
  const get = cache => (r.mode === 'navigate' ? fetch(r.url, { cache }) : fetch(r, { cache }));
  e.respondWith(get('no-cache').catch(() => get('force-cache'))); // offline: any saved copy, however old
});
