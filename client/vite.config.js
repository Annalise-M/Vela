import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/ping': 'http://localhost:3003',
      '/auth': 'http://localhost:3003',
      '/health': 'http://localhost:3003',
      '/upload': 'http://localhost:3003',
      '/brief': 'http://localhost:3003',
      '/tracking/overview': 'http://localhost:3003',
      '/tracking/experiment': 'http://localhost:3003',
      '/tracking/memory': 'http://localhost:3003',
      '/settings': {
        target: 'http://localhost:3003',
        bypass(req) {
          // Only proxy fetch/XHR requests, not browser navigation
          if (req.headers.accept?.includes('text/html')) return req.url;
        },
      },
    },
  },
})
