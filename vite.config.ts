import { fileURLToPath } from 'node:url';
import { configDefaults, defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// lets the models use more than one CPU thread, vercel.json sends the same two
const isolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

const here = fileURLToPath(new URL('.', import.meta.url));

// `npm test` stays green, the open issue tests run with `npm run test:issues`
const unit = {
  root: here,
  include: ['tests/{app,core,supabase}/**/*.test.{ts,tsx}'],
  exclude: [...configDefaults.exclude, 'tests/issues/**'],
  // the drive screen tests time out when every core runs a worker
  maxWorkers: 4,
};

const issues = {
  root: here,
  projects: [
    {
      extends: true as const,
      test: {
        name: 'server',
        include: ['tests/issues/*.test.ts'],
        globalSetup: 'tests/issues/setup.ts',
        // the tests share one local database, so files run one at a time
        fileParallelism: false,
        testTimeout: 30_000,
        hookTimeout: 60_000,
      },
    },
    {
      extends: true as const,
      test: { name: 'app', include: ['tests/issues/app/**/*.test.tsx'], environment: 'jsdom', testTimeout: 40_000 },
    },
  ],
};

export default defineConfig(({ mode }) => ({
  root: 'app',
  envDir: here,
  test: mode === 'issues' ? issues : unit,
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['images/icons/icon.svg', 'images/icons/apple-touch-icon.png'],
      manifest: {
        name: 'Infralert',
        short_name: 'Infralert',
        description: 'Community road hazard map built from phone sensors.',
        theme_color: '#00603F',
        background_color: '#E9ECE6',
        display: 'standalone',
        orientation: 'portrait',
        icons: [
          { src: '/images/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/images/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/images/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        maximumFileSizeToCacheInBytes: 15_000_000,
        navigateFallback: '/index.html',
        runtimeCaching: [
          {
            urlPattern: /\/assets\/.*\.(?:onnx|wasm|mjs)$/,
            handler: 'CacheFirst',
            options: {
              // renamed when the isolation headers arrived, old copies lack them
              cacheName: 'inference-assets-v2',
              expiration: {
                maxEntries: 12,
                maxAgeSeconds: 30 * 24 * 60 * 60,
              },
            },
          },
        ],
      },
    }),
  ],
  worker: { format: 'es' },
  server: { port: 5173, host: '127.0.0.1', headers: isolation },
  preview: { headers: isolation },
}));
