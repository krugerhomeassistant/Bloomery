import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'Bloomery',
        short_name: 'Bloomery',
        description: 'Private, self-hosted period & cycle tracker',
        theme_color: '#FF4A7D',
        background_color: '#FFF7F9',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
      },
      workbox: { navigateFallbackDenylist: [/^\/api/], runtimeCaching: [], importScripts: ['push-sw.js'] },
    }),
  ],
  server: { fs: { allow: ['.', '../backend/app/locales/languages.json'] }, proxy: { '/api': 'http://localhost:8000' } },
})
