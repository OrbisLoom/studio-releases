import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  define: {
    __VERTECS_BACKEND__: JSON.stringify('webgl'),
  },
  resolve: {
    dedupe: ['three'],
  },
  esbuild: {
    jsx: 'automatic',
    jsxImportSource: '@orbisloom/vertecs',
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: false,
  },
  build: {
    target: 'es2022',
  },
});
