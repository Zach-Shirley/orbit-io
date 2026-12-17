import { defineConfig } from 'vite';
import { pwa } from './build/pwa-plugin';

// Base path: BASE_PATH env or `vite build --base=/play/orbit-io/`. Defaults to "/".
export default defineConfig({
  base: process.env.BASE_PATH || '/',
  plugins: [pwa('orbit-io')],
  server: { host: '127.0.0.1', port: 5801, strictPort: true },
  preview: { host: '127.0.0.1', port: 5802, strictPort: true },
});
