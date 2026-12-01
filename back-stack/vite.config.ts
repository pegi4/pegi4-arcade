import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  // relative base so the same build works in Capacitor (file://) and any sub-path
  base: './',
  plugins: [react()],
  server: { host: true },
  preview: { host: true },
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 1200,
  },
});
