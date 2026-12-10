import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'RoadWatch',
        short_name: 'RoadWatch',
        description: 'Community road hazard map built from phone sensors.',
        theme_color: '#00603F',
        background_color: '#E9ECE6',
        display: 'standalone',
        orientation: 'portrait',
        icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
      },
      workbox: { globPatterns: ['**/*.{js,css,html,svg,woff2}'], maximumFileSizeToCacheInBytes: 6_000_000 },
    }),
  ],
  server: { port: 5173, host: '127.0.0.1' },
});
