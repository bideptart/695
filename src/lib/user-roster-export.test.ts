import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRosterCsv, escapeCell } from './user-roster-export';

test('cells that a spreadsheet would run as a formula are made text', () => {
  assert.equal(escapeCell('=SUM(A1)'), `"'=SUM(A1)"`);
  assert.equal(escapeCell('+44 20'), `"'+44 20"`);
  assert.equal(escapeCell('@cmd'), `"'@cmd"`);
  assert.equal(escapeCell('-1'), `"'-1"`);
  assert.equal(escapeCell('Grace "Amazing" Hopper'), '"Grace ""Amazing"" Hopper"');
});

test('the screen\'s "—" placeholder is an empty cell, and number lists are joined', () => {
  assert.equal(escapeCell('—'), '""');
  assert.equal(escapeCell(['—']), '""');
  assert.equal(escapeCell(['2135550101', '', '3105550144']), '"2135550101 3105550144"');
  /* A number that starts with + is guarded like any other formula start. */
  assert.equal(escapeCell(['+12135550101', '+13105550144']), `"'+12135550101 +13105550144"`);
});

test('the file has a header row and CRLF line ends', () => {
  const csv = buildRosterCsv([
    { name: 'Grace Hopper', email: 'g@x', role: 'Agent', jobTitle: '', location: 'Head office', extension: '1002', numbers: ['+1213'], groups: [], addedOn: '2026-06-01' },
  ]);
  const lines = csv.split('\r\n');
  assert.equal(lines.length, 2);
  assert.match(lines[0], /^"Name","Email"/);
  assert.match(lines[1], /"Grace Hopper".*"'\+1213"/);
});
