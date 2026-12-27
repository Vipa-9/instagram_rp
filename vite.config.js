import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// base = nom du dépôt GitHub : https://vipa-9.github.io/instagram_rp/
export default defineConfig({
  plugins: [react()],
  base: '/instagram_rp/',
})
