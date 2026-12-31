/**
 * ParallelOS Service Worker
 * Cache-first for static assets, network-first with offline fallback for navigations.
 */

const CACHE_NAME = 'parallelos-shell-v2';
const CORE_ASSETS = [
    './',
    './index.html',
    './manifest.json',
    './styles/global.css',
    './styles/boot.css',
    './system/config.js',
    './boot/boot.js'
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)).then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(keys.filter((k) => k.startsWith('parallelos-shell-') && k !== CACHE_NAME).map((k) => caches.delete(k)))
        ).then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;

    const url = new URL(req.url);
    if (url.origin !== self.location.origin) return;

    // 启动脚本和 ES 模块优先从网络获取，避免部署后一直使用旧代码。
    if (req.destination === 'script' || url.pathname.endsWith('.js')) {
        event.respondWith((async () => {
            const cache = await caches.open(CACHE_NAME);
            try {
                const response = await fetch(req, { cache: 'no-cache' });
                const type = response.headers.get('content-type') || '';
                if (response.ok && /javascript|ecmascript/i.test(type)) {
                    await cache.put(req, response.clone()).catch(() => {});
                }
                return response;
            } catch (error) {
                const cached = await cache.match(req);
                if (cached) return cached;
                throw error;
            }
        })());
        return;
    }

    if (req.mode === 'navigate') {
        event.respondWith(
            fetch(req)
                .then((res) => {
                    const copy = res.clone();
                    caches.open(CACHE_NAME).then((c) => c.put(req, copy));
                    return res;
                })
                .catch(() => caches.match('./index.html'))
        );
        return;
    }

    event.respondWith(
        caches.match(req).then((cached) => {
            if (cached) return cached;
            return fetch(req).then((res) => {
                if (res && res.status === 200) {
                    const copy = res.clone();
                    caches.open(CACHE_NAME).then((c) => c.put(req, copy));
                }
                return res;
            });
        })
    );
});
