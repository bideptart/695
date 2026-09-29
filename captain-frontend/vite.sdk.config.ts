import { defineConfig } from 'vite';
import path from 'path';

// Standalone bundle for the embeddable website widget SDK.
//   npm run build:sdk  ->  public/packs/js/sdk.js  (IIFE, defines window.floatchatSDK)
// Served statically from /packs/js/sdk.js by the embed <script> snippet.
export default defineConfig({
  // The output dir lives inside public/ — disable the public-dir copy so Vite
  // doesn't recurse copying public/ into itself.
  publicDir: false,
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    outDir: 'public/packs/js',
    emptyOutDir: false,
    cssCodeSplit: false,
    minify: true,
    target: 'es2018',
    lib: {
      entry: path.resolve(__dirname, 'src/sdk/index.js'),
      name: 'floatchatSDKBundle',
      formats: ['iife'],
      fileName: () => 'sdk.js',
    },
    rollupOptions: {
      output: { extend: true },
    },
  },
});
