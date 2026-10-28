import { defineConfig, type Plugin, type ResolvedConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import fs from "fs";
import tailwindcss from "@tailwindcss/vite";
import { checkBuildEnv, resolveEnvDir, warnBuildEnv } from "./src/lib/build-env-contract";

const enableCrossOriginIsolation = process.env.VITE_CROSS_ORIGIN_ISOLATION === 'true';

/* Where the app's environment is read from.
 *
 * .env files live outside the repo (real secrets — Stripe, PayPal, HubSpot,
 * WhatsApp token, Turnstile — shouldn't sit in a project directory that could
 * end up in version control or get shared).
 *
 * The first candidate this build identity can actually read wins:
 *
 *   1. MCM_ENV_DIR             a developer or a pipeline saying where it is
 *   2. /etc/…/public           the PUBLIC half: only the VITE_ variables the
 *                              bundle already publishes to every visitor. It
 *                              does not exist yet. Creating it is the server
 *                              administrator's action, written up in
 *                              docs/LANE-S-BUILD-AND-ISOLATION-2026-09-20.md
 *   3. /etc/mycountrymobile-web  today's root-only directory, unchanged
 *
 * Until (2) exists this resolves to (3) and nothing about the build changes.
 * What DOES change today is that a build which reads nothing now stops instead
 * of shipping an empty bundle — see the guard plugin below.
 */
const canRead = (dir: string): boolean => {
  try {
    if (!fs.statSync(dir).isDirectory()) return false;
    fs.accessSync(dir, fs.constants.R_OK | fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
};

const envDir = resolveEnvDir(
  [process.env.MCM_ENV_DIR, '/etc/mycountrymobile-web/public', '/etc/mycountrymobile-web'],
  canRead,
);

/**
 * Stop a build that resolved no API origin.
 *
 * Measured on 134.119.214.215 as uid 1001 on 20 Sep 2026: Vite's own `loadEnv`
 * against the configured directory returns `{}` and raises NOTHING, because the
 * directory is `drwx------ root root`. The build then succeeds and every API
 * call from the resulting bundle answers 405. This plugin is the difference
 * between that and a build that says so.
 *
 * It fails on `build` and only warns on `serve`: a developer working on a screen
 * that needs no API should not be locked out of the dev server, but nothing that
 * could be deployed may leave here unchecked.
 *
 * `MCM_BUILD_ENV_STRICT=1` promotes the secondary origins to failures too. That
 * is what a deployment pipeline should set.
 */
const buildEnvGuard = (): Plugin => ({
  name: 'mcm-build-env-guard',
  /* `enforce: 'pre'` so this runs before the other plugins do any work; there is
     no point transforming 2,000 modules to then discover the build is void. */
  enforce: 'pre',
  configResolved(config: ResolvedConfig) {
    /* `config.envDir` is `string | false` — false meaning env loading is switched
       off altogether, which is still an empty environment and still must not be
       deployed. It becomes `undefined` here so the message names no directory
       rather than naming "false". */
    const input = {
      env: config.env,
      envDir: config.envDir || undefined,
      strict: process.env.MCM_BUILD_ENV_STRICT === '1',
    };

    if (config.command !== 'build') {
      const warning = warnBuildEnv(input);
      if (warning) config.logger.warn(`\n${warning}\n`);
      return;
    }

    const report = checkBuildEnv(input);
    if (!report.ok) {
      /* Thrown, not logged. A logged error here would scroll past and the build
         would still exit 0, which is the exact behaviour being fixed. */
      throw new Error(`\n\n${report.message}\n`);
    }
    config.logger.info(
      `mcm-build-env-guard: ${report.resolvedCount} VITE_ variable(s) resolved from ${config.envDir}; required origins present.`,
    );
  },
});

/* What a production bundle does not say.
 *
 * The portal has several hundred `console.log` lines, many of them written to
 * watch a response or a session object go by - and a response carries the
 * request it answered, with the session token in its Authorization header.
 * Deleting them one at a time is never finished and the next one written puts
 * the leak back. So a BUILT bundle has no `console.log`, `console.info` or
 * `console.debug` in it at all: the minifier is told they are calls with no
 * effect and removes them (an argument that itself does something - a call, an
 * assignment - is kept and still runs). `console.warn` and `console.error`
 * stay: they are how a fault in the field is found, and what they are handed
 * is checked in source (tests/console-safety-test.cjs).
 *
 * Only for `vite build`. The dev server keeps every line, which is where they
 * are read. e2e/33-built-bundle-says-nothing.spec.ts reads the built files and
 * fails if one of the three is still there.
 */
const SILENCED_IN_A_BUILD = ['console.log', 'console.info', 'console.debug'];

export default defineConfig(({ command }) => ({
  envDir,
  ...(command === 'build' ? { esbuild: { pure: SILENCED_IN_A_BUILD } } : {}),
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
  plugins: [buildEnvGuard(), react(), tailwindcss()],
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
      /* Two pages: the app, and the public sample-data Licensing preview. */
      input: {
        /* Keyed `index` so the app's entry stays assets/index-*.js, the name
           scripts/deploy-release.sh looks for (keyed `main` it refused). */
        index: path.resolve(__dirname, 'index.html'),
        'licensing-preview': path.resolve(__dirname, 'licensing-preview.html'),
      },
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
}));
