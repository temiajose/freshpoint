import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.js',
      injectManifest: {
        // Precache the app shell only; lazy routes and images are cached on use.
        globPatterns: [
          'index.html',
          'assets/index-*.js',
          'assets/vendor-*.js',
          'assets/rolldown-runtime-*.js',
          'assets/index-*.css',
        ],
      },
      registerType: 'autoUpdate',
      includeAssets: ['favicon.png', 'icons/icon-192.png'],
      manifest: {
        name: 'FreshPoint — Your Everyday Fresh Market',
        short_name: 'FreshPoint',
        description:
          'Fresh vegetables, fruits, grains and everyday food essentials. Easy ordering and doorstep delivery in Juba, South Sudan.',
        theme_color: '#166534',
        background_color: '#ffffff',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/login',
        scope: '/',
        categories: ['shopping', 'food', 'lifestyle'],
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: '/icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
    }),
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return
          // Supabase is loaded on demand; forcing it into the vendor chunk
          // would put it back on the landing page's critical path.
          if (id.includes('@supabase')) return
          return 'vendor'
        },
      },
    },
  },
})
