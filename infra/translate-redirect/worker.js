/**
 * Permanent 301 Redirect Worker for legacy hostname `translate.dimsumbrl.work`.
 *
 * - For `/sw.js`: serves a self-unregistering Service Worker so returning PWA visitors
 *   who previously cached `translate.dimsumbrl.work` automatically clear old caches,
 *   unregister the legacy SW, and navigate straight to `https://transcribe.dimsumbrl.work/`.
 * - For all other paths/queries (including `/` and `/tables-manifest.json`):
 *   responds with `301 Moved Permanently` preserving path and query string.
 */

const NEW_ORIGIN = 'https://transcribe.dimsumbrl.work';

const UNREGISTER_SW_SCRIPT = `
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => caches.delete(k)));
    await self.registration.unregister();
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of clients) {
      try {
        await client.navigate('${NEW_ORIGIN}/');
      } catch {
        // Ignore if client cannot be navigated
      }
    }
  })());
});
`.trim();

export default {
  async fetch(request) {
    const url = new URL(request.url);

    if (url.pathname === '/sw.js') {
      return new Response(UNREGISTER_SW_SCRIPT, {
        status: 200,
        headers: {
          'Content-Type': 'application/javascript; charset=utf-8',
          'Cache-Control': 'no-store, no-cache, must-revalidate',
        },
      });
    }

    const target = `${NEW_ORIGIN}${url.pathname}${url.search}`;
    return new Response(null, {
      status: 301,
      headers: {
        Location: target,
        'Cache-Control': 'public, max-age=300',
        'Access-Control-Allow-Origin': '*',
      },
    });
  },
};
