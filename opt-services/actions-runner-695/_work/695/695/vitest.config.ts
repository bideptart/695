import path from 'node:path';
import { defineConfig } from 'vitest/config';

/* Component and hook tests for the dialer (T5, T6, T8 of the 10 Sep test
   tasks). They render with React under jsdom and drive timers with vitest's
   fake clock, which the plain node:test scripts under tests/ cannot do.

   vitest, jsdom and @testing-library are not in package.json: they are
   installed beside the checkout (see tests/vitest/README.md) and run with
   VITEST_ROOT pointing here, so the app's own node_modules stay untouched. */
export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.tsx'],
    globals: false,
    setupFiles: ['./tests/vitest/setup.ts'],
    clearMocks: true,
  },
});
