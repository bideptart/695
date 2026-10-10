import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PEOPLE_CSV_MAX_ROWS, PEOPLE_CSV_TEMPLATE, parseCsv, readPeopleCsv } from './people-csv';
import type { RoleChoice } from './invite-role';

const roles: RoleChoice[] = [
  { id: 'r-agent', name: 'Agent', custom: false, tier: 'agent' },
  { id: 'r-user', name: 'User', custom: false, tier: 'user' },
  { id: 'r-admin', name: 'Company Admin', custom: false, tier: 'company_admin' },
  { id: 'c-night', name: 'Night Desk', custom: true, tier: null },
];

test('the template reads back as one valid person', () => {
  const out = readPeopleCsv(PEOPLE_CSV_TEMPLATE, roles);
  assert.equal(out.errors.length, 0);
  assert.equal(out.people.length, 1);
  assert.equal(out.people[0].email, 'asha.rao@example.com');
  assert.equal(out.people[0].phone, '+15551230001');
  assert.equal(out.people[0].role?.id, 'r-agent');
});

test('parseCsv handles quotes, doubled quotes, CRLF and a BOM', () => {
  const rows = parseCsv('﻿a,b\r\n"x, y","say ""hi"""\r\n');
  assert.deepEqual(rows, [['a', 'b'], ['x, y', 'say "hi"']]);
});

test('semicolon and tab files work too', () => {
  const semi = readPeopleCsv('first_name;last_name;email\nAna;Diaz;ana@example.com', roles);
  assert.equal(semi.people.length, 1);
  const tab = readPeopleCsv('first_name\tlast_name\temail\nBo\tLi\tbo@example.com', roles);
  assert.equal(tab.people.length, 1);
});

test('friendly header names are accepted, in any order', () => {
  const out = readPeopleCsv('Email Address,Surname,First Name\nc@example.com,Kim,Cy', roles);
  assert.equal(out.people[0].first_name, 'Cy');
  assert.equal(out.people[0].last_name, 'Kim');
});

test('a file without the needed columns is refused with a reason', () => {
  const out = readPeopleCsv('name,mail\nAna,a@example.com', roles);
  assert.equal(out.people.length, 0);
  assert.match(out.errors[0].message, /first_name and email/);
});

test('an empty file is refused', () => {
  assert.equal(readPeopleCsv('  \n\n', roles).errors[0].message, 'The file is empty.');
});

test('bad rows are left out with their line number, good rows stay', () => {
  const text = [
    'first_name,last_name,email,phone',
    'Ann,Lee,ann@example.com,',
    ',Lee,nofirst@example.com,',
    'Ben,,nolast@example.com,',
    'Cat,Lee,not-an-email,',
    'Dan,Lee,dan@example.com,12345',
  ].join('\n');
  const out = readPeopleCsv(text, roles);
  assert.deepEqual(out.people.map((p) => p.email), ['ann@example.com']);
  assert.deepEqual(out.errors.map((e) => e.line), [3, 4, 5, 6]);
});

test('a repeated email, or one already on the form, is refused case-insensitively', () => {
  const text = 'first_name,last_name,email\nA,B,x@example.com\nC,D,X@Example.com\nE,F,taken@example.com';
  const out = readPeopleCsv(text, roles, new Set(['taken@example.com']));
  assert.equal(out.people.length, 1);
  assert.deepEqual(out.errors.map((e) => e.line), [3, 4]);
});

test('an administrator role in the file is never applied', () => {
  const out = readPeopleCsv('first_name,last_name,email,role\nA,B,a@example.com,Company Admin', roles);
  assert.equal(out.people.length, 1);
  assert.equal(out.people[0].role, null);
  assert.match(out.warnings.map((w) => w.message).join(' '), /administrator role/);
});

test('a company-made role is matched by name; an unknown role leaves it to the form', () => {
  const out = readPeopleCsv(
    'first_name,last_name,email,role\nA,B,a@example.com,night desk\nC,D,c@example.com,Wizard',
    roles,
  );
  assert.equal(out.people[0].role?.id, 'c-night');
  assert.equal(out.people[1].role, null);
  assert.match(out.warnings.map((w) => w.message).join(' '), /not found on this account/);
});

test('phone numbers are tidied, and the wrong length is refused', () => {
  const out = readPeopleCsv(
    'first_name,last_name,email,phone\nA,B,a@example.com,+1 (555) 123-0001\nC,D,c@example.com,123',
    roles,
  );
  assert.equal(out.people[0].phone, '+15551230001');
  assert.equal(out.errors[0].line, 3);
});

test('no more than the form allows are taken, and the rest are said out loud', () => {
  const lines = ['first_name,last_name,email'];
  for (let i = 0; i < PEOPLE_CSV_MAX_ROWS + 3; i += 1) lines.push(`P${i},Q,p${i}@example.com`);
  const out = readPeopleCsv(lines.join('\n'), roles);
  assert.equal(out.people.length, PEOPLE_CSV_MAX_ROWS);
  assert.match(out.warnings[0].message, /3 more were not added/);
});
