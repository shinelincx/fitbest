import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'

// 部署基路径：https://cloud.thinkfiter.com/fit-best/（统一服务静态托管）
const SAAS_BASE = '/fit-best/'

export default defineConfig({
  base: SAAS_BASE,
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    fs: { allow: [
      __dirname,
      path.resolve(__dirname, '../fit-best-trainer/src/openfit/upstream/frontend/src/lib/exercises-data.js'),
      path.resolve(__dirname, '../fit-best-trainer/src/openfit/upstream/frontend/src/exercise-names/zh.js'),
      path.resolve(__dirname, '../fitbest-server/src/main/resources/platform-training-builtin.json'),
    ] },
    proxy: {
      '/fit-best/api': {
        target: process.env.VITE_API_TARGET || 'http://localhost:3000',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/fit-best\/api/, '/api'),
      },
      '/api': {
        target: process.env.VITE_API_TARGET || 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
})
