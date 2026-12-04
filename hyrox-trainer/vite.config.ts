import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv, searchForWorkspaceRoot } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const isHD = env.VITE_BUILD === 'hd'
  return {
  base: './',
  resolve: { dedupe: ['react', 'react-dom'] },
  server: {
    proxy: {
      '/fit-best/api/v1/machine-navigation': {
        target: 'https://cloud.thinkfiter.com',
        changeOrigin: true,
      },
    },
    fs: {
      allow: [fileURLToPath(new URL('../fit-best-trainer/src/components/TrainingStepButton.tsx', import.meta.url)), searchForWorkspaceRoot(process.cwd()), fileURLToPath(new URL('../race-trainer-shared', import.meta.url)), fileURLToPath(new URL('../fit-best-trainer/src/ble', import.meta.url)), fileURLToPath(new URL('../fit-best-trainer/src/platform/ble', import.meta.url)), fileURLToPath(new URL('../fit-best-trainer/src/api/machineNavigationRules.ts', import.meta.url))],
    },
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'icons/*.png'],
      manifest: {
        name: isHD ? 'HYROX HD 训练' : 'HYROX 训练',
        short_name: isHD ? 'HYROX HD' : 'HYROX',
        description: 'HYROX 室内体能赛专项训练 App',
        theme_color: '#0a0a0b',
        background_color: '#0a0a0b',
        display: 'standalone',
        orientation: isHD ? 'landscape' : 'portrait',
        start_url: './',
        icons: [
          {
            src: 'icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: 'icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: 'icons/icon-512-maskable.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
        navigateFallback: null,
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            urlPattern: ({ request }: { request: Request }) => request.mode === 'navigate',
            handler: 'NetworkFirst',
            options: {
              cacheName: 'hyrox-pages',
              networkTimeoutSeconds: 3,
              expiration: { maxEntries: 8, maxAgeSeconds: 86400 },
            },
          },
        ],
      },
    }),
  ],
  }
})
