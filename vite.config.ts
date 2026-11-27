import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
    minify: 'esbuild',
    rollupOptions: {
      external: ['@tensorflow/tfjs'],
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom'],
          'vendor-leaflet': ['leaflet', 'react-leaflet'],
          'agents': [
            './src/agents/scout.agent.ts',
            './src/agents/analyst.agent.ts',
            './src/agents/strategist.agent.ts',
            './src/agents/narrative.agent.ts',
            './src/agents/nudge.agent.ts',
            './src/agents/sentinel.agent.ts',
            './src/agents/contributor.agent.ts'
          ]
        },
        globals: {
          '@tensorflow/tfjs': 'tf'
        }
      },
    },
    chunkSizeWarningLimit: 500,
  },
  server: {
    port: 3000,
    open: true,
  },
})