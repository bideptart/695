import http from 'k6/http';
import { check } from 'k6';
const H = { 'Content-Type': 'application/json', 'X-ORG-ID': 'a894b6f1-9b23-48e7-b3be-36297753d991', 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/128 Safari/537.36' };
const API = 'https://api2.mycountrymobile.com';
export const options = {
  scenarios: {
    pricing_page: { executor: 'constant-arrival-rate', rate: 8, timeUnit: '1s', duration: '45s', preAllocatedVUs: 20, exec: 'pricing', startTime: '0s' },
    plan_list:    { executor: 'constant-arrival-rate', rate: 8, timeUnit: '1s', duration: '45s', preAllocatedVUs: 20, exec: 'plans', startTime: '50s' },
    account_check:{ executor: 'constant-arrival-rate', rate: 6, timeUnit: '1s', duration: '45s', preAllocatedVUs: 20, exec: 'account', startTime: '100s' },
  },
  thresholds: {
    'http_req_duration{scenario:pricing_page}': ['p(95)<1500'],
    'http_req_duration{scenario:plan_list}': ['p(95)<1500'],
    'http_req_duration{scenario:account_check}': ['p(95)<2500'],
    'http_req_failed': ['rate<0.02'],
  },
};
export function pricing() {
  const r = http.get('https://unified.mycountrymobile.com/pricing', { headers: { 'User-Agent': H['User-Agent'] }, tags: { name: 'pricing' } });
  check(r, { 'pricing 200': (x) => x.status === 200 });
}
export function plans() {
  const r = http.get(`${API}/api/plan/list`, { headers: H, tags: { name: 'plan_list' } });
  check(r, { 'plans 200': (x) => x.status === 200, 'has rows': (x) => x.body && x.body.includes('"rows"') });
}
export function account() {
  const n = `${__VU}${__ITER}${Date.now() % 100000}`;
  const body = JSON.stringify({ email: `load${n}@example.invalid`, company_name: `Load Co ${n}`, plan_uuid: 'b7b0c1d2-e3f4-5678-g9h0-abcdefg01234', phone: `+9198${String(n).padStart(8, '1').slice(0, 8)}`, licenses: 1, plan_duration: 1 });
  const r = http.post(`${API}/api/validator/account`, body, { headers: H, tags: { name: 'account' } });
  check(r, { 'account 200': (x) => x.status === 200 });
}
