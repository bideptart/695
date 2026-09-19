/* Load test for plan-status-active-default.
 *
 * This patch does not change the shape or cost of the public read path
 * (GET /api/plan/list, GET /pricing) - it only changes what a plan is born
 * as. The `pricing_page` and `plan_list` scenarios below are a before/after
 * regression check on that read path (the same one
 * backend-patches/signup-v2/loadtest/signup-load.js already exercises), run
 * again here so a plans-table change ships with the surface it can affect
 * proven unchanged, not assumed unchanged.
 *
 * `admin_mutate` is the scenario that actually exercises this patch: create
 * a plan without a status, change one's status, and read it back. It needs a
 * super-admin bearer token, which this script does not carry and this repo
 * has no way to mint - run it only with ADMIN_TOKEN supplied, and only
 * against a plan_uuid your admin account is allowed to touch. Without that
 * env var this scenario is skipped, not faked.
 *
 * Run (k6 via docker, matching signup-v2/loadtest's own convention):
 *   docker run --rm -i grafana/k6 run - < plan-status-load.js
 *   ADMIN_TOKEN=... docker run --rm -i -e ADMIN_TOKEN grafana/k6 run - < plan-status-load.js
 *
 * Rates are deliberately small (constant-arrival-rate, single digits per
 * second, tens of seconds total) - this is a regression smoke check against
 * a live production host, not a stress test, and the thresholds below fail
 * the run rather than silently accept a slowdown.
 */
import http from 'k6/http';
import { check } from 'k6';

const API = 'https://api2.mycountrymobile.com';
const WEB = 'https://unified.mycountrymobile.com';
const ADMIN_TOKEN = __ENV.ADMIN_TOKEN || '';
const H = {
  'Content-Type': 'application/json',
  'X-ORG-ID': 'a894b6f1-9b23-48e7-b3be-36297753d991',
  'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/128 Safari/537.36',
};

const scenarios = {
  pricing_page: { executor: 'constant-arrival-rate', rate: 6, timeUnit: '1s', duration: '30s', preAllocatedVUs: 15, exec: 'pricing', startTime: '0s' },
  plan_list: { executor: 'constant-arrival-rate', rate: 6, timeUnit: '1s', duration: '30s', preAllocatedVUs: 15, exec: 'plans', startTime: '35s' },
};
const thresholds = {
  'http_req_duration{scenario:pricing_page}': ['p(95)<1500'],
  'http_req_duration{scenario:plan_list}': ['p(95)<1500'],
  http_req_failed: ['rate<0.02'],
};

if (ADMIN_TOKEN) {
  scenarios.admin_mutate = { executor: 'constant-arrival-rate', rate: 1, timeUnit: '1s', duration: '20s', preAllocatedVUs: 5, exec: 'adminMutate', startTime: '70s' };
  thresholds['http_req_duration{scenario:admin_mutate}'] = ['p(95)<2500'];
}

export const options = { scenarios, thresholds };

export function pricing() {
  const r = http.get(`${WEB}/pricing`, { headers: { 'User-Agent': H['User-Agent'] }, tags: { name: 'pricing' } });
  check(r, { 'pricing 200': (x) => x.status === 200 });
}

export function plans() {
  const r = http.get(`${API}/api/plan/list`, { headers: H, tags: { name: 'plan_list' } });
  check(r, {
    'plans 200': (x) => x.status === 200,
    'has rows': (x) => x.body && x.body.includes('"rows"'),
    /* Every row the public endpoint returns must be status A - this patch
       changes what a NEW plan defaults to, not this filter, but a load run
       is a good moment to also keep the fix-1 (plan-list-visibility)
       guarantee honest: no D-status row should ever reach this response. */
    'no inactive row leaked': (x) => {
      try {
        const rows = JSON.parse(x.body).data.result.rows;
        return rows.every((p) => p.status === undefined || p.status === 'A');
      } catch (e) {
        return false;
      }
    },
  });
}

/* Create a plan with no status field at all - the exact shape the bug used
   to accept - then confirm it comes back Active, not the old silent D. Each
   run is its own throwaway plan (unique tier_rank keeps it out of every
   product line's real ladder), then it is put back to D so a load run never
   leaves sellable-looking test plans lying around. */
export function adminMutate() {
  const headers = Object.assign({}, H, { Authorization: `Bearer ${ADMIN_TOKEN}` });
  const rank = 9000 + (__VU * 1000 + __ITER) % 900;
  const body = JSON.stringify({
    plan_name: `k6-load-${__VU}-${__ITER}-${Date.now() % 100000}`,
    description: 'k6 plan-status-active-default load check - safe to delete',
    product_line: 'BUSINESS',
    tier: 'LoadTest',
    tier_rank: rank,
    billing_model: 'QUOTE',
    licenses: 1,
    did_count: 0,
    did_countries: [],
    did_number_type: ['Local'],
    show_on_pricing: 0,
    free_storage: 0,
    per_gb_price: 0,
    tollfree_rates: 0,
  });
  const created = http.post(`${API}/api/admin/plan/create`, body, { headers, tags: { name: 'admin_create' } });
  check(created, {
    'create 200': (x) => x.status === 200,
    'born active, not the old silent D': (x) => {
      try {
        return JSON.parse(x.body).data.status === 'A';
      } catch (e) {
        return false;
      }
    },
  });
  let uuid;
  try {
    uuid = JSON.parse(created.body).data.uuid;
  } catch (e) {
    uuid = null;
  }
  if (uuid) {
    const deactivated = http.put(`${API}/api/admin/plan/change-status/${uuid}/D`, null, { headers, tags: { name: 'admin_change_status' } });
    check(deactivated, { 'cleanup deactivate 200': (x) => x.status === 200 });
  }
}
