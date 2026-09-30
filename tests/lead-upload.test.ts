/* T4 (10 Sep): the lead upload's columns.
 *
 * The web has no column gate of its own - contact-api validates the headers
 * (validateUploadHeaders) and drops columns it does not know - so what the
 * website owns is the sample file it hands out and the words beside the file
 * box. Both are proven here: the sample's header is exactly
 * firstName,lastName,email,phone,skill (+ the consent columns), the skill
 * cell is optional (two of the four rows leave it blank), and the dialog's
 * copy names the same five columns. The server's per-row rejections are
 * covered in src/lib/upload-row-errors.test.ts. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/* The runner cds to the repo root; the bundle's own __dirname is tests/.build. */
const root = process.cwd();
const read = (relative: string) => fs.readFileSync(path.join(root, relative), 'utf8');

const parseCsv = (text: string) => {
  const lines = text.trim().split(/\r?\n/);
  const header = lines[0].split(',').map((cell) => cell.trim());
  const rows = lines.slice(1).map((line) => {
    const cells = line.split(',').map((cell) => cell.trim());
    return Object.fromEntries(header.map((name, index) => [name, cells[index] ?? '']));
  });
  return { header, rows };
};

const LEAD_COLUMNS = ['firstName', 'lastName', 'email', 'phone', 'skill'];

test('the lead sample leads with firstName,lastName,email,phone,skill', () => {
  const { header, rows } = parseCsv(read('src/assets/json/sampleLeadCSVFile.csv'));
  assert.deepEqual(header.slice(0, 5), LEAD_COLUMNS);
  /* consent columns follow; nothing else */
  assert.deepEqual(header.slice(5), ['consent', 'consentDate', 'consentSource']);
  assert.equal(rows.length, 4);
  for (const row of rows) {
    assert.match(row.phone, /^\d{11,12}$/, `phone in ${JSON.stringify(row)}`);
    assert.ok(row.firstName && row.lastName && row.email);
  }
});

test('skill is optional: named on some rows, blank on others, never required', () => {
  const { rows } = parseCsv(read('src/assets/json/sampleLeadCSVFile.csv'));
  const named = rows.filter((row) => row.skill);
  const blank = rows.filter((row) => !row.skill);
  assert.deepEqual(named.map((row) => row.skill), ['Spanish', 'Billing']);
  assert.equal(blank.length, 2);
});

test('a lead file without a skill column at all is the old contact sample, still valid', () => {
  const { header } = parseCsv(read('src/assets/json/sampleCSVFIle.csv'));
  assert.ok(header.includes('phone'));
  assert.ok(!header.includes('skill'));
  /* every column of the old sample is still a column the lead sample knows, apart from consent extras */
  for (const column of header) {
    assert.ok(
      LEAD_COLUMNS.includes(column) || column.startsWith('consent'),
      `unexpected column ${column} in the contact sample`,
    );
  }
});

test('the dialog names the five columns and says the skill cell may be empty', () => {
  const source = read('src/pages/leads/upload-contacts.tsx/index.tsx');
  assert.match(source, /Columns: firstName, lastName, email, phone, skill\./);
  assert.match(source, /Leave the cell empty for a lead anyone can take\./);
  /* leads get the lead sample; contacts keep the plain one */
  assert.match(source, /isLead \? sampleLeadCSVFile : sampleCSVFIle/);
  /* the row errors are read from both the success body and the error */
  assert.match(source, /readUploadRowErrors\(data\)/);
  assert.match(source, /readUploadRowErrors\(error\)/);
});
