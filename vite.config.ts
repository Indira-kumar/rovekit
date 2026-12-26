import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  base: './',
  build: { assetsInlineLimit: 0 },
  plugins: [
    react(),
    {
      name: 'local-only',
      apply: 'build',
      transformIndexHtml() {
        // Production needs no network API. Keep the dev server's HMR separate.
        return [
          {
            tag: 'meta',
            injectTo: 'head-prepend',
            attrs: {
              'http-equiv': 'Content-Security-Policy',
              content:
                "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'",
            },
          },
        ]
      },
    },
  ],
  test: { include: ['tests/**/*.test.ts'] },
})
