import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { standaloneMde } from './vite.standalone'

export default defineConfig({
  plugins: [react(), tailwindcss(), standaloneMde()],
  server: {
    port: 5173,
    open: false,
  },
})
