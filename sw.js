/* =========================================================================
   Legacy service worker (web build only). Lets the game run offline and
   install from Safari or Chrome as a Home Screen app.

   scripts/build-web.js writes precache.js beside this file: the build id
   and every file of the build. Installing a new build caches all of it
   first, then drops the old cache. Without precache.js (src/ served
   directly) files are cached as they are fetched.

   Safari plays music with Range requests, which a cache cannot answer
   directly, so those are sliced out of the cached whole file.
   ========================================================================= */
self.LEGACY_BUILD = 'dev'; self.LEGACY_PRECACHE = null;
try { importScripts('precache.js'); } catch (e) {}
const CACHE = 'legacy-' + self.LEGACY_BUILD;

self.addEventListener('install', e => {
    e.waitUntil((async () => {
        if (self.LEGACY_PRECACHE) { const c = await caches.open(CACHE); await c.addAll(self.LEGACY_PRECACHE); }
        await self.skipWaiting();
    })());
});
self.addEventListener('activate', e => {
    e.waitUntil((async () => {
        for (const k of await caches.keys()) if (k.startsWith('legacy-') && k !== CACHE) await caches.delete(k);
        await self.clients.claim();
    })());
});

async function rangeFrom(cached, range) {
    const buf = await cached.arrayBuffer(), size = buf.byteLength;
    const m = /bytes=(\d*)-(\d*)/.exec(range || '');
    let start = m && m[1] ? +m[1] : 0, end = m && m[2] ? +m[2] : size - 1;
    if (m && !m[1] && m[2]) { start = Math.max(0, size - +m[2]); end = size - 1; }   // suffix range: the last N bytes
    end = Math.min(end, size - 1);
    if (start >= size || start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    return new Response(buf.slice(start, end + 1), { status: 206, headers: {
        'Content-Type': cached.headers.get('Content-Type') || 'audio/mpeg',
        'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1), 'Accept-Ranges': 'bytes' } });
}

self.addEventListener('fetch', e => {
    const req = e.request, url = new URL(req.url);
    if (req.method !== 'GET' || url.origin !== self.location.origin) return;
    e.respondWith((async () => {
        const cache = await caches.open(CACHE);
        const key = req.mode === 'navigate' ? new URL('index.html', self.registration.scope).href : url.origin + url.pathname;
        const cached = await cache.match(key);
        const range = req.headers.get('range');
        if (cached) return range ? rangeFrom(cached, range) : cached;
        if (range) return fetch(req);   // not cached yet: let the network answer the range
        try {
            const res = await fetch(req);
            if (res.ok && res.type === 'basic') cache.put(key, res.clone());
            return res;
        } catch (err) {
            const fallback = req.mode === 'navigate' && await cache.match(new URL('index.html', self.registration.scope).href);
            if (fallback) return fallback;
            throw err;
        }
    })());
});
