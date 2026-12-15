/**
 * Service Worker VIP Connect
 * Gère le cache, les notifications d'écran sur smartphone (Push & Locales)
 * et les rappels de départ.
 */

const CACHE_NAME = 'vip-connect-v19';

self.addEventListener('install', (event) => {
    self.skipWaiting();
    event.waitUntil(caches.open(CACHE_NAME).then((cache) =>
        cache.addAll(['/', '/style.css', '/manifest.json', '/images/vip_connect_logo.png'])
    ).catch((err) => console.warn('[SW] Cache initial incomplet :', err)));
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then((names) => Promise.all(names.filter((name) => name !== CACHE_NAME).map((name) => caches.delete(name))))
            .then(() => self.clients.claim())
    );
});

// Réseau d'abord, dernière version connue si le réseau tombe.
// Seuls les fichiers du site sont gardés : jamais l'API, les données ou les adresses avec paramètres.
self.addEventListener('fetch', (event) => {
    const url = new URL(event.request.url);
    if (event.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
    event.respondWith(
        fetch(event.request).then((response) => {
            if (response.ok && !url.search) {
                const copy = response.clone();
                event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy)));
            }
            return response;
        }).catch(async () => (await caches.match(event.request)) || Response.error())
    );
});

// Gestion des Notifications Push du Serveur
self.addEventListener('push', (event) => {
    let data = {
        title: 'VIP Connect',
        body: 'Nouvelle notification concernant votre voyage VIP Connect.',
        icon: '/images/vip_connect_logo.png',
        badge: '/images/vip_connect_logo.png',
        tag: 'vip-connect-push'
    };

    if (event.data) {
        try {
            data = Object.assign(data, event.data.json());
        } catch (e) {
            data.body = event.data.text();
        }
    }

    const options = {
        body: data.body,
        icon: data.icon || '/images/vip_connect_logo.png',
        badge: data.badge || '/images/vip_connect_logo.png',
        vibrate: [300, 100, 300, 100, 300],
        tag: data.tag || 'vip-connect-general',
        renotify: true,
        data: data.data || {},
        actions: [
            { action: 'open_ticket', title: 'Voir mon Billet' },
            { action: 'close', title: 'Fermer' }
        ]
    };

    event.waitUntil(
        self.registration.showNotification(data.title, options)
    );
});

// Clic sur la notification sur l'écran du smartphone
self.addEventListener('notificationclick', (event) => {
    event.notification.close();

    if (event.action === 'close') {
        return;
    }

    // Ouvrir ou focaliser l'application sur le téléphone
    event.waitUntil(
        clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
            for (let i = 0; i < clientList.length; i++) {
                const client = clientList[i];
                if ('focus' in client) {
                    client.postMessage({
                        type: 'NOTIFICATION_CLICKED',
                        data: event.notification.data
                    });
                    return client.focus();
                }
            }
            if (clients.openWindow) {
                return clients.openWindow('/#sec-dashboard');
            }
        })
    );
});
