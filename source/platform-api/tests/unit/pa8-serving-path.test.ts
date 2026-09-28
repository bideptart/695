// The test that matters most in this lane.
//
// Pack scenario L1 says reporting fan-out across 83 tenant databases is the
// single most likely way to take the phone system down. The design answer is
// that a serving endpoint never opens a tenant database. This test walks the
// static import graph and fails if any serving file can reach the collector,
// and it keeps the tenant pool behind a short, named allow list.

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, it } from 'node:test';

const SRC = resolve(__dirname, '..', '..', 'src');

function resolveImport(fromFile: string, specifier: string): string | null {
  if (!specifier.startsWith('.')) return null;
  const base = resolve(dirname(fromFile), specifier);
  for (const candidate of [`${base}.ts`, join(base, 'index.ts')]) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function importsOf(file: string): string[] {
  const body = readFileSync(file, 'utf8');
  const out: string[] = [];
  const pattern = /(?:^|\n)\s*(?:import|export)[\s\S]*?from\s+['"]([^'"]+)['"]/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(body)) !== null) {
    const resolved = resolveImport(file, match[1] as string);
    if (resolved !== null) out.push(resolved);
  }
  return out;
}

/** Everything a file can reach, following relative imports only. */
function closure(entry: string): Set<string> {
  const seen = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.pop() as string;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const next of importsOf(file)) queue.push(next);
  }
  return seen;
}

const COLLECTOR = join(SRC, 'modules', 'rollups', 'collector.ts');
const TENANT_POOL = join(SRC, 'modules', 'rollups', 'tenant-pool.ts');

/** Files that serve a report, a dashboard or a fact to a caller. */
const SERVING_ENTRIES = [
  join(SRC, 'modules', 'rollups', 'index.ts'),
  join(SRC, 'modules', 'rollups', 'facts.ts'),
  join(SRC, 'modules', 'reports', 'index.ts'),
  join(SRC, 'modules', 'reports', 'definitions.ts'),
  join(SRC, 'modules', 'carrierquality', 'index.ts'),
];

/**
 * The only files allowed to touch the tenant pool at all. The support console
 * is on this list because its single-company read is bounded and goes through
 * the same ceiling; a report is not, because a report fans out.
 */
const TENANT_POOL_ALLOWED = [
  join(SRC, 'modules', 'rollups', 'collector.ts'),
  join(SRC, 'modules', 'rollups', 'tenant-pool.ts'),
  join(SRC, 'modules', 'support', 'tenant-peek.ts'),
  join(SRC, 'modules', 'provisioning', 'steps.ts'),
];

describe('the serving path never reaches the tenant collector', () => {
  it('has the files this test depends on', () => {
    assert.ok(existsSync(COLLECTOR), 'collector.ts is missing: this test would pass vacuously');
    assert.ok(existsSync(TENANT_POOL), 'tenant-pool.ts is missing');
    for (const entry of SERVING_ENTRIES) {
      assert.ok(existsSync(entry), `${relative(SRC, entry)} is missing`);
    }
  });

  for (const entry of SERVING_ENTRIES) {
    it(`${relative(SRC, entry)} cannot reach the collector`, () => {
      const reachable = closure(entry);
      assert.equal(
        reachable.has(COLLECTOR),
        false,
        `${relative(SRC, entry)} can reach the tenant collector. A report must never fan out across tenant databases.`,
      );
      assert.equal(
        reachable.has(TENANT_POOL),
        false,
        `${relative(SRC, entry)} can reach the tenant pool. Serving endpoints read fact tables only.`,
      );
    });
  }

  it('is a test that can fail: a file that does import the collector is seen', () => {
    // The control. rollups/run.ts is the module that runs the collector on purpose.
    const runModule = join(SRC, 'modules', 'rollups', 'run.ts');
    assert.ok(existsSync(runModule));
    assert.equal(
      closure(runModule).has(COLLECTOR),
      true,
      'the import walker found nothing in a file that certainly imports the collector, so it proves nothing',
    );
  });

  it('only a named few files may touch the tenant pool', () => {
    const offenders: string[] = [];
    const stack = [join(SRC, 'modules', 'index.ts')];
    const everything = new Set<string>();
    while (stack.length > 0) {
      const file = stack.pop() as string;
      if (everything.has(file)) continue;
      everything.add(file);
      for (const next of importsOf(file)) stack.push(next);
    }
    for (const file of everything) {
      if (TENANT_POOL_ALLOWED.includes(file)) continue;
      if (importsOf(file).includes(TENANT_POOL)) offenders.push(relative(SRC, file));
    }
    assert.deepEqual(
      offenders,
      [],
      `these files import the tenant pool and are not on the allow list: ${offenders.join(', ')}`,
    );
  });

  it('the allow list names files that exist, so it cannot rot into a no-op', () => {
    for (const file of TENANT_POOL_ALLOWED) {
      assert.ok(existsSync(file), `${relative(SRC, file)} is on the allow list and does not exist`);
    }
  });
});
