import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const { API_PORT = '3001', WEB_PORT = '5173' } = loadEnv(mode, '..', ['API_PORT', 'WEB_PORT'])
  const port = Number(WEB_PORT)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('WEB_PORT must be an integer between 1 and 65535.')
  }
  return {
    envPrefix: [],
    plugins: [react(), tailwindcss()],
    server: { port, strictPort: true, proxy: { '/api': `http://127.0.0.1:${API_PORT}` } },
    preview: { strictPort: true, proxy: { '/api': `http://127.0.0.1:${API_PORT}` } },
  }
})
