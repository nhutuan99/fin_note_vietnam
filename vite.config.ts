import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath, URL } from 'node:url'

export default defineConfig(({ mode }) => ({
  base: '/',
  plugins: [
    vue(),
    tailwindcss()
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url))
    }
  },
  build: {
    // Production optimizations
    target: 'es2020',
    rollupOptions: {
      output: {
        manualChunks: {
          'vue-vendor': ['vue', 'vue-router', 'pinia'],
          'markdown': ['marked', 'dompurify'],
          'chart': ['chart.js', 'vue-chartjs'],
          'i18n': ['vue-i18n'],
          // Editor vendor: TipTap + the syntax-highlighting stack are big and only needed on the note
          // editor route — keeping them in their own chunk lets the browser cache them across deploys
          'editor-vendor': ['@tiptap/vue-3', '@tiptap/starter-kit', 'lowlight', 'highlight.js']
        }
      }
    }
  },
  server: {
    port: 3000,
    proxy: {
      '/api': {
        target: 'http://localhost:8787',
        changeOrigin: true
      }
    }
  }
}))
