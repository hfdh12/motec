import { resolve } from 'path';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const apiProxyTarget = env.VITE_API_PROXY_TARGET || 'http://127.0.0.1:8000';

  return {
    server: {
      host: true,
      port: 5173,
      proxy: {
        '/api': {
          target: apiProxyTarget,
          changeOrigin: true,
        },
      },
    },
    preview: {
      host: true,
      port: 4173,
      proxy: {
        '/api': {
          target: apiProxyTarget,
          changeOrigin: true,
        },
      },
    },
    build: {
      outDir: 'dist',
      rollupOptions: {
        input: {
          main: resolve(__dirname, 'index.html'),
          diagnostics: resolve(__dirname, 'diagnostics.html'),
          liveHud: resolve(__dirname, 'live-hud.html'),
          dtcScanner: resolve(__dirname, 'dtc-scanner.html'),
          elm327: resolve(__dirname, 'elm327.html'),
          simulator: resolve(__dirname, 'simulator.html'),
          maintenance: resolve(__dirname, 'maintenance.html'),
        },
      },
    },
  };
});
