/* What the email-first gate does to load, which is not a small change.
 *
 * Before: POST /api/validator/account was the LAST thing a sign-up did - only
 * someone who had filled eleven fields ever reached it. After: it is the FIRST
 * thing, one call per visitor who clicks "Sign up with your email", most of whom
 * will never finish. Expect the call rate on that endpoint to rise by roughly the
 * funnel's drop-off, i.e. a large multiple, not a few percent.
 *
 * And it now does more per call: partialBodyCaptchaGuard puts an outbound
 * Turnstile verification in front of every email-only body. That is an external
 * dependency on the hot path of the first click. This test is mostly about
 * whether that holds up.
 *
 * RUN THIS AGAINST STAGING, NOT PRODUCTION.
 *   - it is load, aimed at a sign-up endpoint;
 *   - with CAPTCHA_SIGNUP=on and no real Turnstile token every email-only request
 *     stops at the guard with 400, so you measure the guard and nothing behind it.
 *     Set CAPTCHA_BYPASS on the target (CaptchaService honours it) to exercise the
 *     controller, or you are load-testing a rejection.
 *
 *   BASE=https://staging-api.example k6 run lead-gate-load.js
 *   docker run --rm -i -e BASE=... grafana/k6 run - < lead-gate-load.js
 */
import http from 'k6/http';
import { check } from 'k6';
import { Rate, Trend } from 'k6/metrics';

const API = __ENV.BASE || 'https://api2.mycountrymobile.com';
const ORG = __ENV.ORG_ID || 'a894b6f1-9b23-48e7-b3be-36297753d991';
const H = {
  'Content-Type': 'application/json',
  'X-ORG-ID': ORG,
  /* Cloudflare answers 1010 to a bare script user agent. */
  'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/128 Safari/537.36',
};

const rateLimited = new Rate('rate_limited_429');
const captchaRefused = new Rate('captcha_refused_400');
const gateLatency = new Trend('gate_call_duration', true);

export const options = {
  scenarios: {
    /* The new hot path at a plausible peak: every visitor's first click. */
    gate_email_only: {
      executor: 'constant-arrival-rate', rate: 10, timeUnit: '1s', duration: '60s',
      preAllocatedVUs: 30, exec: 'gate', startTime: '0s',
    },
    /* The old shape, for comparison: a full body skips the captcha guard entirely. */
    full_body: {
      executor: 'constant-arrival-rate', rate: 6, timeUnit: '1s', duration: '60s',
      preAllocatedVUs: 20, exec: 'full', startTime: '65s',
    },
    /* Deliberately past the 10/min per-IP limiter, to prove the enumeration brake
       actually engages rather than being assumed. Expect mostly 429 here. */
    enumeration_burst: {
      executor: 'constant-arrival-rate', rate: 5, timeUnit: '1s', duration: '30s',
      preAllocatedVUs: 20, exec: 'enumerate', startTime: '130s',
    },
  },
  thresholds: {
    /* The first click is the whole funnel's front door; it has to feel instant. */
    'gate_call_duration{scenario:gate_email_only}': ['p(95)<1200'],
    'http_req_duration{scenario:full_body}': ['p(95)<2500'],
    /* 429s are the POINT of the burst scenario, so failures are only counted
       outside it. */
    'http_req_failed{scenario:gate_email_only}': ['rate<0.02'],
    'rate_limited_429{scenario:enumeration_burst}': ['rate>0.5'],
  },
};

const uniqueEmail = (tag) => `lead-${tag}-${__VU}-${__ITER}-${Date.now() % 1000000}@example.invalid`;

export function gate() {
  const body = JSON.stringify({ email: uniqueEmail('gate') });
  const r = http.post(`${API}/api/validator/account`, body, { headers: H, tags: { name: 'gate_email_only' } });
  gateLatency.add(r.timings.duration);
  rateLimited.add(r.status === 429);
  captchaRefused.add(r.status === 400);
  check(r, {
    'answered, not refused by the phone guard': (x) => x.status !== 403,
    'not a server error': (x) => x.status < 500,
  });
}

export function full() {
  const n = `${__VU}${__ITER}${Date.now() % 100000}`;
  const body = JSON.stringify({
    email: uniqueEmail('full'), company_name: `Load Co ${n}`,
    plan_uuid: __ENV.PLAN_UUID || 'b7b0c1d2-e3f4-5678-g9h0-abcdefg01234',
    phone: `+9198${String(n).padStart(8, '1').slice(0, 8)}`, licenses: 1, plan_duration: 1,
  });
  const r = http.post(`${API}/api/validator/account`, body, { headers: H, tags: { name: 'full_body' } });
  check(r, { 'a full body is never sent to the captcha': (x) => x.status !== 400 || !String(x.body).includes('CAPTCHA_FAILED') });
}

/* The same address over and over from one IP: what an enumeration attempt looks
   like. The limiter, not the captcha, is what should stop this. */
export function enumerate() {
  const body = JSON.stringify({ email: 'enumeration-target@example.invalid' });
  const r = http.post(`${API}/api/validator/account`, body, { headers: H, tags: { name: 'enumeration_burst' } });
  rateLimited.add(r.status === 429);
  check(r, { 'the brake engages (429) or the captcha refuses (400)': (x) => x.status === 429 || x.status === 400 });
}
