#!/usr/bin/env node
// One scheduled job, one invocation, one exit code. For a systemd timer.
//
//   npm run tick -- dunning
//   npx tsx src/cli/tick.ts rollup --from 2026-09-01 --to 2026-09-30
//
// Shaped like the metering lane's meters, which is the pattern this platform
// already runs: a timer starts a short-lived process, the process does one
// thing, and it says what it did on stdout as one line of JSON.
//
// NOTHING RUNS ON ITS OWN. Every unit file under deploy/systemd is shipped
// disabled. A job that moves a customer's money or their service state starts
// running because somebody decided it should, not because it was installed.
//
// Exit codes, so a timer's OnFailure can tell them apart:
//   0  the job ran
//   1  the job failed
//   2  the arguments were wrong, or the configuration is
//   3  another runner holds the lock. NOT a failure: the other one is doing it

import { closePools } from '../db/pool';
import { JobLockBusy, withJobLock, type JobName } from '../core/single-instance';
import { tick as dunningTick } from '../modules/dunning/service';
import { runFraudTick } from '../modules/fraud/engine';
import { collect } from '../modules/rollups/collector';
import { runScheduleTick } from '../modules/reports/schedules';
import { createOrResumeRun, executeRun } from '../modules/invoices/run';
import { monthPeriod } from '../modules/invoices/period';

interface JobSpec {
  job: JobName;
  summary: string;
  run: (args: Args) => Promise<unknown>;
}

interface Args {
  from?: string;
  to?: string;
  month?: string;
  limit?: number;
  dryRun: boolean;
}

function yesterday(): string {
  return new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
}

const JOBS: Record<string, JobSpec> = {
  dunning: {
    job: 'dunning.tick',
    summary: 'Advance every overdue customer one step. Shadow mode by default, which changes nobody.',
    run: async (args) => dunningTick(new Date(), { limit: args.limit ?? 500 }),
  },
  rollup: {
    job: 'rollup.collect',
    summary: 'Collect yesterday’s figures into the fact tables.',
    run: async (args) =>
      collect({
        dayFrom: args.from ?? yesterday(),
        dayTo: args.to ?? yesterday(),
        kind: 'daily',
      }),
  },
  fraud: {
    job: 'fraud.tick',
    summary: 'Evaluate the fraud rules over the last hour and raise alerts.',
    run: async () => runFraudTick({ windowMinutes: 60 }),
  },
  'invoice-run': {
    job: 'invoice.run',
    summary: 'Build draft invoices for a closed month. Drafts have no numbers and cost nothing to throw away.',
    run: async (args) => {
      if (args.month === undefined) {
        throw new UsageError('invoice-run needs --month YYYY-MM. It will not guess which month to bill.');
      }
      const period = monthPeriod(args.month);
      const created = await createOrResumeRun({ period, requestedBy: null, concurrency: 2 });
      if (args.dryRun) {
        return { run_uuid: created.runUuid, created: created.created, executed: false, note: 'dry run: the run was created and not executed' };
      }
      const summary = await executeRun(created.runUuid, {});
      return { run_uuid: created.runUuid, created: created.created, executed: true, summary };
    },
  },
  'report-tick': {
    job: 'report.tick',
    summary: 'Render every schedule that is due into the outbox. Sends nothing to anybody.',
    run: async () => runScheduleTick(new Date()),
  },
};

class UsageError extends Error {}

function parse(argv: readonly string[]): { name: string; args: Args } {
  const [name, ...rest] = argv;
  if (name === undefined || name === '--help' || name === '-h') {
    throw new UsageError(usage());
  }
  if (!(name in JOBS)) {
    throw new UsageError(`Unknown job "${name}".\n\n${usage()}`);
  }

  const args: Args = { dryRun: false };
  for (let i = 0; i < rest.length; i += 1) {
    const flag = rest[i];
    const value = rest[i + 1];
    switch (flag) {
      case '--dry-run':
        args.dryRun = true;
        break;
      case '--from':
      case '--to':
      case '--month':
      case '--limit': {
        if (value === undefined || value.startsWith('--')) {
          throw new UsageError(`${flag} needs a value.`);
        }
        if (flag === '--limit') args.limit = Number(value);
        else if (flag === '--from') args.from = value;
        else if (flag === '--to') args.to = value;
        else args.month = value;
        i += 1;
        break;
      }
      default:
        throw new UsageError(`Unknown option "${String(flag)}".\n\n${usage()}`);
    }
  }
  if (args.limit !== undefined && (!Number.isFinite(args.limit) || args.limit < 1)) {
    throw new UsageError('--limit must be a positive whole number.');
  }
  return { name, args };
}

function usage(): string {
  const lines = Object.entries(JOBS).map(([name, spec]) => `  ${name.padEnd(12)} ${spec.summary}`);
  return [
    'Usage: tick <job> [options]',
    '',
    'Jobs:',
    ...lines,
    '',
    'Options:',
    '  --from YYYY-MM-DD   first day (rollup). Default: yesterday',
    '  --to YYYY-MM-DD     last day (rollup). Default: yesterday',
    '  --month YYYY-MM     the month to bill (invoice-run). Required',
    '  --limit N           how many to examine (dunning). Default 500',
    '  --dry-run           create the work and do not execute it (invoice-run)',
    '',
    'One job per invocation. A second runner of the same job exits 3 and does nothing.',
  ].join('\n');
}

async function main(): Promise<number> {
  let parsed;
  try {
    parsed = parse(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    return 2;
  }

  const spec = JOBS[parsed.name] as JobSpec;
  const startedAt = new Date();

  try {
    const result = await withJobLock(spec.job, () => spec.run(parsed.args));
    process.stdout.write(
      `${JSON.stringify({
        job: parsed.name,
        lock: spec.job,
        status: 'ran',
        started_at: startedAt.toISOString(),
        finished_at: new Date().toISOString(),
        result,
      })}\n`,
    );
    return 0;
  } catch (err) {
    if (err instanceof JobLockBusy) {
      // Not a failure. Somebody else is doing it, which is what the lock is for.
      process.stdout.write(
        `${JSON.stringify({ job: parsed.name, lock: spec.job, status: 'already_running', message: err.message })}\n`,
      );
      return 3;
    }
    if (err instanceof UsageError) {
      process.stderr.write(`${err.message}\n`);
      return 2;
    }
    // No stack on stdout: a timer's journal is not the place for one, and a
    // stack can carry a connection string.
    process.stderr.write(
      `${JSON.stringify({ job: parsed.name, status: 'failed', error: err instanceof Error ? err.message : String(err) })}\n`,
    );
    return 1;
  }
}

main()
  .then(async (code) => {
    await closePools();
    process.exitCode = code;
  })
  .catch(async (err: unknown) => {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    await closePools();
    process.exitCode = 1;
  });
