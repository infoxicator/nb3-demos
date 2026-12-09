import { defineConfig, type Plugin } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import { realityMiddleware } from './server/nb3.mjs'

const realityApi: Plugin = {
  name: 'reality-api',
  configureServer(server) {
    server.middlewares.use(realityMiddleware)
  },
  configurePreviewServer(server) {
    server.middlewares.use(realityMiddleware)
  },
}

export default defineConfig({
  base: '/inspect-reality/',
  envPrefix: 'REALITY_PUBLIC_',
  plugins: [tailwindcss(), realityApi],
  server: {
    host: '127.0.0.1',
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.nb3-cache/**', '**/server/**'] },
    watch: { ignored: ['**/.nb3-cache/**', '**/verification/**', '**/.pnpm-store/**'] },
  },
  preview: { host: '127.0.0.1' },
})
