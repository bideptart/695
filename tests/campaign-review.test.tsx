/* T2 (10 Sep): the Review step names the pacing numbers and Automatic Answer.
 *
 * The step is rendered to static HTML with react-dom/server inside a real
 * react-hook-form provider holding the values the wizard would hold, and a
 * real react-query client (the calling-rules query stays pending, which is
 * the state the screen is in for its first paint). @/services/api is the stub
 * in tests/campaign-stubs/api.cjs. No browser, no DOM library. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FormProvider, useForm } from 'react-hook-form';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Review from '../src/pages/auto-dialer/campaign/add-edit-campaign/review';
import { DIALER_TYPE } from '../src/pages/auto-dialer/campaign/add-edit-campaign/consts';

const Harness = ({ values, dialMethod }: { values: any; dialMethod: string }) => {
  const form = useForm<any>({ defaultValues: values });
  return (
    <FormProvider {...form}>
      <Review dialMethod={dialMethod} groupList={[]} />
    </FormProvider>
  );
};

const render = (values: any, dialMethod: string) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const html = renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <Harness values={values} dialMethod={dialMethod} />
    </QueryClientProvider>,
  );
  client.clear();
  /* The text a person reads, entities decoded. */
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ');
};

/* What the wizard holds after Calling rules for the T2 run: predictive, the
   pacing numbers changed from their defaults so a default cannot pass for a
   read value, Automatic Answer on at 2 s. */
const PREDICTIVE_VALUES = {
  name: 'Predictive dialer test 215',
  callerId: [{ label: '+12135103420', value: '+12135103420' }],
  groupId: [],
  members: [{ label: 'sushil yadav', value: '1000' }],
  startDate: '2026-09-10',
  endDate: '2026-10-10',
  dialerSetting: {
    max_attempt_per_record: 3,
    default_retry_period: 2,
    default_retry_period_type: 'min',
    max_ring_time: 30,
    ringing_agent_time: 30,
    compliance_abandon_seconds: 2,
    max_calls_per_agent: 4,
    target_abandon_rate: 5,
    min_agents_for_predictive: 7,
    max_lines: 12,
    dial_ahead: true,
    auto_answering: { enabled: true, timeout: 2 },
    wrapup_time: 30,
    wrapup_mode: 'MANDATORY_TIMEOUT',
    wait_after_call: 0,
  },
  settings: { operational_hours: { regional: { timezone: { value: 'America/New_York' } }, value: {} } },
};

test('a predictive campaign\'s Calling rules block names each pacing number', () => {
  const text = render(PREDICTIVE_VALUES, DIALER_TYPE.PREDICTIVE);
  assert.match(text, /Calling rules/);
  /* max calls per free agent */
  assert.match(text, /up to 4 calls per free agent/);
  /* abandon cap, and the seconds after which a customer counts as abandoned */
  assert.match(text, /abandon cap 5%/);
  assert.match(text, /counts as abandoned after 2 s waiting/);
  /* agents needed before dialling ahead */
  assert.match(text, /once 7 or more are active/);
  /* the line ceiling */
  assert.match(text, /at most 12 lines at once/);
  /* the ring and compliance line that precedes them */
  assert.match(text, /Rings the customer for 30 s and an agent for 30 s; an answered customer waits no more than 2 s/);
});

test('Automatic Answer on at 2 s is said in words', () => {
  const text = render(PREDICTIVE_VALUES, DIALER_TYPE.PREDICTIVE);
  assert.match(text, /Automatic Answer: the agent's phone answers each campaign call by itself after 2 s\./);
  assert.doesNotMatch(text, /Automatic Answer: off/);
});

test('Automatic Answer off, dial-ahead off and no line ceiling read as such', () => {
  const text = render(
    {
      ...PREDICTIVE_VALUES,
      dialerSetting: {
        ...PREDICTIVE_VALUES.dialerSetting,
        auto_answering: { enabled: false, timeout: 2 },
        dial_ahead: false,
        max_lines: 0,
      },
    },
    DIALER_TYPE.PREDICTIVE,
  );
  assert.match(text, /Automatic Answer: off; agents answer each campaign call themselves\./);
  assert.match(text, /Dials only for agents free right now, up to 4 calls each\./);
  assert.match(text, /no line ceiling/);
});

test('a preview campaign carries no pacing line and no Automatic Answer line', () => {
  const text = render(PREDICTIVE_VALUES, DIALER_TYPE.PREVIEW);
  assert.doesNotMatch(text, /Pacing:/);
  assert.doesNotMatch(text, /Automatic Answer/);
  assert.match(text, /Agents get 30 s to look at a lead/);
});

test('missing pacing values fall back to the documented defaults rather than "undefined"', () => {
  const text = render(
    { ...PREDICTIVE_VALUES, dialerSetting: { auto_answering: { enabled: true } } },
    DIALER_TYPE.PREDICTIVE,
  );
  assert.doesNotMatch(text, /undefined|NaN/);
  assert.match(text, /up to 3 calls per free agent, abandon cap 3%/);
  assert.match(text, /after 2 s\./);
});
