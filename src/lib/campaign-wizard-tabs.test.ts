import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  errorFieldPaths,
  firstTabForPaths,
  firstTabWithError,
  tabKeyForField,
  tabsWithErrors,
} from './campaign-wizard-tabs';

test('a plain field name maps to its step', () => {
  assert.equal(tabKeyForField('name'), 'BASIC_INFORMATION');
  assert.equal(tabKeyForField('groupId'), 'BASIC_INFORMATION');
  assert.equal(tabKeyForField('members'), 'AGENTS');
  assert.equal(tabKeyForField('agentDisposition'), 'SETTING');
  assert.equal(tabKeyForField('startDate'), 'SETTING_PERMISSION');
  assert.equal(tabKeyForField('greetings'), 'INBOUND');
});

test('a nested path maps by its root', () => {
  assert.equal(
    tabKeyForField('settings.operational_hours.regional.timezone.value'),
    'SETTING_PERMISSION',
  );
  assert.equal(tabKeyForField('dialerSetting.preview_time'), 'SETTING');
  assert.equal(tabKeyForField('agentDisposition[0].disposition.name'), 'SETTING');
  assert.equal(tabKeyForField('script.value'), 'AGENTS');
});

test('an unknown field claims no step rather than guessing one', () => {
  assert.equal(tabKeyForField('somethingNobodyOwns'), null);
  assert.equal(tabKeyForField(''), null);
});

test('the error tree is walked down to the leaves that carry a message', () => {
  const errors = {
    name: { type: 'required', message: 'Campaign name is required' },
    settings: {
      operational_hours: {
        regional: {
          timezone: { value: { type: 'required', message: 'Timezone is required' } },
        },
      },
    },
    dialerSetting: { preview_time: { message: 'Preview time is required' } },
  };
  assert.deepEqual(errorFieldPaths(errors).sort(), [
    'dialerSetting.preview_time',
    'name',
    'settings.operational_hours.regional.timezone.value',
  ]);
});

test('the steps holding errors come back in wizard order', () => {
  const errors = {
    greetings: { welcome: { value: { value: { message: 'Choose the greeting' } } } },
    name: { message: 'Campaign name is required' },
    dialerSetting: { wrapup_time: { message: 'Wrap-up time is required' } },
  };
  assert.deepEqual(tabsWithErrors(errors), ['BASIC_INFORMATION', 'SETTING', 'INBOUND']);
  assert.equal(firstTabWithError(errors), 'BASIC_INFORMATION');
});

test('a clean form lights up nothing', () => {
  assert.deepEqual(tabsWithErrors({}), []);
  assert.equal(firstTabWithError(undefined), null);
});

test('yup inner paths choose the earliest step to land on', () => {
  assert.equal(firstTabForPaths(['greetings.welcome.value.value', 'members']), 'AGENTS');
  assert.equal(firstTabForPaths([undefined, 'dialerSetting.preview_time']), 'SETTING');
  assert.equal(firstTabForPaths([]), null);
});
