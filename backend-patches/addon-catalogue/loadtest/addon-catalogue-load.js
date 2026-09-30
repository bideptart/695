/* Load test for the addon-catalogue patch.
 *
 * Every route this patch adds sits behind adminAuth (admin/addon/list,
 * .../upsert, .../change-status, .../delete) or ordinary user auth
 * (GET /api/company-addon/catalogue, unchanged by this patch but now reading
 * the database instead of a hard-coded array). Unlike plan-status-default,
 * there is no unauthenticated public endpoint this patch touches - so
 * unlike that patch's loadtest, every scenario here needs a real token and
 * is skipped, not faked, without one.
 *
 * Run (k6 via docker):
 *   ADMIN_TOKEN=... docker run --rm -i -e ADMIN_TOKEN grafana/k6 run - < addon-catalogue-load.js
 *   USER_TOKEN=...  docker run --rm -i -e USER_TOKEN  grafana/k6 run - < addon-catalogue-load.js
 *   (both together exercises every scenario in one run)
 *
 * Rates are deliberately small and short - a regression smoke check against
 * a live host, not a stress test.
 */
import http from 'k6/http';
import { check } from 'k6';

const API = 'https://api2.mycountrymobile.com';
const ADMIN_TOKEN = __ENV.ADMIN_TOKEN || '';
const USER_TOKEN = __ENV.USER_TOKEN || '';
const H = {
  'Content-Type': 'application/json',
  'X-ORG-ID': 'a894b6f1-9b23-48e7-b3be-36297753d991',
  'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/128 Safari/537.36',
};

const scenarios = {};
const thresholds = { http_req_failed: ['rate<0.02'] };

if (ADMIN_TOKEN) {
  scenarios.admin_addon_list = { executor: 'constant-arrival-rate', rate: 4, timeUnit: '1s', duration: '20s', preAllocatedVUs: 10, exec: 'adminList', startTime: '0s' };
  scenarios.admin_addon_upsert = { executor: 'constant-arrival-rate', rate: 1, timeUnit: '1s', duration: '15s', preAllocatedVUs: 5, exec: 'adminUpsertRoundTrip', startTime: '25s' };
  thresholds['http_req_duration{scenario:admin_addon_list}'] = ['p(95)<1500'];
  thresholds['http_req_duration{scenario:admin_addon_upsert}'] = ['p(95)<2500'];
}
if (USER_TOKEN) {
  scenarios.company_addon_catalogue = { executor: 'constant-arrival-rate', rate: 6, timeUnit: '1s', duration: '20s', preAllocatedVUs: 15, exec: 'companyCatalogue', startTime: '45s' };
  thresholds['http_req_duration{scenario:company_addon_catalogue}'] = ['p(95)<1500'];
}

export const options = { scenarios, thresholds };

/* Paginated read - the screen a super-admin actually sits on, so this is
   the scenario closest to real traffic. */
export function adminList() {
  const headers = Object.assign({}, H, { Authorization: `Bearer ${ADMIN_TOKEN}` });
  const r = http.post(`${API}/api/admin/addon/list`, JSON.stringify({ length: '25', page: '1' }), { headers, tags: { name: 'admin_addon_list' } });
  check(r, { 'list 200': (x) => x.status === 200, 'has rows': (x) => x.body && x.body.includes('"rows"') });
}

/* Create a throwaway add-on, confirm it comes back status:'A' (the
   active-by-default guarantee this patch depends on, same lesson as
   plan-status-default), then deactivate it as cleanup - never leaves a
   sellable-looking test row behind. */
export function adminUpsertRoundTrip() {
  const headers = Object.assign({}, H, { Authorization: `Bearer ${ADMIN_TOKEN}` });
  const key = `k6-load-${__VU}-${__ITER}-${Date.now() % 100000}`;
  const body = JSON.stringify({
    addon_key: key,
    name: 'k6 addon-catalogue load check - safe to delete',
    price: 1,
    per: 'seat',
    purchasable: false,
    reason: 'k6 load test row',
  });
  const created = http.post(`${API}/api/admin/addon/upsert`, body, { headers, tags: { name: 'admin_addon_upsert' } });
  check(created, {
    'create 200': (x) => x.status === 200,
    'born active, not the pre-fix silent D': (x) => {
      try {
        return JSON.parse(created.body).data.result.status === 'A';
      } catch (e) {
        return false;
      }
    },
  });
  let uuid;
  try {
    uuid = JSON.parse(created.body).data.result.uuid;
  } catch (e) {
    uuid = null;
  }
  if (uuid) {
    const deactivated = http.put(`${API}/api/admin/addon/change-status/${uuid}/D`, null, { headers, tags: { name: 'admin_addon_change_status' } });
    check(deactivated, { 'cleanup deactivate 200': (x) => x.status === 200 });
  }
}

/* The one path this patch actually changes the behaviour of for a live
   customer: same endpoint, same shape, now reading the database. Also
   checked here: the response still parses into the shape addons.ts's
   fromCatalogue() merge expects, so a schema drift would fail this, not
   only show up as a silent blank screen in the app. */
export function companyCatalogue() {
  const headers = Object.assign({}, H, { Authorization: `Bearer ${USER_TOKEN}` });
  const r = http.get(`${API}/api/company-addon/catalogue`, { headers, tags: { name: 'company_addon_catalogue' } });
  check(r, {
    'catalogue 200': (x) => x.status === 200,
    'rows carry the expected shape': (x) => {
      try {
        const addons = JSON.parse(x.body).data.result.addons;
        return Array.isArray(addons) && addons.every((a) => 'id' in a && 'price' in a && 'per' in a && 'purchasable' in a);
      } catch (e) {
        return false;
      }
    },
  });
}
