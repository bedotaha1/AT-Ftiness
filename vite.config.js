import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    watch: {
      // Skip broken/huge folders — the corrupted node_modules backup crashes
      // the file watcher with UNKNOWN lstat errors on this drive.
      ignored: ['**/node_modules_corrupt_backup/**', '**/at-fitness-warehouse/**', '**/nutrition-staging/**', '**/dist/**']
    }
  },
  build: {
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom'],
          recharts: ['recharts'],
          supabase: ['@supabase/supabase-js']
        }
      }
    }
  }
})
