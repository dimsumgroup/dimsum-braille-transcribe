import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// Support GitHub Pages subpath deployment (`VITE_BASE_PATH=/dimsum-braille-transcribe/`)
// while keeping `./` relative paths for Tauri desktop bundles and local dev.
const base = process.env.VITE_BASE_PATH || './';
const isDesktopBuild = Boolean(process.env.TAURI_ENV_PLATFORM || process.env.DISABLE_PWA === '1');

export default defineConfig({
  base,
  plugins: [
    react(),
    ...(!isDesktopBuild
      ? [
          VitePWA({
            registerType: 'autoUpdate',
            includeAssets: [
              'tables-manifest.json',
              'liblouis/liblouis.wasm',
              'liblouis/liblouis.mjs',
              'mathcat/mathcat.wasm',
              'mathcat/mathcat.mjs',
            ],
      manifest: {
        name: 'Dimsum Braille Transcribe - 點心點譯工具',
        short_name: '點心點譯',
        description:
          '開源免費粵語及英文雙向點字轉譯工具，支援點心粵語字庫、官方 liblouis 英文點字、Perkins 六鍵輸入、.bxb/.brt/.brf/.docx/.rtf 及點字顯示器摸讀。',
        lang: 'zh-HK',
        theme_color: '#1b365d',
        background_color: '#f8f7f3',
        display: 'standalone',
        icons: [
          {
            src: 'icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        globPatterns: ['**/*.{js,css,html,svg,wasm,mjs,json}'],
        runtimeCaching: [
          {
            urlPattern: /tables\/.*\.gz$/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'dimsum-braille-tables',
              expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 90 },
            },
          },
        ],
      },
          }),
        ]
      : []),
  ],
  server: {
    port: 5173,
    strictPort: true,
  },
  worker: {
    format: 'es',
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
