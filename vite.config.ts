import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  // GitHub Pages: BASE=/ for a custom domain, /nuronchat/ for the github.io address.
  base: process.env.BASE || '/',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'icons/apple-touch-icon.png'],
      manifest: {
        id: './',
        start_url: './',
        scope: './',
        name: 'Nuronchat',
        short_name: 'Nuronchat',
        description: 'Fast, simple messaging for everyone.',
        theme_color: '#0B1220',
        background_color: '#0B1220',
        display: 'standalone',
        orientation: 'portrait',
        categories: ['social', 'communication'],
        lang: 'en',
        screenshots: [
          { src: 'shots/list.png', sizes: '390x844', type: 'image/png', form_factor: 'narrow', label: 'Chats' },
          { src: 'shots/chat.png', sizes: '390x844', type: 'image/png', form_factor: 'narrow', label: 'A conversation' },
          { src: 'shots/desktop.png', sizes: '1280x800', type: 'image/png', form_factor: 'wide', label: 'Nuronchat on a computer' },
        ],
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        globIgnores: ['push-sw.js'],
        importScripts: ['push-sw.js'],
        navigateFallbackDenylist: [/^\/auth\//],
        runtimeCaching: [
          // Chat photos, video previews and profile pictures: keep a copy on the device. The signed link's token
          // changes, so the cache key is the file path alone. Videos are not cached (large, and played in ranges).
          {
            urlPattern: ({ url }) => url.pathname.includes('/storage/v1/object/') && !url.pathname.includes('/once/') && /\.(jpe?g|png|webp|gif)$/i.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'media',
              expiration: { maxEntries: 600, maxAgeSeconds: 60 * 86400, purgeOnQuotaError: true },
              cacheableResponse: { statuses: [200] },
              plugins: [{
                // <img> asks in no-cors mode; ask in cors mode instead so the answer is readable and cacheable.
                requestWillFetch: async ({ request }) => new Request(request.url, { mode: 'cors', credentials: 'omit' }),
                cacheKeyWillBeUsed: async ({ request }) => request.url.split('?')[0].replace('/object/sign/', '/object/'),
              }],
            },
          },
        ],
      },
    }),
  ],
})
