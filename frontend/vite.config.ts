import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const { API_PORT = '3001' } = loadEnv(mode, '..', 'API_PORT')
  return {
    envPrefix: [],
    plugins: [react(), tailwindcss()],
    server: { strictPort: true, proxy: { '/api': `http://127.0.0.1:${API_PORT}` } },
    preview: { strictPort: true, proxy: { '/api': `http://127.0.0.1:${API_PORT}` } },
  }
})
