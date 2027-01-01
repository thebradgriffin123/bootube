import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: '/',
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      manifestFilename: 'manifest.json',
      includeAssets: [
        'favicon.svg',
        'ic_boo_on.svg',
        'ic_boo_off.svg',
        'logo-bootube-haunted.svg',
        'apple-touch-icon.png',
        'icon-192.png',
        'icon-512.png',
        'icon-maskable-512.png',
      ],
      workbox: {
        globPatterns: ['**/*.{js,css,ico,png,svg,json,woff2}'],
        navigateFallback: undefined,
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        runtimeCaching: [
          {
            urlPattern: ({ request }) => request.mode === 'navigate',
            handler: 'NetworkFirst',
            options: {
              cacheName: 'bootube-theater-pages',
              networkTimeoutSeconds: 2,
              expiration: {
                maxEntries: 5,
              },
            },
          },
        ],
      },
      manifest: {
        id: '/',
        name: 'BooTube Theater',
        short_name: 'BooTube',
        description: 'Client-side theater dialogue sync and speech-shaped pink noise profanity masking for ANC earbuds.',
        display: 'standalone',
        orientation: 'any',
        background_color: '#0a1114',
        theme_color: '#0a1114',
        start_url: '/',
        scope: '/',
        categories: ['entertainment', 'utilities'],
        icons: [
          {
            src: '/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
    }),
  ],
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:3000',
    },
  },
  build: {
    outDir: 'dist',
    target: 'es2022',
  },
});
