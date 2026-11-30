import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(({ mode }) => ({
  base: './',
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 1600,
    rollupOptions: {
      output: {
        manualChunks: {
          maplibre: ['maplibre-gl'],
          charts: ['uplot'],
          vendor: ['dexie', 'i18next', 'fflate', 'exifr']
        }
      }
    }
  },
  worker: { format: 'es' },
  plugins: mode === 'app' ? [] : [
    VitePWA({
      registerType: 'prompt',
      // updates.ts owns registration so reloads can respect recording/overlay locks.
      injectRegister: false,
      includeAssets: ['icons/*.svg', 'icons/*.png'],
      manifest: {
        name: 'RoamEtch',
        short_name: 'RoamEtch',
        description: 'Offline-first GPS recorder for road trips, hiking, cycling and travel',
        theme_color: '#000000',
        background_color: '#000000',
        display: 'standalone',
        orientation: 'portrait',
        start_url: './',
        scope: './',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ]
      },
      workbox: {
        skipWaiting: false,
        clientsClaim: false,
        cleanupOutdatedCaches: true,
        directoryIndex: null,
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,mp4}'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        navigateFallback: null,
        runtimeCaching: [
          {
            // A cache-only navigation route keeps an old app shell alive indefinitely.
            urlPattern: ({ request, sameOrigin }) => sameOrigin && request.mode === 'navigate',
            handler: async ({ request }: { request: Request }) => {
              const cache = await caches.open('navigation-shell');
              const controller = new AbortController();
              const timer = setTimeout(() => controller.abort(), 4000);
              try {
                const response = await fetch(request, { signal: controller.signal });
                if (response.ok) {
                  try { await cache.put(request, response.clone()); } catch { /* keep the fresh response if storage is full */ }
                }
                return response;
              } catch {
                return await cache.match(request, { ignoreSearch: true })
                  || await caches.match(new URL('./index.html', self.location.href).href, { ignoreSearch: true })
                  || Response.error();
              } finally {
                clearTimeout(timer);
              }
            }
          },
          {
            urlPattern: /^https:\/\/(tile\.openstreetmap\.org|.*\.tile\.openstreetmap\.org)\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'tiles-osm',
              expiration: { maxEntries: 500, maxAgeSeconds: 30 * 24 * 3600, purgeOnQuotaError: true }
            }
          },
          {
            urlPattern: /^https:\/\/(?:(?:webrd|webst|wprd)0\d\.is\.autonavi\.com)\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'tiles-amap',
              expiration: { maxEntries: 500, maxAgeSeconds: 30 * 24 * 3600, purgeOnQuotaError: true }
            }
          },
          {
            urlPattern: /^https:\/\/t\d\.tianditu\.gov\.cn\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'tiles-tianditu',
              expiration: { maxEntries: 500, maxAgeSeconds: 30 * 24 * 3600, purgeOnQuotaError: true }
            }
          },
          {
            urlPattern: /^https:\/\/(server\.arcgisonline\.com|.*\.opentopomap\.org)\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'tiles-global-extra',
              expiration: { maxEntries: 300, maxAgeSeconds: 30 * 24 * 3600, purgeOnQuotaError: true }
            }
          },
          {
            urlPattern: /^https:\/\/api\.open-meteo\.com\/.*/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'api-elevation',
              networkTimeoutSeconds: 5,
              expiration: { maxEntries: 200, maxAgeSeconds: 7 * 24 * 3600, purgeOnQuotaError: true }
            }
          }
        ]
      }
    })
  ]
}));