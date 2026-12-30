/**
 * Temporary 302 Redirect Worker for `beta.transcribe.dimsumbrl.work`.
 *
 * Deployed whenever no active beta test is running so visitors using old Beta bookmarks
 * or installed Beta PWA shortcuts are seamlessly directed to the stable production app
 * (`https://transcribe.dimsumbrl.work`), while preserving the ability to reopen the beta
 * channel later without browsers caching a permanent 301 redirect.
 *
 * - For `/sw.js`: serves a self-unregistering Service Worker so returning Beta PWA
 *   visitors automatically purge old Beta caches, unregister the Beta SW, and navigate
 *   straight to `https://transcribe.dimsumbrl.work/`.
 * - For all other paths/queries: responds with `302 Found` (`Cache-Control: no-store`)
 *   preserving path and query string.
 */

const PROD_ORIGIN = 'https://transcribe.dimsumbrl.work';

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
        await client.navigate('${PROD_ORIGIN}/');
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

    const target = `${PROD_ORIGIN}${url.pathname}${url.search}`;
    return new Response(null, {
      status: 302,
      headers: {
        Location: target,
        'Cache-Control': 'no-store, no-cache, must-revalidate',
        'Access-Control-Allow-Origin': '*',
      },
    });
  },
};
