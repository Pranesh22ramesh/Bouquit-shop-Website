import { defineConfig } from 'vite';

export default defineConfig({
  server: { host: '127.0.0.1', port: 4184, strictPort: true, proxy: {
    '/api/billing': { target: 'http://127.0.0.1:5000', changeOrigin: false },
  } },
});
