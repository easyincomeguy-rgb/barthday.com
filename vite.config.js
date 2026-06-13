import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// base './' so the built site works whether it's served from a domain root
// (barthday.com) or a sub-path (GitHub Pages project page).
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    outDir: 'dist',
    chunkSizeWarningLimit: 2000,
  },
})
