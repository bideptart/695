import { defineConfig, loadEnv } from 'vite';
import fs from 'fs';
import path from 'path';

// Standalone bundle for the embeddable website widget SDK.
//   npm run build:sdk  ->  public/packs/js/sdk.js  (IIFE, defines window.floatchatSDK)
// Served statically from /packs/js/sdk.js by the embed <script> snippet.
// The widget talks to inbox-api, whose address is baked in here at build time.
// Read from the same env directory the main build uses, so `npm run build`
// works unchanged; a shell variable still wins if one is set.
// Required on purpose: a build without it produces a widget that silently
// refuses to load, which is how this stayed broken for months.
const canRead = (d: string) => {
  try { fs.accessSync(d, fs.constants.R_OK | fs.constants.X_OK); return true; } catch { return false; }
};
const envDir = [process.env.MCM_ENV_DIR, '/etc/mycountrymobile-web/public', '/etc/mycountrymobile-web']
  .find((d): d is string => Boolean(d) && canRead(d as string));
const fromEnvDir = envDir ? loadEnv('production', envDir, 'VITE_').VITE_INBOX_API_BASE_URL : undefined;
const INBOX_API = process.env.VITE_INBOX_API_BASE_URL || fromEnvDir;
if (!INBOX_API || !/^https?:\/\//.test(INBOX_API)) {
  throw new Error(
    'VITE_INBOX_API_BASE_URL must be set (env dir or shell), e.g. ' +
      'VITE_INBOX_API_BASE_URL=https://inbox-api.mycountrymobile.com npm run build:sdk',
  );
}

export default defineConfig({
  // The output dir lives inside public/ — disable the public-dir copy so Vite
  // doesn't recurse copying public/ into itself.
  publicDir: false,
  define: {
    'process.env.NODE_ENV': '"production"',
    'import.meta.env.VITE_INBOX_API_BASE_URL': JSON.stringify(INBOX_API),
  },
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
