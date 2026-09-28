#!/usr/bin/env node
// Adds one route with no declared capability to the real module set and tries to
// build the app. Exits 0 only if the build REFUSED. Pack W2.1, second half.

import type { Request, Response } from 'express';
import { createApp } from '../src/app';
import { MODULES } from '../src/modules';
import type { ModuleDef } from '../src/core/registry';

const undeclared: ModuleDef = {
  name: 'undeclared_on_purpose',
  basePath: '/undeclared',
  routes: [
    {
      method: 'get',
      path: '/thing',
      summary: 'a route that declares no capability',
      handler: (_req: Request, res: Response): void => {
        res.status(200).json({ data: 'this must never be reachable' });
      },
    },
  ],
};

// Control first: the real module set must build, or a refusal below proves nothing.
try {
  createApp(MODULES);
  process.stdout.write('CONTROL: the real module set builds\n');
} catch (err) {
  process.stdout.write(
    `CONTROL FAILED: the real module set did not build: ${err instanceof Error ? err.message : String(err)}\n`,
  );
  process.exit(2);
}

try {
  createApp([...MODULES, undeclared]);
  process.stdout.write('FAIL: the app came up with an undeclared route\n');
  process.exit(1);
} catch (err) {
  process.stdout.write(`REFUSED: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(0);
}
