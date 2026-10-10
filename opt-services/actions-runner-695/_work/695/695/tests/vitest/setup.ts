/* Shared setup for the vitest suites: React's act() environment flag and a
   clean DOM between tests. */
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  cleanup();
});
