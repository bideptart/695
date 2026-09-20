/* Turning the company's override flags into an actual lock.
 *
 * Each setting in the company record carries an `override` flag meaning "a person
 * may change this one on their own phone". Until now nothing read it: the personal
 * settings page stripped `override` out before saving and decided editability from
 * job title alone — an admin could change everything, everyone else could change
 * nothing. That is the wrong shape. "Anyone may pick their ringtone, nobody may
 * turn off call recording" was impossible to express.
 *
 * This reads the flags and answers one question per field: may this person change
 * it. Two rules keep it safe to switch on:
 *
 *   - It applies only on someone's own settings page. Every other screen using the
 *     shared editor is an admin configuring a number, department, IVR or queue, and
 *     locking those would be nonsense.
 *   - With no company record saved, it defers entirely to the old behaviour. A
 *     tenant that has never opened the company page sees no change at all.
 *   - Once a record exists, a rule the company has never set is open. An absent
 *     flag used to read as a lock, so the record coming into being for any reason
 *     (a holiday saved, say) locked every governed field on every person's phone.
 *     Now only a flag an admin actually stored as "locked" locks anything; see the
 *     table in src/lib/company-rule-flags.ts.
 */

import { useQuery } from '@tanstack/react-query';
import {
  COMPANY_DEFAULTS_QUERY_KEY,
  fetchCompanyDefaults,
  type CompanyDefaultTemplate,
} from '@/lib/company-defaults';
import { readRuleFlags } from '@/lib/company-rule-flags';
import { useUser } from '@/hooks/use-user';
import { listOfficePolicies, type OfficePolicyRows } from '@/lib/site-policy-api';
import { LOCK_WORDING, resolveFieldLock, type LockTier } from '@/lib/settings-lock';
import { describeFieldLock } from '@/lib/effective-policy';

export { POLICY_FIELDS, type PolicyField } from '@/lib/company-policy-fields';
import type { PolicyField } from '@/lib/company-policy-fields';

/* The four recordings on the company's greetings record. Their lock flags sit
   on the greeting's own node (`greetings.voicemail.override` and friends), not
   in the settings blob POLICY_FIELDS indexes, so they are read separately. The
   bare name `voicemail` is already a settings rule pointing at `voicemail_pin`,
   which is why these are never folded into POLICY_FIELDS. */
export const GREETING_SLOTS = [
  'welcome_greeting',
  'on_hold_music',
  'voicemail',
  'ring_tone',
] as const;

export type GreetingSlot = (typeof GREETING_SLOTS)[number];

/* Said at a control the company rule has greyed out, so a disabled control is
   not mistaken for a broken one. One sentence, used word for word. */
export const COMPANY_LOCK_WORDING = 'Set by your company, so you cannot change it here.';

export interface CompanyPolicy {
  /* True once a company record OR an office policy exists and its flags are
     governing this page. */
  isActive: boolean;
  isLoading: boolean;
  /* Whether the person may change this field on their own phone. */
  allows: (field: PolicyField) => boolean;
  /* WHICH tier locked it, or null. An office lock and a company lock are changed
     by different people, so a screen that says only "you cannot change this"
     sends the person to the wrong administrator. */
  lockedBy: (field: PolicyField) => LockTier | null;
  /* The sentence to show AT the control, already chosen for the right tier. */
  lockWording: (field: PolicyField) => string;
  /* The fuller sentence: who locked it AND which value is still in force. A
     lock without an apply leaves the person's OWN choice running, and saying
     only "you cannot change this" invites them to assume it was replaced. */
  lockNote: (field: PolicyField) => string;
  /* True when the person's own saved value is what is still in force, and the
     lock is freezing it rather than replacing it. */
  freezesOwnValue: (field: PolicyField) => boolean;
  /* Whether the company value should be copied onto a person. */
  applies: (field: PolicyField) => boolean;
  /* Whether the person may change this recording on their own Greetings page. */
  allowsGreeting: (slot: GreetingSlot) => boolean;
  /* The company-wide minimum for a private voicemail PIN. The backend remains
     authoritative; exposing it here lets self-service explain the same rule
     before a person submits. */
  voicemailPinMinimum: number;
}

export const useCompanyPolicy = ({ enabled }: { enabled: boolean }): CompanyPolicy => {
  const { data, isLoading } = useQuery<CompanyDefaultTemplate | null>({
    queryKey: COMPANY_DEFAULTS_QUERY_KEY,
    queryFn: fetchCompanyDefaults,
    enabled,
    /* The company rule changes rarely and is read on every settings page load, so
       it is kept for a few minutes rather than refetched each time. */
    staleTime: 5 * 60 * 1000,
  });

  /* THE OFFICE TIER.
   *
   * Until this was added, `allows()` read the company record and nothing else,
   * while the API enforced BOTH tiers: `CompanyPolicyLock` on
   * `POST /api/user/update/:uuid?` calls `SitePolicyService.lockedViolations`
   * as well as the company one, and refuses with 403 and a `locked_fields` list.
   * So an office lock produced an editable-looking control that was rejected
   * after the click — a control that lies at the moment somebody acts on it,
   * which is the same disease as one that saves and is ignored.
   *
   * Read for the SIGNED-IN person's own office. This hook only ever runs with
   * `enabled` on somebody's own settings page, so their site is the right one;
   * an admin editing a colleague is a different screen and passes `enabled:
   * false`.
   *
   * A person with no office, or an office that has saved no policy, gets an
   * empty object and nothing changes for them — which is most people.
   */
  const { user } = useUser();
  const siteUuid = String((user as any)?.user_info?.site_uuid || '').trim();

  const { data: officePolicies, isLoading: officeLoading } = useQuery<OfficePolicyRows>({
    queryKey: ['office-policies', siteUuid],
    queryFn: () => listOfficePolicies(siteUuid),
    enabled: enabled && !!siteUuid,
    staleTime: 5 * 60 * 1000,
    /* An office-policy read that fails must not lock anything, and must not
       unlock anything either: it falls through to the company answer, which is
       what this hook did before the office tier existed. Failing closed here
       would grey out controls across the product on a transient 500. */
    retry: 1,
  });

  const settings = data?.settings;
  const officeRows = officePolicies ?? null;
  const hasOfficeRule = !!officeRows && Object.keys(officeRows).length > 0;
  const isActive = enabled && !isLoading && ((!!data?.uuid && !!settings) || hasOfficeRule);
  const storedPinMinimum = Number(settings?.company_policies?.voicemail?.min_pin_length);
  const voicemailPinMinimum =
    Number.isInteger(storedPinMinimum) && storedPinMinimum >= 4 && storedPinMinimum <= 10
      ? storedPinMinimum
      : 4;

  /* One resolver for both tiers. `settings-lock` calls `resolvePolicyNode`,
     which mirrors the switch's `resolve_policy_node` line for line, so the
     screen, the API and the dial plan all answer this question the same way.
     See the precedence warning in `settings-lock.ts`: this is a faithful copy
     of what this platform does, not a per-feature claim about the reference
     product. */
  /* THE PERSON'S OWN BLOB, which was not being passed.
   *
   * `resolveFieldLock` computes `freezesOwnValue` and a `source` from it, and
   * without it `source` could never be `user` — so the one case that most needs
   * explaining, a lock that freezes somebody's own choice rather than replacing
   * it, was invisible to every caller. This hook only runs with `enabled` on
   * somebody's OWN settings page (an admin editing a colleague is a different
   * screen and passes `enabled: false`), so the signed-in person is the right
   * person, for exactly the same reason `site_uuid` above is the right office. */
  const userSettings = (user as any)?.settings ?? (user as any)?.user_info?.settings ?? null;

  const lockOf = (field: PolicyField) =>
    resolveFieldLock({
      companySettings: settings,
      officePolicies: officeRows,
      userSettings,
      field,
      enabled: isActive,
    });

  return {
    isActive,
    isLoading: enabled && (isLoading || officeLoading),
    /* A field is editable unless the company has locked it.
    
       This used to read the single `override` flag directly, which carried two
       contradictory jobs: on this page it meant "the person may change it", and
       when provisioning a new person it meant "copy this value onto them". One
       bit could not say both, so "everyone gets this and nobody may change it"
       — the thing admins actually want — was unsayable. The flags are separate
       now. A record holding only the old flag reads as it did for `true` and for a
       stored `false`; a flag that was never stored reads as open, not locked. */
    allows: (field: PolicyField) => {
      if (!isActive) return true;
      return lockOf(field).editable;
    },
    lockedBy: (field: PolicyField) => (isActive ? lockOf(field).lockedBy : null),
    lockWording: (field: PolicyField) => {
      if (!isActive) return '';
      const tier = lockOf(field).lockedBy;
      return tier ? LOCK_WORDING[tier] : '';
    },
    /* The wording lives in `effective-policy.ts`; the decision stays here, in
       the one resolver that mirrors the switch. Nothing re-resolves anything. */
    lockNote: (field: PolicyField) => {
      if (!isActive) return '';
      const lock = lockOf(field);
      return lock.lockedBy ? describeFieldLock(lock) : '';
    },
    freezesOwnValue: (field: PolicyField) => (isActive ? lockOf(field).freezesOwnValue : false),
    /* The other half: whether this company value should be put onto a person. */
    applies: (field: PolicyField) => {
      if (!isActive) return false;
      return readRuleFlags(settings, field).apply;
    },
    /* Same rules as `allows`, read off the greetings record. The path carries
       the trailing `.override` for the reason given at GREETING_SLOTS. */
    allowsGreeting: (slot: GreetingSlot) => {
      if (!isActive) return true;
      return !readRuleFlags(data?.greetings, `${slot}.override`).locked;
    },
    voicemailPinMinimum,
  };
};
