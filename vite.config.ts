import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

/**
 * `base: './'` keeps every asset URL relative, so the same build works on Netlify, Vercel,
 * GitHub Pages (project sub-path) or any static host without reconfiguration.
 */
export default defineConfig(({ command }) => ({
  base: './',
  plugins: [react()],
  assetsInclude: ['**/*.glsl', '**/*.ktx2', '**/*.hdr'],
  server: { host: true, port: 5173 },
  preview: { host: true, port: 4173 },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 1600,
    rollupOptions: {
      input: command === 'build' ? { main: resolve(import.meta.dirname, 'index.html') } : undefined,
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three/')) return 'three';
          if (id.includes('@react-three') || id.includes('postprocessing')) return 'r3f';
          if (id.includes('gsap') || id.includes('lenis')) return 'motion';
          return undefined;
        },
      },
    },
  },
}));
