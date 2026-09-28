// Takes a job lock, says so, and waits to be killed.
//
// Used by tests/integration/int-single-instance.test.ts to prove that a CRASHED
// holder's lock is released. It must never release the lock itself: the whole
// point is that MySQL releases it when this process's connection dies.

// The harness applies the test environment as a side effect of being imported,
// and it must be imported BEFORE anything reads the configuration.
import { writeSync } from 'node:fs';
import '../integration/harness';
import { acquireJobLock, type JobName } from '../../src/core/single-instance';

const job = (process.argv[2] ?? 'invoice.run') as JobName;

async function main(): Promise<void> {
  const held = await acquireJobLock(job);
  if (held === null) {
    writeSync(1, 'BUSY\n');
    process.exitCode = 3;
    return;
  }
  // writeSync: a piped process.stdout.write can still be buffered when SIGKILL lands.
  writeSync(1, 'HELD\n');
  // Wait for the SIGKILL. No handler, no cleanup, no release.
  await new Promise(() => undefined);
}

void main().catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
});
