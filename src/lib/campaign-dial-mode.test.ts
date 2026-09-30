import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  dialModeLabel,
  dialModeSentence,
  dialModeTitle,
  knownDialMode,
  openingDialMethod,
  savedDialMethodForUpsert,
} from './campaign-dial-mode';

/* The live campaign this was written for: "Sajid kapadia", saved
   PREDICTIVE, opened for editing on the Preview card (13 Sep 2026). */
const SAJID = 'PREDICTIVE';

test('the mode reads as a title and a sentence, and says nothing when unknown', () => {
  assert.equal(dialModeTitle('PREDICTIVE'), 'Predictive dialler');
  assert.equal(dialModeTitle('preview'), 'Preview dialler');
  assert.equal(dialModeTitle('INBOUND'), 'Inbound campaign');
  assert.equal(dialModeTitle(''), '');
  assert.match(dialModeSentence('PREDICTIVE'), /dials ahead of the agents/);
  assert.match(dialModeSentence('PREVIEW'), /place the call themselves/);
  assert.equal(dialModeSentence('SOMETHING'), '');
});

test('a mode the product has is recognised, whatever the casing', () => {
  assert.equal(knownDialMode('predictive'), 'PREDICTIVE');
  assert.equal(knownDialMode('  Inbound '), 'INBOUND');
  assert.equal(dialModeLabel('PREDICTIVE'), 'Predictive');
  assert.equal(dialModeLabel('PROGRESSIVE'), 'Progressive');
});

test('anything else is unknown, not Preview', () => {
  assert.equal(knownDialMode(undefined), '');
  assert.equal(knownDialMode(''), '');
  assert.equal(knownDialMode('POWER'), '');
  assert.equal(dialModeLabel(null), '');
});

test('a new campaign opens on Preview', () => {
  assert.equal(openingDialMethod({ isEditMode: false }), 'PREVIEW');
  assert.equal(openingDialMethod({ isEditMode: false, campaignDialMethod: SAJID }), 'PREVIEW');
});

test('editing opens on the campaign own mode', () => {
  assert.equal(openingDialMethod({ isEditMode: true, campaignDialMethod: SAJID }), 'PREDICTIVE');
});

test('editing shows nothing while the mode is still unknown', () => {
  /* The list row handed to the drawer does not always carry dialMethod. Before
     this, that gap read as Preview and lit the wrong card. */
  assert.equal(openingDialMethod({ isEditMode: true, campaignDialMethod: undefined }), '');
});

test('a save on an existing campaign keeps the mode it already had', () => {
  assert.equal(
    savedDialMethodForUpsert({
      isEdit: true,
      savedDialMethod: SAJID,
      chosenDialMethod: 'PREVIEW',
      formDialMethod: 'PREVIEW',
    }),
    'PREDICTIVE',
  );
});

test('a save on an existing campaign never falls back to Preview', () => {
  assert.equal(
    savedDialMethodForUpsert({
      isEdit: true,
      savedDialMethod: undefined,
      chosenDialMethod: undefined,
      formDialMethod: undefined,
    }),
    '',
  );
});

test('with the campaign mode missing, the form value stands in', () => {
  assert.equal(
    savedDialMethodForUpsert({ isEdit: true, savedDialMethod: '', formDialMethod: 'INBOUND' }),
    'INBOUND',
  );
});

test('creating may fall back to Preview', () => {
  assert.equal(savedDialMethodForUpsert({ isEdit: false }), 'PREVIEW');
  assert.equal(
    savedDialMethodForUpsert({ isEdit: false, chosenDialMethod: 'PREDICTIVE' }),
    'PREDICTIVE',
  );
});
