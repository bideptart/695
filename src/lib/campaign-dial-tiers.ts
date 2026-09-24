/* Which dialling modes the company's plan includes, for the campaign form.

   The same rule the API enforces (backend-patches/sell-dial-tiers/DialTierGuard.js),
   so the form never offers what the server will refuse:

   - Only a plan on the SELL line whose campaign.access carries at least one
     dialler flag set to true is decided here - the tiered Sell plans. Every other
     plan, including one this page cannot find in the catalogue, is offered every
     mode, exactly as before.
   - Preview and Inbound are never gated. Progressive needs PROGRESSIVE_DIALER,
     Predictive needs PREDICTIVE_DIALER; only an explicit true grants either.

   The form offers a locked mode as a disabled option that names the plan that
   has it, rather than hiding it - an Essentials owner should see what Advanced
   adds, not wonder where the other modes went. */

export type DialMode = 'PREVIEW' | 'PROGRESSIVE' | 'PREDICTIVE' | 'INBOUND';

const FLAG_FOR_MODE: Partial<Record<DialMode, string>> = {
  PROGRESSIVE: 'PROGRESSIVE_DIALER',
  PREDICTIVE: 'PREDICTIVE_DIALER',
};
const TIER_FLAGS = ['POWER_DIALER', 'PROGRESSIVE_DIALER', 'PREDICTIVE_DIALER'];
const NEEDS: Partial<Record<DialMode, string>> = {
  PROGRESSIVE: 'On Sell Advanced and Premium',
  PREDICTIVE: 'On Sell Premium',
};

const asObj = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' ? (v as Record<string, unknown>) : {};

export interface DialModeAccess {
  /** True when the plan's tiers decide the modes; false means every mode is offered. */
  tiered: boolean;
  allowed: (mode: string) => boolean;
  /** Why a mode is locked, for the option's second line; null when it is not. */
  lockedReason: (mode: string) => string | null;
}

export const dialModeAccess = (input: {
  planLine?: string | null;
  campaignFeature?: unknown;
}): DialModeAccess => {
  const access = asObj(asObj(input.campaignFeature).access);
  const tiered =
    String(input.planLine || '').toUpperCase() === 'SELL' && TIER_FLAGS.some((f) => access[f] === true);
  const allowed = (mode: string) => {
    const flag = FLAG_FOR_MODE[String(mode || '').toUpperCase() as DialMode];
    return !tiered || !flag || access[flag] === true;
  };
  return {
    tiered,
    allowed,
    lockedReason: (mode) => (allowed(mode) ? null : NEEDS[String(mode).toUpperCase() as DialMode] || null),
  };
};

/** The plan line of the company's plan, read from the catalogue by uuid. */
export const planLineOf = (plans: unknown, planUuid?: string | null): string | null => {
  if (!planUuid || !Array.isArray(plans)) return null;
  const hit = plans.find((p) => asObj(p).uuid === planUuid);
  return hit ? String(asObj(hit).product_line || '') || null : null;
};
