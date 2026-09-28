// A real invoice run in a real child process, so the F1 test can SIGKILL it
// rather than simulate a kill with a thrown error. Not a test file: the runner
// glob only picks up *.test.ts.
//
// argv: <period_start> <period_end> <fault-point> <kill-after>
// It builds, prints one line per company, and then hangs at the named point of
// the Nth company so the parent can kill it there.

import './pa7-support';
import { createOrResumeRun, executeRun, setFaultHookForTests } from '../../src/modules/invoices/run';

async function run(): Promise<void> {
  const [periodStart, periodEnd, faultPoint, killAfterRaw] = process.argv.slice(2);
  const killAfter = Number(killAfterRaw);
  let reached = 0;

  setFaultHookForTests(async (point, companyUuid) => {
    if (point !== faultPoint) return;
    reached += 1;
    process.stdout.write(`${point.toUpperCase()} ${reached} ${companyUuid}\n`);
    if (reached >= killAfter) {
      // Hang here. The parent sends SIGKILL, and whatever this process was
      // holding open is dropped by the operating system, not by us.
      await new Promise(() => {
        /* never resolves */
      });
    }
  });

  const created = await createOrResumeRun({
    period: { start: periodStart as string, end: periodEnd as string },
    requestedBy: null,
    concurrency: 1,
  });
  process.stdout.write(`RUN ${created.runUuid}\n`);

  const summary = await executeRun(created.runUuid, {});
  process.stdout.write(`DONE ${JSON.stringify(summary)}\n`);
  process.exit(0);
}

void run().catch((err: unknown) => {
  process.stderr.write(`CHILD FAILED ${String(err)}\n`);
  process.exit(1);
});
