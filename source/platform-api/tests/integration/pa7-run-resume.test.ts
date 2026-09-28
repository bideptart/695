// PA-7 / pack F1 and L4. Kill the invoice run and prove two things: no partial
// invoice is left behind, and a rerun produces the identical set.
//
// The kill is a real SIGKILL to a real child process, not a thrown error, so
// the transaction is torn down by the operating system the way it would be if
// the machine lost the process.
//
// Evidence host: throwaway mysql:8.0 container pa-test-int on 127.0.0.1:33620,
// on 134.119.214.215 ("215"). Never 104.194.8.181.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import {
  control,
  resetForPa7,
  seedCompanyOnPlan,
  seedDid,
  shutdown,
} from './pa7-support';
import { rows, type Row } from '../../src/db/query';
import { createOrResumeRun, executeRun } from '../../src/modules/invoices/run';

const CHILD = join(__dirname, 'pa7-run-child.ts');
const PERIOD = { start: '2026-08-01', end: '2026-08-31' };
const COMPANIES = 8;

interface Snapshot extends Row {
  uuid: string;
  company_uuid: string;
  total_micros: number;
  line_count: number;
}

interface SnapshotView {
  uuid: string;
  company_uuid: string;
  total_micros: number;
  line_count: number;
}

async function snapshot(): Promise<SnapshotView[]> {
  const found = await rows<Snapshot>(
    control(),
    `SELECT i.uuid, i.company_uuid, i.total_micros,
            (SELECT COUNT(*) FROM invoice_line l WHERE l.invoice_uuid = i.uuid) AS line_count
       FROM invoice i
      WHERE i.period_start = ? AND i.period_end = ?
      ORDER BY i.company_uuid`,
    [PERIOD.start, PERIOD.end],
  );
  return found.map((r) => ({
    uuid: r.uuid,
    company_uuid: r.company_uuid,
    total_micros: Number(r.total_micros),
    line_count: Number(r.line_count),
  }));
}

const TSX = join(__dirname, '..', '..', 'node_modules', 'tsx', 'dist', 'cli.mjs');

/**
 * tsx runs the script in a grandchild process, so killing the wrapper alone
 * leaves the real process alive holding its row locks. Everything here starts
 * its own process group and kills the group.
 */
function spawnChild(args: readonly string[]): ReturnType<typeof spawn> {
  return spawn(process.execPath, [TSX, CHILD, ...args], {
    env: process.env,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
}

function killGroup(child: ReturnType<typeof spawn>): void {
  if (child.pid !== undefined) {
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      // the group is already gone
    }
  }
  child.kill('SIGKILL');
}

/**
 * Waits until InnoDB reports no transaction open. A SIGKILLed client's
 * transaction is rolled back when the server notices the socket has gone, and
 * that is not instant, so the test waits for it instead of guessing at a delay.
 */
async function waitForNoOpenTransaction(timeoutMs = 30_000): Promise<void> {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const open = await rows<Row & { c: number }>(
      control(),
      `SELECT COUNT(*) AS c FROM information_schema.INNODB_TRX
        WHERE trx_mysql_thread_id <> CONNECTION_ID()`,
    );
    if (Number(open[0]!.c) === 0) return;
    if (Date.now() > until) throw new Error('a transaction from the killed process is still open');
    await new Promise((r) => setTimeout(r, 250));
  }
}

/** Runs the child, kills it once it reports the given number of fault points. */
function killAfter(faultPoint: string, count: number): Promise<{ built: string[]; marker: string | null }> {
  return new Promise((resolve, reject) => {
    const child = spawnChild([PERIOD.start, PERIOD.end, faultPoint, String(count)]);

    const built: string[] = [];
    let marker: string | null = null;
    let buffer = '';
    let stderr = '';

    child.stdout?.on('data', (chunk: Buffer) => {
      buffer += chunk.toString();
      let at = buffer.indexOf('\n');
      while (at !== -1) {
        const line = buffer.slice(0, at).trim();
        buffer = buffer.slice(at + 1);
        if (line.startsWith('AFTER-COMMIT') || line.startsWith('BEFORE-COMMIT')) {
          built.push(line);
          const [, seen] = line.split(' ');
          if (Number(seen) >= count) {
            marker = line;
            killGroup(child);
          }
        }
        at = buffer.indexOf('\n');
      }
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });

    child.on('exit', (code, signal) => {
      if (signal === 'SIGKILL' || marker !== null) resolve({ built, marker });
      else reject(new Error(`child exited ${code} without being killed: ${stderr}`));
    });

    setTimeout(() => {
      killGroup(child);
      reject(new Error(`child never reached ${faultPoint} ${count}: ${stderr}`));
    }, 60_000).unref();
  });
}

before(async () => {
  await resetForPa7();
  for (let i = 0; i < COMPANIES; i += 1) {
    const company = await seedCompanyOnPlan({
      name: `Resume Co ${i}`,
      monthlyPrice: 10 + i,
      licenses: 1 + (i % 3),
    });
    await seedDid({
      companyUuid: company.companyUuid,
      number: `+4420000000${i}`,
      monthlyCost: 1,
    });
  }
});

after(async () => {
  await shutdown();
});

describe('a kill between companies loses nothing and duplicates nothing', () => {
  it('resumes and reaches the same set as an uninterrupted run', async () => {
    const killed = await killAfter('after-commit', 3);
    assert.ok(killed.marker !== null, 'the child really was killed part way through');
    await waitForNoOpenTransaction();

    const partway = await snapshot();
    assert.equal(partway.length, 3, 'exactly the companies it finished before the kill');

    const states = await rows<Row & { state: string; c: number }>(
      control(),
      `SELECT state, COUNT(*) AS c FROM invoice_run_company GROUP BY state`,
    );
    const building = states.find((s) => s.state === 'building');
    assert.ok(
      building === undefined || Number(building.c) <= 1,
      'at most one company was mid-flight when the process died',
    );

    // Resume in this process, exactly as the resume endpoint does.
    const resumed = await createOrResumeRun({
      period: PERIOD,
      requestedBy: null,
      concurrency: 1,
    });
    assert.equal(resumed.created, false, 'a resume joins the existing run, it does not start a new one');
    const summary = await executeRun(resumed.runUuid, {});
    assert.equal(summary.status, 'complete');
    assert.equal(summary.failed, 0);

    const finished = await snapshot();
    assert.equal(finished.length, COMPANIES, 'every company ended up with exactly one invoice');

    const companies = finished.map((i) => i.company_uuid);
    assert.equal(new Set(companies).size, COMPANIES, 'no company was invoiced twice');

    // The three built before the kill are untouched, not rebuilt.
    for (const early of partway) {
      const still = finished.find((i) => i.company_uuid === early.company_uuid);
      assert.equal(still?.uuid, early.uuid, 'an invoice built before the kill kept its identity');
      assert.equal(still?.total_micros, early.total_micros);
    }

    // A third run changes nothing at all.
    const again = await executeRun(resumed.runUuid, {});
    assert.equal(again.built, COMPANIES);
    assert.deepEqual(await snapshot(), finished, 'rerunning produces the identical set');
  });
});

describe('a kill inside a company transaction leaves no partial invoice', () => {
  it('rolls the whole company back and rebuilds it on resume', async () => {
    // A fresh period so this test stands on its own.
    const period = { start: '2026-07-01', end: '2026-07-31' };
    const before = await rows<Row & { c: number }>(
      control(),
      'SELECT COUNT(*) AS c FROM invoice WHERE period_start = ?',
      [period.start],
    );
    assert.equal(Number(before[0]!.c), 0, 'the control: nothing exists for this period yet');

    const child = spawnChild([period.start, period.end, 'before-commit', '1']);

    const killedInside = await new Promise<string>((resolve, reject) => {
      let buffer = '';
      child.stdout?.on('data', (chunk: Buffer) => {
        buffer += chunk.toString();
        if (buffer.includes('BEFORE-COMMIT 1 ')) {
          const line = buffer.split('\n').find((l) => l.startsWith('BEFORE-COMMIT 1 '));
          killGroup(child);
          resolve(line ?? 'BEFORE-COMMIT 1');
        }
      });
      child.on('exit', (code) => {
        reject(new Error(`child exited ${code} before reaching the transaction`));
      });
      setTimeout(() => {
        killGroup(child);
        reject(new Error('child never opened a transaction'));
      }, 60_000).unref();
    });

    const victim = killedInside.split(' ')[2] as string;

    // Wait for the server to notice the socket has gone and roll the
    // transaction back. This is the moment the whole test is about.
    await waitForNoOpenTransaction();

    const partial = await rows<Row & { uuid: string }>(
      control(),
      'SELECT uuid FROM invoice WHERE period_start = ? AND company_uuid = ?',
      [period.start, victim],
    );
    assert.equal(partial.length, 0, 'the killed transaction left NO invoice behind');

    const orphanLines = await rows<Row & { c: number }>(
      control(),
      `SELECT COUNT(*) AS c FROM invoice_line l
        WHERE NOT EXISTS (SELECT 1 FROM invoice i WHERE i.uuid = l.invoice_uuid)`,
    );
    assert.equal(Number(orphanLines[0]!.c), 0, 'and no orphan lines');

    const resumed = await createOrResumeRun({ period, requestedBy: null, concurrency: 1 });
    const summary = await executeRun(resumed.runUuid, {});
    assert.equal(summary.status, 'complete');
    assert.equal(summary.built + summary.skipped, COMPANIES);

    const rebuilt = await rows<Row & { c: number }>(
      control(),
      'SELECT COUNT(*) AS c FROM invoice WHERE period_start = ? AND company_uuid = ?',
      [period.start, victim],
    );
    assert.equal(Number(rebuilt[0]!.c), 1, 'the company killed mid-transaction was rebuilt, once');
  });
});
