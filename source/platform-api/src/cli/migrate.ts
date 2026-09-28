#!/usr/bin/env node
import { migrateDown, migrateUp, migrationStatus, type MigrationSet } from '../db/migrator';

function readSet(argv: string[]): MigrationSet {
  const at = argv.indexOf('--set');
  const value = at === -1 ? 'control' : argv[at + 1];
  if (value !== 'control' && value !== 'main') {
    throw new Error('--set must be "control" (mcm_control) or "main" (mycountrymobile_db)');
  }
  return value;
}

async function run(): Promise<void> {
  const argv = process.argv.slice(2);
  const command = argv.find((a) => !a.startsWith('--') && a !== readSetValue(argv)) ?? 'up';
  const set = readSet(argv);

  if (command === 'up') {
    const { applied } = await migrateUp(set);
    process.stdout.write(
      applied.length === 0
        ? `[${set}] nothing to apply\n`
        : `[${set}] applied:\n  ${applied.join('\n  ')}\n`,
    );
    return;
  }

  if (command === 'down') {
    const at = argv.indexOf('--steps');
    const steps = at === -1 ? 1 : Number(argv[at + 1]);
    const { reverted } = await migrateDown(set, steps);
    process.stdout.write(
      reverted.length === 0
        ? `[${set}] nothing to revert\n`
        : `[${set}] reverted:\n  ${reverted.join('\n  ')}\n`,
    );
    return;
  }

  if (command === 'status') {
    for (const s of await migrationStatus(set)) {
      const mark = !s.applied ? 'pending' : s.checksumMatches ? 'applied' : 'APPLIED/CHANGED';
      process.stdout.write(`[${set}] ${mark.padEnd(15)} ${s.name}\n`);
    }
    return;
  }

  throw new Error(`unknown command "${command}". Use up, down or status.`);
}

function readSetValue(argv: string[]): string | undefined {
  const at = argv.indexOf('--set');
  return at === -1 ? undefined : argv[at + 1];
}

run().catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
});
