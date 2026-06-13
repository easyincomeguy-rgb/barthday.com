import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { viteSingleFile } from 'vite-plugin-singlefile'

// SINGLEFILE=1 のときは、すべてを1つのHTMLに埋め込む「ダウンロードして
// ダブルクリックで使える」オフライン版を dist-single/ に出力する。
// 通常ビルド（GitHub Pages等）は base './' の dist/ を出力。
const single = process.env.SINGLEFILE === '1'

export default defineConfig({
  base: './',
  plugins: [react(), ...(single ? [viteSingleFile()] : [])],
  build: single
    ? {
        outDir: 'dist-single',
        chunkSizeWarningLimit: 4000,
        assetsInlineLimit: 100000000,
        cssCodeSplit: false,
      }
    : {
        outDir: 'dist',
        chunkSizeWarningLimit: 2000,
      },
})
