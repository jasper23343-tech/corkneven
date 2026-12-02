import { defineConfig } from 'vite';

// Relative base so the build works from any GitHub Pages path (user.github.io/<repo>/).
export default defineConfig({
  base: './',
  server: { host: '127.0.0.1', port: 5188, strictPort: true },
  preview: { host: '127.0.0.1', port: 4188, strictPort: true },
  build: { sourcemap: false, chunkSizeWarningLimit: 900, target: 'es2020' },
});
