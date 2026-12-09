import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import { apiMiddleware } from './server/api.mjs'

export default defineConfig({
  base: '/infinite-myst/',
  plugins: [
    tailwindcss(),
    {
      name: 'infinite-myst-api',
      configureServer(server) {
        server.middlewares.use(apiMiddleware)
      },
      configurePreviewServer(server) {
        server.middlewares.use(apiMiddleware)
      },
    },
  ],
  server: {
    fs: {
      deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.cache/**', '**/.pnpm-store/**'],
    },
  },
  esbuild: { jsx: 'automatic' },
})
