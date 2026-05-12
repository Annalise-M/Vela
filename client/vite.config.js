import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/ping': 'http://localhost:3003',
      '/auth': 'http://localhost:3003',
      '/shop': 'http://localhost:3003',
      '/health': 'http://localhost:3003',
      '/upload': 'http://localhost:3003',
      '/brief': 'http://localhost:3003',
      '/tracking': 'http://localhost:3003',
      '/settings': 'http://localhost:3003',
    },
  },
})
