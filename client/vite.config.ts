import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // The scoring functions are shared with ../server
    fs: { allow: ['..'] },
    proxy: {
      '/api': 'http://localhost:3020',
      '/ws': { target: 'ws://localhost:3020', ws: true },
    },
  },
})
