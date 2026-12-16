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
          { urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/, handler: 'CacheFirst', options: { cacheName: 'fonts', expiration: { maxEntries: 20, maxAgeSeconds: 31536000 } } },
        ],
      },
    }),
  ],
})
