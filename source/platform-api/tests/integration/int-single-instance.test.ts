// One runner at a time, for the jobs that move a customer's money or state.
//
// Both PA-7 and PA-8 flagged this as missing. What is proved here:
//   a second runner is REFUSED, not queued
//   a crashed holder's lock is released, so the next run is not blocked for ever
//   the lock is released when the work throws
//   two DIFFERENT jobs do not block each other, which is the control
//   the five tick endpoints answer 409 rather than doing the work twice
//
// Evidence host: 134.119.214.215 ("215"), throwaway container pa-test-int on
// 127.0.0.1:33620. Never 104.194.8.181, never ucaas-mysql, never c12-rehearsal.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import {
  call,
  makeAdminAndSignIn,
  resetDatabases,
  shutdown,
  startServer,
  TEST_DB,
  type TestAdmin,
  type TestServer,
} from './harness';
import {
  acquireJobLock,
  jobIsRunning,
  JobLockBusy,
  lockName,
  withJobLock,
  JOB_NAMES,
  type JobName,
} from '../../src/core/single-instance';

const REPO = join(__dirname, '..', '..');

describe('the single-instance lock (host: 215, container pa-test-int)', () => {
  before(async () => {
    await resetDatabases();
  });
  after(async () => {
    await shutdown();
  });

  it('names the lock after the schema, so two stacks on one server do not fight', () => {
    const name = lockName('dunning.tick');
    assert.ok(name.includes(TEST_DB.control), `the schema is not in the lock name: ${name}`);
    assert.ok(name.length <= 64, 'MySQL refuses a lock name longer than 64 characters');
    // Every job has its own name, or one job would block another.
    const names = new Set(JOB_NAMES.map((j) => lockName(j)));
    assert.equal(names.size, JOB_NAMES.length);
  });

  it('REFUSES a second runner rather than queueing it', async () => {
    const first = await acquireJobLock('dunning.tick');
    assert.ok(first !== null, 'the first runner did not get the lock');
    try {
      const startedAt = Date.now();
      const second = await acquireJobLock('dunning.tick');
      const waited = Date.now() - startedAt;
      assert.equal(second, null, 'a second runner took the same lock');
      assert.ok(waited < 1000, `it waited ${String(waited)}ms, which means it queued rather than refused`);

      await assert.rejects(
        () => withJobLock('dunning.tick', async () => 'should not run'),
        (err: unknown) => err instanceof JobLockBusy && err.code === 'JOB_ALREADY_RUNNING',
        'withJobLock should throw JobLockBusy, not run the work',
      );
    } finally {
      await first.release();
    }

    // CONTROL: once the first runner is done, the next one gets it. Without
    // this the refusals above could just be a lock nobody can ever take.
    const third = await acquireJobLock('dunning.tick');
    assert.ok(third !== null, 'the lock was never released');
    await third.release();
  });

  it('CONTROL: a different job is not blocked by this one', async () => {
    const dunning = await acquireJobLock('dunning.tick');
    assert.ok(dunning !== null);
    try {
      const rollup = await acquireJobLock('rollup.collect');
      assert.ok(rollup !== null, 'one job blocked a different one');
      await rollup.release();
    } finally {
      await dunning.release();
    }
  });

  it('releases the lock when the work throws', async () => {
    await assert.rejects(
      () =>
        withJobLock('fraud.tick', async () => {
          throw new Error('the job failed halfway through');
        }),
      /halfway through/,
    );
    assert.equal(await jobIsRunning('fraud.tick'), false, 'a failed job kept its lock');
    const after = await acquireJobLock('fraud.tick');
    assert.ok(after !== null);
    await after.release();
  });

  it('a CRASHED holder releases its lock: the next runner is not blocked for ever', async () => {
    // A real child process, really killed. Nothing in the parent releases this
    // lock; MySQL does, when the killed process's connection drops.
    const child = spawn(
      process.execPath,
      [
        // tsx's own ESM entry, not the .bin shim: node would read that as CommonJS.
        join(REPO, 'node_modules', 'tsx', 'dist', 'cli.mjs'),
        join(REPO, 'tests', 'fixtures', 'lock-holder.ts'),
        'invoice.run',
      ],
      {
        cwd: REPO,
        env: { ...process.env },
        stdio: ['ignore', 'pipe', 'pipe'],
        // Its own process group. tsx runs the script in a child of its own, so
        // killing the tsx process alone leaves the grandchild — and its database
        // connection, and therefore the lock — alive.
        detached: true,
      },
    );

    const held = await new Promise<boolean>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error('the child never said it had the lock'));
      }, 30_000);
      child.stdout.on('data', (chunk: Buffer) => {
        if (chunk.toString('utf8').includes('HELD')) {
          clearTimeout(timer);
          resolve(true);
        }
      });
      child.on('error', reject);
    });
    assert.equal(held, true);
    assert.equal(await jobIsRunning('invoice.run'), true, 'the child does not actually hold it');

    // SIGKILL to the whole group: no handler runs, nothing is cleaned up,
    // exactly like a crash, and the process actually holding the lock dies too.
    process.kill(-(child.pid as number), 'SIGKILL');
    await new Promise<void>((resolve) => child.on('exit', () => { resolve(); }));
    child.stdout.destroy();
    child.stderr.destroy();

    // MySQL notices the dropped connection. Give it a moment, then take it.
    let taken = null;
    for (let attempt = 0; attempt < 40 && taken === null; attempt += 1) {
      taken = await acquireJobLock('invoice.run');
      if (taken === null) await new Promise((r) => setTimeout(r, 250));
    }
    assert.ok(taken !== null, 'a crashed holder blocked the job for ever');
    await taken.release();
  });
});

describe('the tick endpoints refuse a second runner with 409 (host: 215)', () => {
  let server: TestServer;
  let owner: TestAdmin;

  before(async () => {
    await resetDatabases();
    server = await startServer();
    owner = await makeAdminAndSignIn(server, {
      email: 'lock-owner@example.test',
      roleKey: 'platform_owner',
    });
  });

  after(async () => {
    await server.stop();
    await shutdown();
  });

  // Every job that a timer will one day start, and the route that starts it.
  const ROUTES: { job: JobName; method: 'post'; path: string; body: unknown }[] = [
    { job: 'dunning.tick', method: 'post', path: '/dunning/tick', body: {} },
    { job: 'fraud.tick', method: 'post', path: '/fraud/tick', body: {} },
    { job: 'report.tick', method: 'post', path: '/reports/schedules/tick', body: {} },
    {
      job: 'rollup.collect',
      method: 'post',
      path: '/rollups/collect',
      body: { from: '2026-09-01', to: '2026-09-01', include_tenants: false },
    },
    { job: 'invoice.run', method: 'post', path: '/invoices/runs', body: { month: '2026-08' } },
  ];

  for (const route of ROUTES) {
    it(`${route.path} answers 409 while ${route.job} is held elsewhere`, async () => {
      const held = await acquireJobLock(route.job);
      assert.ok(held !== null, 'the test could not take the lock it needs');
      try {
        const res = await call<{ error: { code: string; message: string } }>(
          server,
          'POST',
          route.path,
          { token: owner.token, body: route.body },
        );
        assert.equal(res.status, 409, `${route.path} did the work anyway`);
        assert.equal(res.body.error.code, 'JOB_ALREADY_RUNNING');
        assert.match(res.body.error.message, /refused, not queued/);
        // The gate let it through: this is the job refusing, not the permission.
        assert.equal(res.headers.get('x-platform-gate'), 'allow');
      } finally {
        await held.release();
      }
    });
  }

  // CONTROL: with nothing holding the lock, the same call is not a 409.
  it('CONTROL: the same calls are not 409 when nothing holds the lock', async () => {
    for (const route of ROUTES) {
      const res = await call(server, 'POST', route.path, { token: owner.token, body: route.body });
      assert.notEqual(res.status, 409, `${route.path} answered 409 with no lock held`);
    }
  });
});
