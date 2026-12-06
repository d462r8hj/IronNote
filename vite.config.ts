import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

// Relative base so the same build works on a static host and inside the
// desktop shell (file://).
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        home: resolve(__dirname, 'index.html'),
        love: resolve(__dirname, 'love/index.html'),
        app: resolve(__dirname, 'app/index.html'),
      },
    },
  },
});
