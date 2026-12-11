import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { localProvider } from './server/provider.ts'

export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [react(), localProvider(loadEnv(mode, process.cwd(), ['API_', 'MODEL']))],
  optimizeDeps: { exclude: ['particle-viewer'], include: ['@codemirror/state', '@codemirror/view', '@codemirror/autocomplete', '@codemirror/commands', 'lucide'] },
  server: { host: '127.0.0.1', port: 4173, cors: false },
  preview: { host: '127.0.0.1', port: 4174, cors: false },
  build: { rolldownOptions: { input: ['index.html', 'viewer.html'] } },
}))
