import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')

  // Where the Agency Laravel backend (`php artisan serve`) is listening in dev.
  // Use 127.0.0.1 (not localhost) so the proxy hits IPv4 directly — on Windows
  // `localhost` can resolve to IPv6 ::1 first, which artisan serve doesn't bind,
  // giving a 502. Override per-machine with VITE_API_PROXY in a local .env.
  const apiTarget = env.VITE_API_PROXY || 'http://127.0.0.1:8000'

  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    server: {
      // Agency dev SPA port (backend proxied via /api → apiTarget above).
      port: 5177,
      proxy: {
        '/api': {
          target: apiTarget,
          changeOrigin: true,
        },
      },
    },
  }
})
