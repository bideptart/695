/* Which driver the Licensing screen talks to.

   Production always uses the server (http-api). The in-memory driver and its
   sample organizations exist only in a non-production build, and only when
   asked for: always in `vite dev`, otherwise with ?licensing-demo=1. The
   `import.meta.env.MODE` test is a build-time constant, so a production bundle
   contains none of the sample data. */

import { httpApi } from '@/lib/licensing/http-api';
import type { MemoryApi } from '@/lib/licensing/memory-api';
import type { LicensingApi } from '@/lib/licensing/types';

export interface Driver {
  api: LicensingApi;
  /* Present only for the in-memory preview driver. */
  demo: MemoryApi | null;
}

let memory: Promise<MemoryApi> | null = null;

const wantsDemo = (): boolean => {
  if (import.meta.env.MODE === 'production') return false;
  let flag: string | null = null;
  try {
    flag = new URLSearchParams(window.location.search).get('licensing-demo');
  } catch {
    flag = null;
  }
  if (flag === '0') return false;
  return Boolean(import.meta.env.DEV) || flag === '1';
};

/* True when this build will use the in-memory driver (so a page can skip a live call). */
export const usesDemoDriver = (): boolean => import.meta.env.MODE !== 'production' && wantsDemo();

export const loadDriver = async (): Promise<Driver> => {
  if (import.meta.env.MODE !== 'production' && wantsDemo()) {
    memory ??= Promise.all([import('@/lib/licensing/memory-api'), import('@/lib/licensing/seed')]).then(([m, seed]) =>
      m.createMemoryApi({ plans: seed.GUIDE_PLANS, addonCatalogue: seed.GUIDE_ADDONS }),
    );
    const api = await memory;
    return { api, demo: api };
  }
  return { api: httpApi, demo: null };
};
