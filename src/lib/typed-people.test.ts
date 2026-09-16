import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  looksLikePhone,
  parsePastedPeople,
  typedPeopleToCsv,
  usablePeopleRows,
} from './typed-people';

test('a number is recognised however it was written, and a label is not', () => {
  assert.equal(looksLikePhone('+91 98765 43210'), true);
  assert.equal(looksLikePhone('(205) 555-0142'), true);
  assert.equal(looksLikePhone('919876543210'), true);
  assert.equal(looksLikePhone('John Doe'), false);
  assert.equal(looksLikePhone('12345'), false);
});

test('a pasted block becomes one row per person, whichever column holds the number', () => {
  assert.deepEqual(parsePastedPeople('John Doe\t+91 98765 43210\nSK Good,+1 442 212 9488'), [
    { name: 'John Doe', phone: '+91 98765 43210' },
    { name: 'SK Good', phone: '+1 442 212 9488' },
  ]);

  /* A sheet copied the other way round is as common as this one. */
  assert.deepEqual(parsePastedPeople('+12565550109, Saurabh Kumar'), [
    { name: 'Saurabh Kumar', phone: '+12565550109' },
  ]);

  /* Bare numbers and bare names both survive; the missing half is typed in. */
  assert.deepEqual(parsePastedPeople('+12055550142\nDentist'), [
    { name: '', phone: '+12055550142' },
    { name: 'Dentist', phone: '' },
  ]);
});

test('only rows with a number are sent, and an unnamed number is filed under itself', () => {
  const rows = [
    { name: 'John Doe', phone: '+91 98765 43210' },
    { name: 'No Number Yet', phone: '  ' },
    { name: '', phone: '+12055550142' },
    { name: 'Ana Maria de Souza', phone: '+5511999998888' },
  ];

  assert.equal(usablePeopleRows(rows).length, 3);
  assert.equal(
    typedPeopleToCsv(rows),
    [
      'firstName,lastName,email,phone',
      'John,Doe,,+91 98765 43210',
      '+12055550142,,,+12055550142',
      'Ana,Maria de Souza,,+5511999998888',
    ].join('\n'),
  );
});

test('a comma in a name cannot break the file it is written into', () => {
  assert.equal(
    typedPeopleToCsv([{ name: 'Smith, John', phone: '+15550100' }]),
    'firstName,lastName,email,phone\n"Smith,",John,,+15550100',
  );
});
