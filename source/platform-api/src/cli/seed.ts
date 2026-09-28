#!/usr/bin/env node
import { closePools } from '../db/pool';
import { seedCatalogue } from '../db/seed';

seedCatalogue()
  .then((report) => {
    process.stdout.write(
      `permissions: ${report.permissions}\nsystem roles: ${report.roles}\nrole links: ${report.rolePermissions}\n`,
    );
  })
  .catch((err: unknown) => {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 1;
  })
  .finally(() => {
    void closePools();
  });
