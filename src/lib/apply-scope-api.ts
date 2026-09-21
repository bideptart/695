/* The network half of the apply chooser: is the endpoint there, and run it.
 *
 * FEATURE DETECTION, not optimism. `POST /api/company/apply-scope` is shipped in
 * `backend-patches/default-api/c5-apply-scope/` and is NOT deployed. Until it
 * is, the dialog must offer only the answer the platform can already deliver —
 * "only people who never chose", which is what the resolver does at read time —
 * and say why, rather than showing two buttons that would do nothing.
 *
 * The probe is a DRY RUN of the real endpoint, not a separate capability route.
 * A capability route can be deployed while the thing it describes is not; a dry
 * run of the endpoint itself cannot.
 *
 * The detection is cached for the session, the same way
 * `company-defaults.ts` caches which settings store a company is on. A 404 or a
 * 405 means absent. Anything else — a 500, a timeout, a refused login — is NOT
 * "absent": it is unknown, and unknown is treated as absent for what is offered
 * but is not cached, so the next attempt asks again.
 */

import { apiClient, type CustomAxiosRequestConfig } from '@/services/api/axios';
import type { ApplyScopeRequest } from '@/lib/company-apply-scope';

export const APPLY_SCOPE_PATH = '/company/apply-scope';

export type ApplyScopeAvailability = 'unknown' | 'present' | 'absent';

let detected: ApplyScopeAvailability = 'unknown';

/** For tests and for a sign-out: forget what was detected. */
export const resetApplyScopeDetection = () => {
  detected = 'unknown';
};

export const applyScopeAvailability = (): ApplyScopeAvailability => detected;

/** True only when the endpoint answered a dry run. */
export const probeApplyScope = async (): Promise<boolean> => {
  if (detected !== 'unknown') return detected === 'present';
  try {
    await apiClient({
      method: 'POST',
      url: APPLY_SCOPE_PATH,
      /* RE-AUDIT R-5. The probe has to speak the contract the server now
         enforces. The old probe sent `fields: []` and `people: []`, both of
         which the endpoint refuses with 422 — so the probe would have failed
         against the very endpoint it was looking for, and the dialog would have
         offered one choice forever after the deploy.

         `never_chose` writes nothing whatever happens, and `dry_run` writes
         nothing again. Belt and braces, because this fires on a page load. */
      data: {
        scope: 'never_chose',
        level: 'company',
        feature: 'recording',
        dry_run: true,
        run_id: 'probe',
      },
      /* A probe must never put a red toast in front of somebody. */
      hideToastOnError: true,
    } as CustomAxiosRequestConfig);
    detected = 'present';
    return true;
  } catch (error: any) {
    const status = error?.response?.status;
    /* Only these two mean "this endpoint does not exist". A 500 is a broken
       endpoint that exists, and a 401 is a signed-out browser; neither is
       cached, so a later attempt asks again. */
    if (status === 404 || status === 405) {
      detected = 'absent';
      return false;
    }
    /* AN ANSWER IS AN ANSWER. 403 (this admin does not administer everybody),
       409 (nothing saved to apply) and 422 (this probe's own feature key) all
       come from the endpoint HAVING RUN. Treating them as absent would hide the
       chooser from exactly the office admins it was built for. */
    if (status === 403 || status === 409 || status === 422) {
      detected = 'present';
      return true;
    }
    return false;
  }
};

export interface ApplyScopeResult {
  ok: boolean;
  /** How many people the server actually wrote. */
  changed: number;
  /** How many it skipped because they already matched. */
  unchanged: number;
  /** True when the server recognised the run id and did nothing. */
  alreadyRun: boolean;
  /** What to tell the admin. Never a bare "failed". */
  message: string;
}

const readResult = (payload: any, fallback: string): ApplyScopeResult => ({
  ok: payload?.success !== false,
  changed: Number(payload?.data?.changed ?? payload?.changed ?? 0),
  unchanged: Number(payload?.data?.unchanged ?? payload?.unchanged ?? 0),
  alreadyRun: payload?.data?.already_run === true || payload?.already_run === true,
  message: String(payload?.message || fallback),
});

/**
 * Run a plan. Safe to call twice with the same `run_id`: the server records it
 * and the second call changes nothing and says so.
 */
export const runApplyScope = async (request: ApplyScopeRequest): Promise<ApplyScopeResult> => {
  try {
    const response = await apiClient({
      method: 'POST',
      url: APPLY_SCOPE_PATH,
      data: request,
      hideToastOnError: true,
    } as CustomAxiosRequestConfig);
    return readResult(response?.data, 'The change was applied.');
  } catch (error: any) {
    const status = error?.response?.status;
    if (status === 404 || status === 405) {
      detected = 'absent';
      return {
        ok: false,
        changed: 0,
        unchanged: 0,
        alreadyRun: false,
        message:
          'The phone system cannot do this yet. Your rule was saved and applies to everyone who has not chosen for themselves. Nobody else was changed.',
      };
    }
    /* RE-AUDIT R-8 and R-5. The server now refuses rather than doing something
       other than what was approved: 409 when its own count no longer matches
       what the admin was shown, 422 when the body carries anything it should
       not, 403 when the caller does not administer those people. Each of those
       has a message worth showing as-is, and none of them is "failed". */
    if (status === 409 || status === 422 || status === 403) {
      return {
        ok: false,
        changed: 0,
        unchanged: 0,
        alreadyRun: false,
        message:
          error?.response?.data?.message ||
          'Nobody was changed. Look at the numbers again before applying this.',
      };
    }
    return {
      ok: false,
      changed: 0,
      unchanged: 0,
      alreadyRun: false,
      message:
        error?.response?.data?.message ||
        'Nobody was changed. Your rule was saved; you can run this again safely.',
    };
  }
};

/**
 * Run a whole plan. The server governs ONE rule per request (R-5), so a plan
 * covering three rules is three calls.
 *
 * They are run in sequence, not in parallel, and it STOPS at the first refusal:
 * a 409 means the numbers the admin approved are already stale, and firing the
 * remaining rules at a company that has moved under them is how a "partly
 * applied" state is created. Each rule is transactional on its own, so what did
 * run is whole.
 */
export const runApplyScopePlan = async (
  requests: ApplyScopeRequest[],
): Promise<ApplyScopeResult> => {
  let changed = 0;
  let unchanged = 0;
  let alreadyRun = requests.length > 0;
  const messages: string[] = [];
  for (const request of requests) {
    const result = await runApplyScope(request);
    changed += result.changed;
    unchanged += result.unchanged;
    if (!result.alreadyRun) alreadyRun = false;
    if (!result.ok) {
      return {
        ok: false,
        changed,
        unchanged,
        alreadyRun: false,
        message:
          messages.length > 0
            ? `${messages.join(' ')} Then: ${result.message}`
            : result.message,
      };
    }
    messages.push(result.message);
  }
  return {
    ok: true,
    changed,
    unchanged,
    alreadyRun,
    message: messages.length === 1 ? messages[0] : messages.join(' '),
  };
};
