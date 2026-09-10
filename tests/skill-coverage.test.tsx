/* T9 (10 Sep): the Skill coverage card's "not available yet" state, and the
 * shape of the Skill match filter payload.
 *
 * The card is rendered to static HTML with a react-query client whose query
 * has already failed with a 404 (prefetched through the api stub), which is
 * the state the live server leaves it in until package I lands. The filter's
 * merge rule is pure (withSkillMatchFilter); the list is rendered once with
 * ActivityList stubbed to print the payload it was handed. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import CampaignSkillCoverageCard, {
  SKILL_COVERAGE_QUERY_KEY,
  readSkillCoverage,
} from '../src/pages/auto-dialer/campaign/campagin-summary/skill-coverage-card';
import CampaignCallLogList from '../src/pages/auto-dialer/campaign/campaign-call-logs/call-log-list';
import {
  SKILL_MATCH_FILTER_KEY,
  SKILL_MATCH_OPTIONS,
  withSkillMatchFilter,
} from '../src/pages/auto-dialer/campaign/campaign-call-logs/skill-match-filter';

const CAMPAIGN = '6aa1a9e6e388f02cb58a83bd';

const text = (html: string) =>
  html.replace(/<[^>]+>/g, ' ').replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ');

/* The card, after the server has answered (or refused) once. */
const renderCard = async (answer: () => Promise<any>) => {
  /* retryOnMount off: a static render has no mount, and react-query's
     optimistic first paint would otherwise show a failed query as pending
     again. With it off the render is the state the browser is in once the
     request has come back. */
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false } } });
  (globalThis as any).__apiStub = { getCampaignSkillCoverage: answer };
  await client.prefetchQuery({
    queryKey: [SKILL_COVERAGE_QUERY_KEY, CAMPAIGN],
    queryFn: () => (globalThis as any).__apiStub.getCampaignSkillCoverage({ campaignId: CAMPAIGN }),
  });
  const html = renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <CampaignSkillCoverageCard campaignId={CAMPAIGN} />
    </QueryClientProvider>,
  );
  client.clear();
  return text(html);
};

const httpError = (status: number) => Object.assign(new Error(`Request failed with status code ${status}`), { response: { status } });

test('a 404 reads "not available on this server yet", and no figure is shown', async () => {
  const out = await renderCard(() => Promise.reject(httpError(404)));
  assert.match(out, /Skill coverage/);
  assert.match(out, /Skill coverage is not available on this server yet\./);
  assert.doesNotMatch(out, /Leads nobody on the team can take/);
  assert.doesNotMatch(out, /could not be read/);
});

test('a 501 is the same placeholder; a 500 is a retryable failure, not "not available"', async () => {
  assert.match(await renderCard(() => Promise.reject(httpError(501))), /not available on this server yet/);
  const failed = await renderCard(() => Promise.reject(httpError(500)));
  assert.match(failed, /Skill coverage could not be read just now\./);
  assert.doesNotMatch(failed, /not available on this server yet/);
});

test('after package I the card shows leads by skill, holders, and the uncoverable count', async () => {
  const body = {
    data: {
      data: {
        result: {
          leads_by_skill: [
            { skill_id: 's1', name: 'Spanish', leads: 3, members_holding: 1 },
            { skill_id: 's2', name: 'French', leads: 1, members_holding: 0 },
          ],
          uncoverable: 1,
        },
      },
    },
  };
  const out = await renderCard(() => Promise.resolve(body));
  assert.match(out, /Spanish 3 leads · 1 person holds it/);
  assert.match(out, /French nobody on the team 1 lead · 0 people hold it/);
  assert.match(out, /Leads that name a skill 4/);
  assert.match(out, /Leads nobody on the team can take 1 never dialled/);
});

test('an empty list says every lead can go to anyone, with "all covered"', async () => {
  const out = await renderCard(() => Promise.resolve({ data: { leads_by_skill: [], uncoverable: 0 } }));
  assert.match(out, /No lead on this campaign names a skill/);
  assert.match(out, /Leads nobody on the team can take 0 all covered/);
});

test('readSkillCoverage takes the three envelopes and sorts most leads first', () => {
  const rows = [
    { skill_id: 'b', name: 'B', leads: 1, members_holding: 2 },
    { _id: 'a', skill_name: 'A', leads: '5', members_holding: '0' },
  ];
  for (const raw of [
    { data: { data: { result: { leads_by_skill: rows, uncoverable: 2 } } } },
    { data: { data: { leads_by_skill: rows, uncoverable: 2 } } },
    { data: { leads_by_skill: rows, uncoverable: 2 } },
    { leads_by_skill: rows, uncoverable: 2 },
  ]) {
    const read = readSkillCoverage(raw);
    assert.ok(read);
    assert.deepEqual(read!.leads_by_skill.map((r) => [r.skill_id, r.name, r.leads, r.members_holding]), [
      ['a', 'A', 5, 0],
      ['b', 'B', 1, 2],
    ]);
    assert.equal(read!.uncoverable, 2);
  }
  assert.equal(readSkillCoverage(null), null);
  assert.equal(readSkillCoverage({ data: { message: 'Not found' } }), null);
});

/* ── the Skill match filter ─────────────────────────────────────────────── */

test('the control offers matched / relaxed / none under the key skill_match', () => {
  assert.equal(SKILL_MATCH_FILTER_KEY, 'skill_match');
  assert.deepEqual(
    SKILL_MATCH_OPTIONS.map((o) => o.value),
    ['', 'matched', 'relaxed', 'none'],
  );
});

test('the payload the list sends: the page\'s filters plus one skill_match entry', () => {
  const page = {
    filters: [
      { key: 'campaign_uuid', value: CAMPAIGN },
      { key: 'connected', value: true },
    ],
  };
  assert.deepEqual(withSkillMatchFilter(page, 'matched'), {
    filters: [
      { key: 'campaign_uuid', value: CAMPAIGN },
      { key: 'connected', value: true },
      { key: 'skill_match', value: 'matched' },
    ],
  });
  /* "Any skill match" sends no key at all */
  assert.deepEqual(withSkillMatchFilter(page, ''), page);
  /* a second choice replaces the first rather than stacking */
  const once = withSkillMatchFilter(page, 'relaxed');
  const twice = withSkillMatchFilter(once, 'none');
  assert.deepEqual(
    twice.filters.filter((f) => f.key === 'skill_match'),
    [{ key: 'skill_match', value: 'none' }],
  );
  /* nothing from the page is lost, and no page at all still yields a list */
  assert.deepEqual(withSkillMatchFilter({ filters: [], page: 2 } as any, 'matched'), {
    filters: [{ key: 'skill_match', value: 'matched' }],
    page: 2,
  });
  assert.deepEqual(withSkillMatchFilter(undefined, 'none'), { filters: [{ key: 'skill_match', value: 'none' }] });
});

test('the list mounts with the page\'s filters passed through untouched', () => {
  const html = renderToStaticMarkup(
    <CampaignCallLogList payloadExtraParams={{ filters: [{ key: 'campaign_uuid', value: CAMPAIGN }] }} />,
  );
  const payload = JSON.parse(html.match(/data-payload="([^"]+)"/)![1].replace(/&quot;/g, '"'));
  assert.deepEqual(payload, { filters: [{ key: 'campaign_uuid', value: CAMPAIGN }] });
  assert.match(text(html), /Skill match/);
});
