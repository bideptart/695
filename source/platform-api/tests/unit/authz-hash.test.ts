import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { AUTHZ_HASH_ALGORITHM, AUTHZ_HASH_FILES } from '../../packages/authz/src';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { computeAuthzHash, readRecordedHash, filesIn } = require('../../packages/authz/hash.js') as {
  computeAuthzHash: (dir: string) => string;
  readRecordedHash: (dir: string) => string;
  filesIn: (dir: string) => string[];
};

const PKG = join(__dirname, '..', '..', 'packages', 'authz');
const SRC = join(PKG, 'src');

describe('packages/authz HASH', () => {
  it('matches the recorded value, so a vendored copy can be compared', () => {
    assert.equal(
      computeAuthzHash(SRC),
      readRecordedHash(PKG),
      'HASH is stale. Run: node packages/authz/hash.js --write',
    );
  });

  // Audit defect D-PA2-4: the hash used to cover four of the six files in src,
  // so index.ts and hash-manifest.ts were covered by nothing. It reads the
  // directory now, and the manifest says which files that is.
  it('covers EVERY file in src, and the manifest says which those are', () => {
    const onDisk = filesIn(SRC);
    assert.deepEqual([...onDisk].sort(), [...AUTHZ_HASH_FILES].sort());
    assert.equal(AUTHZ_HASH_ALGORITHM, 'sha256');
    assert.ok(onDisk.includes('index.ts'), 'index.ts is in src and must be hashed');
    assert.ok(onDisk.includes('hash-manifest.ts'), 'hash-manifest.ts is in src and must be hashed');
  });

  it('notices an edit to EITHER of the two files that used to be uncovered', () => {
    for (const name of ['index.ts', 'hash-manifest.ts']) {
      const path = join(SRC, name);
      const before = readFileSync(path, 'utf8');
      const baseline = computeAuthzHash(SRC);
      try {
        writeFileSync(path, `${before}\n// tampered\n`);
        assert.notEqual(computeAuthzHash(SRC), baseline, `${name} is not covered by the hash`);
      } finally {
        writeFileSync(path, before);
      }
      assert.equal(computeAuthzHash(SRC), baseline);
    }
  });

  it('changes when a decision file changes, and comes back when it is restored', () => {
    const path = join(SRC, 'decide.ts');
    const before = readFileSync(path, 'utf8');
    const baseline = computeAuthzHash(SRC);
    try {
      writeFileSync(path, `${before}\n// tampered\n`);
      assert.notEqual(computeAuthzHash(SRC), baseline, 'the hash did not notice an edit');
    } finally {
      writeFileSync(path, before);
    }
    assert.equal(computeAuthzHash(SRC), baseline);
  });

  it('is not disturbed by CRLF line endings', () => {
    const path = join(SRC, 'types.ts');
    const before = readFileSync(path, 'utf8');
    const baseline = computeAuthzHash(SRC);
    try {
      writeFileSync(path, before.replace(/\n/g, '\r\n'));
      assert.equal(computeAuthzHash(SRC), baseline);
    } finally {
      writeFileSync(path, before);
    }
  });
});
