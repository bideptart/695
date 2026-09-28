import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { loadMigrations, setDirectory } from '../../src/db/migrator';

/** Walks the text tracking quote state, which a regular expression cannot do. */
function semicolonsInsideStrings(sql: string): string[] {
  const found: string[] = [];
  let inString = false;
  let current = '';
  const body = sql
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('--'))
    .join('\n');
  for (const ch of body) {
    if (ch === "'") {
      if (inString && current.includes(';')) found.push(current);
      inString = !inString;
      current = '';
      continue;
    }
    if (inString) current += ch;
  }
  return found;
}

// PA-6 owns migrations 100-199. Two sibling lanes number theirs elsewhere, so
// the numbers have gaps, and the runner has to cope with that.
describe('the migration runner and PA-6’s numbers', () => {
  const migrations = loadMigrations('control');
  const mine = migrations.filter((m) => Number(m.version) >= 100 && Number(m.version) <= 199);

  it('finds this lane’s seven migrations', () => {
    assert.equal(mine.length, 7);
    assert.deepEqual(
      mine.map((m) => m.version),
      ['100', '101', '102', '103', '104', '105', '106'],
    );
  });

  it('copes with the gap between 006 and 100 and keeps them in order', () => {
    const versions = migrations.map((m) => m.version);
    const at006 = versions.indexOf('006');
    const at100 = versions.indexOf('100');
    assert.ok(at006 >= 0 && at100 > at006, 'a gap in the numbering must not reorder the files');
    // Control: the numbers really are not consecutive, so the check above means something.
    assert.equal(versions.includes('007'), false);
  });

  it('every one of them has an up section and a down section', () => {
    for (const m of mine) {
      assert.ok(m.up.length > 0, `${m.name} has no up statements`);
      assert.ok(m.down.length > 0, `${m.name} has no down statements`);
    }
  });

  it('splits a trigger body on the separator the file names, not on its semicolons', () => {
    const triggerFiles = mine.filter((m) => m.up.some((s) => s.includes('CREATE TRIGGER')));
    assert.ok(triggerFiles.length >= 3, 'the immutability triggers should be here');
    for (const m of triggerFiles) {
      for (const statement of m.up) {
        if (!statement.includes('CREATE TRIGGER')) continue;
        assert.ok(statement.includes('END'), `${m.name}: a trigger body was cut in half`);
        assert.ok(statement.includes('SIGNAL'), `${m.name}: a trigger lost its refusal`);
      }
    }
  });

  // Control: a file with no separator directive still splits on semicolons.
  it('control: a file without the directive still splits on semicolons', () => {
    const plain = migrations.find((m) => m.version === '101');
    assert.ok(plain);
    assert.equal(readFileSync(plain.path, 'utf8').includes('\nDELIMITER '), false);
    assert.ok(plain.up.length >= 2, 'two CREATE TABLE statements should have come out separately');
    for (const statement of plain.up) {
      assert.equal(statement.includes(';'), false, 'a statement should not carry a separator');
    }
  });

  // The directive is `DELIMITER $$`, the one the merged runner supports. This
  // lane was written against `-- migrate:delimiter $$`; the files were converted
  // at the integration merge and the statements they produce are identical.
  it('refuses a migration whose statements would run as one blob', () => {
    const withDirective = mine.filter((m) => readFileSync(m.path, 'utf8').includes('\nDELIMITER $$'));
    assert.equal(withDirective.length, 3, '100, 102 and 104 hold triggers');
    for (const m of withDirective) {
      for (const statement of m.up) {
        assert.equal(statement.endsWith('$$'), false, 'the separator should have been consumed');
      }
    }
  });

  // EVERY migration, not just this lane's. Migration 402 was written with a
  // semicolon inside a COMMENT string, the splitter cut the ALTER in half, and
  // the whole integration suite failed with a MySQL syntax error. This check
  // existed and was scoped to 100-199, so it could not see it.
  it('no statement in a semicolon-separated file hides a semicolon in a string', () => {
    for (const m of migrations) {
      const body = readFileSync(m.path, 'utf8');
      if (body.includes('\nDELIMITER $$')) continue;
      assert.deepEqual(
        semicolonsInsideStrings(body),
        [],
        `${m.name} has a semicolon inside a string literal, which the splitter would cut`,
      );
    }
    // The control: the checker can find one when there is one.
    assert.deepEqual(
      semicolonsInsideStrings("ALTER TABLE t ADD COLUMN c INT COMMENT 'one; two';"),
      ['one; two'],
      'the checker cannot see a semicolon in a string, so the zeros above mean nothing',
    );
  });

  it('the down of every PA-6 migration drops what its up created', () => {
    for (const m of mine) {
      const created = [...readFileSync(m.path, 'utf8').matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g)].map(
        (match) => match[1],
      );
      for (const table of created) {
        assert.ok(
          m.down.some((s) => s.includes(`DROP TABLE IF EXISTS ${String(table)}`)),
          `${m.name} creates ${String(table)} and does not drop it`,
        );
      }
    }
  });

  it('the migration files really are where the runner looks', () => {
    const dir = setDirectory('control');
    assert.ok(mine.every((m) => m.path.startsWith(dir)));
    assert.ok(readFileSync(join(dir, '100_rate_card_versions.sql'), 'utf8').length > 0);
  });
});
