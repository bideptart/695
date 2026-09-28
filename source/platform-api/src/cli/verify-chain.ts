#!/usr/bin/env node
// Recomputes the audit hash chain. Exit code 1 means a row was changed or
// removed. Exit code 2 means the table is empty — see the NO ROWS note below.

import { closePools, control } from '../db/pool';
import { verifyChain } from '../services/audit';

async function run(): Promise<void> {
  const verdict = await verifyChain(control());
  process.stdout.write(
    `rows checked: ${verdict.rowsChecked}\n` +
      `first id: ${verdict.firstId ?? '-'}  last id: ${verdict.lastId ?? '-'}\n` +
      `last hash: ${verdict.lastHash ?? '-'}\n`,
  );
  // The rehearsal's false pass: an empty chain is trivially "intact", which
  // gives false comfort rather than a working guarantee when the writer is
  // silently failing. Always print the count; 0 rows is a WARNING, not proof
  // of anything, and exits non-zero so a script cannot mistake it for CHAIN
  // INTACT.
  if (verdict.rowsChecked === 0) {
    process.stdout.write(
      'NO ROWS: an empty table is trivially intact, which proves nothing. ' +
        'Confirm the service has actually written at least one audit row before trusting this result.\n',
    );
    process.exitCode = 2;
    return;
  }
  if (verdict.intact) {
    process.stdout.write('CHAIN INTACT\n');
    return;
  }
  process.stdout.write(`CHAIN BROKEN: ${verdict.breaks.length} problem(s)\n`);
  for (const b of verdict.breaks.slice(0, 20)) {
    process.stdout.write(`  id ${b.id}: ${b.problem}\n    expected ${b.expected}\n    found    ${b.found}\n`);
  }
  process.exitCode = 1;
}

run()
  .catch((err: unknown) => {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 1;
  })
  .finally(() => {
    void closePools();
  });
