import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

// Local development targets. The Go API listens on 8080 and the realtime
// gateway on 8081; override them when running the services elsewhere.
const apiTarget = process.env.VITE_DEV_API_TARGET || 'http://localhost:8080';
const realtimeTarget = process.env.VITE_DEV_REALTIME_TARGET || 'http://localhost:8081';
const minioTarget = process.env.VITE_DEV_MINIO_TARGET || 'http://localhost:9000';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    proxy: {
      '/api': {
        target: apiTarget,
        changeOrigin: true,
        secure: false,
      },
      '/uploads': {
        target: apiTarget,
        changeOrigin: true,
      },
      '/minio': {
        target: minioTarget,
        changeOrigin: false,
        rewrite: (reqPath) => reqPath.replace(/^\/minio/, ''),
      },
      '/ws': {
        target: realtimeTarget,
        changeOrigin: true,
        ws: true,
      },
    },
  },
});
