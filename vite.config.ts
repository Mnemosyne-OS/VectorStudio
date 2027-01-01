import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: './',
  server: {
    host: '127.0.0.1', // Forces IPv4 loopback binding for Electron compatibility
    port: 5265,
    strictPort: true,
    cors: true,
  },
  test: {
    environment: 'jsdom',
    globals: true,
  },
});
