// Cross-origin isolation on GitHub Pages, which cannot send custom headers.
// Registered only by the pages with StackBlitz embeds, with the page itself as
// scope (see isolationScript in lib/sync.mjs): it adds to their HTML
// the same headers that `astro dev` sends (index.js).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
  if (e.request.mode !== 'navigate') return;
  e.respondWith(
    fetch(e.request).then((res) => {
      if (res.status === 0) return res;
      const headers = new Headers(res.headers);
      headers.set('Cross-Origin-Opener-Policy', 'same-origin');
      // `credentialless` (not `require-corp`) keeps CDN scripts and images loading
      headers.set('Cross-Origin-Embedder-Policy', 'credentialless');
      return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
    }),
  );
});
