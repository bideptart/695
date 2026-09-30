import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { fileURLToPath } from "url";
import tailwindcss from "@tailwindcss/vite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const enableCrossOriginIsolation = process.env.VITE_CROSS_ORIGIN_ISOLATION === 'true';

export default defineConfig({
  // Local dev: read .env from project root. Production uses /etc/mycountrymobile-web.
  envDir: '.',
  define: {
    global: 'globalThis',
    Lame: {},
    Presets: {},
    GainAnalysis: {},
    QuantizePVT: {},
    Quantize: {},
    Takehiro: {},
    Reservoir: {},
    MPEGMode: {},
    BitStream: {},
    assetsInclude: ['**/*.wasm'],
  },
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  server: {
    headers: enableCrossOriginIsolation
      ? {
          'Cross-Origin-Embedder-Policy': 'require-corp',
          'Cross-Origin-Opener-Policy': 'same-origin',
        }
      : undefined,
    proxy: {
      // Same-origin /api during local dev when VITE_API_BASE_URL is unset.
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
      '/captain-api': {
        target: 'http://localhost:8000',
        changeOrigin: true,
        // The widget and the agent console both open a WebSocket under this
        // prefix. Without `ws`, the dev server answers the upgrade itself
        // instead of forwarding it, so the socket never reaches captain-api and
        // both clients sit on their fallback poll — which looks exactly like
        // the feature not working. nginx already forwards the upgrade in
        // production; this is the dev server catching up.
        ws: true,
        rewrite: (path) => path.replace(/^\/captain-api/, ''),
      },
    },
  },
  build: {
    rollupOptions: {
      output: {
        assetFileNames: (assetInfo) => {
          if (assetInfo.name && assetInfo.name.endsWith('.wasm')) {
            return 'assets/[name]-[hash][extname]';
          }
          return 'assets/[name]-[hash][extname]';
        },
      },
    },
  },
});
