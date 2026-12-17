import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [react(), tailwindcss(), VitePWA({
    registerType: 'prompt',
    includeAssets: ['icons/*.png', 'icons/*.svg'],
    manifest: { id: '/', name: 'Forma', short_name: 'Forma', start_url: '/', scope: '/', display: 'standalone', background_color: '#f6f5f2', theme_color: '#f6f5f2', icons: [
      { src: '/icons/forma-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/forma-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
    ] },
    workbox: { clientsClaim: true, globPatterns: ['**/*.{js,css,html,woff,woff2,ttf}', 'licenses/*.txt', 'docs/*.txt'], maximumFileSizeToCacheInBytes: 4 * 1024 * 1024 },
  })],
  // Evidence and downloaded browser binaries are not application source.
  server: { watch: { ignored: ['**/artifacts/**', '**/test-results/**', '**/playwright-report/**'] } },
  build: { manifest: true },
  test: { include: ['src/**/*.test.ts'], environment: 'node' },
})
