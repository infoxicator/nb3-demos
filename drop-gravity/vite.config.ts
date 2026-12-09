import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
import { decompose } from './server/decompose'

export default defineConfig({
  base: '/drop-gravity/',
  plugins: [
    react(),
    tailwind(),
    {
      name: 'nb3-decomposition',
      configureServer(server) { server.middlewares.use(decompose) },
      configurePreviewServer(server) { server.middlewares.use(decompose) },
    },
  ],
  server: {
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.cache/**', '**/.local/**', '**/server/**'] },
  },
})
