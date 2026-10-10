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
import {
  LOCK_WORDING,
  officeNodeFor,
  resolveFieldLock,
  type LockTier,
} from '@/lib/settings-lock';
import { describeFieldLock } from '@/lib/effective-policy';
import { featureFor, type PersonColumn } from '@/lib/settings-features';
import {
  resolveSetting,
  type LockAuthor,
  type ResolvedSetting,
} from '@/lib/settings-resolver';
import type { LockedLocation } from '@/lib/locked-field-guard';
import { describePinRequirement, resolvePinPolicyFor } from '@/lib/voicemail-cascade';

export { POLICY_FIELDS, type PolicyField } from '@/lib/company-policy-fields';
import { POLICY_FIELDS as POLICY_FIELDS_MAP, type PolicyField } from '@/lib/company-policy-fields';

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

/* Re-exported, not re-declared: the sentence lives in settings-lock.ts. */
export { COMPANY_LOCK_WORDING } from '@/lib/settings-lock';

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
  /* The minimum for a private voicemail PIN, resolved by the ONE rule:
     nearest level wins, so an office exception of 4 beats a company 6. The
     backend remains authoritative; exposing it here lets self-service explain
     the same rule before a person submits. AUDIT D-1. */
  voicemailPinMinimum: number;
  /* Which level set it, so the screen can say so rather than just show a
     number that appeared from nowhere. */
  voicemailPinSource: 'company' | 'office' | 'person' | 'default';
  /* "At least N digits - set by <office|company>." One sentence, one rule. */
  voicemailPinRequirement: string;

  /* ---- C5: the cascade, per feature, with the source --------------------- */

  /* One feature resolved across company, office and person: the value, WHICH
     LEVEL supplied it, whether it is locked, and by whom and when. The three
     answers a settings screen needs and the four older accessors could only
     give one at a time. */
  resolve: (key: string) => ResolvedSetting;
  /* The same answer for one of the four greeting slots, whose flags live on the
     greetings record rather than in the settings blob. */
  resolveGreeting: (slot: GreetingSlot) => ResolvedSetting;
  /* The person's office, named, so a locked control can send them to the right
     administrator instead of "ask an admin". Null when they have none. */
  officeName: string | null;
  /* Every place in one of the person's record columns that a lock covers, for
     `guardLockedFields`. A screen saving that column sends the stored value
     for each, so a locked field cannot leave the browser. */
  lockedLocations: (column: PersonColumn, keys?: string[]) => LockedLocation[];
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
  /* AUDIT D-1. This used to read `company_policies.voicemail.min_pin_length`
     and nothing else, so an office exception could never reach the screen where
     somebody types a PIN — which is the whole of the spec's test 1. It now goes
     through the ONE rule, `resolvePinPolicyFor` (nearest level wins), and the
     office's `voicemail_pin` section is handed to it. */
  const pinPolicy = resolvePinPolicyFor({
    company: settings,
    officeSection: officeRows?.voicemail_pin?.settings ?? null,
    enabled: true,
  });
  const voicemailPinMinimum = pinPolicy.value.minLength;
  const voicemailPinSource = pinPolicy.source;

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

  /* WHO LOCKED IT, AND WHEN.
   *
   * The two stores record different amounts and neither is padded out here.
   * `site_policy_sections` carries `updated_by_name` and `updated_at` (columns
   * read off SitePolicyService.js on 181, 21 Sep 2026); the company record the
   * browser receives carries `updated_at` and no name at all. So a company lock
   * says when and not who, an office lock says both, and `describeLock` drops
   * the clause it has nothing for rather than writing "an administrator". */
  const companyAuthor: LockAuthor = { name: null, when: data?.updated_at ?? null };
  const officeAuthorFor = (key: string): LockAuthor => {
    const section = featureFor(key)?.officeSection;
    const row = section ? officeRows?.[section as keyof typeof officeRows] : undefined;
    return { name: row?.updated_by_name ?? null, when: row?.updated_at ?? null };
  };

  const officeName =
    String((user as any)?.user_info?.site_detail?.name || '').trim() || null;

  /* The company and office blobs a feature is resolved from. The office rows
     are stored one per SECTION and the resolver wants a settings-shaped blob,
     so the row's settings are re-hung under the feature's own node path — the
     same translation `officeNodeFor` does, borrowed rather than repeated. */
  const officeBlobFor = (key: string): any => {
    const feature = featureFor(key);
    if (!feature?.officeSection) return null;
    const node = officeNodeFor(officeRows, key as PolicyField);
    if (node === undefined || node === null) return null;
    const path = feature.personPaths.find((p) => p.column === 'settings')?.path;
    return path ? { [path]: node } : null;
  };

  const resolveKey = (key: string): ResolvedSetting =>
    resolveSetting({
      key,
      company: settings ?? null,
      office: officeBlobFor(key),
      person: userSettings,
      companyLockAuthor: companyAuthor,
      officeLockAuthor: officeAuthorFor(key),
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
    /* RE-AUDIT R-3. ONE OBJECT, ONE ANSWER.
     *
     * This used to read `resolveFieldLock` — the DEPLOYED cascade — while
     * `resolve()` on the same object read the CORRECTED one. Under an office
     * lock that asserts no value, over an applied company default, for somebody
     * who chose for themselves, the two disagreed: `resolve()` said the person
     * is frozen on their own value, `freezesOwnValue()` said they are not.
     *
     * `src/components/common-settings/index.tsx` — the person's OWN settings
     * screen — asks this question for all seven governed features, so the
     * screen that most needs the honest sentence "your own setting is still
     * what runs; it can no longer be changed here" was the one screen that
     * suppressed it.
     *
     * Unreachable today: `site_policy_sections` held 0 rows against a control
     * of 111 sites on 181 on 21 Sep 2026. C4 is what makes it reachable, which
     * is why it is fixed now rather than when it starts being visible.
     *
     * `effective-policy.ts` is deliberately NOT changed — it is pinned to the
     * deployed `resolvePolicyNode` by its own 235-case suite, and that pin is
     * right. The correction belongs on this side of it. */
    freezesOwnValue: (field: PolicyField) => (isActive ? resolveKey(field).freezesOwnValue : false),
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
    voicemailPinSource,
    voicemailPinRequirement: describePinRequirement(pinPolicy, officeName),

    resolve: resolveKey,

    /* A greeting slot is not a POLICY_FIELDS rule and has no office tier: the
       flags sit on the company's own greetings record and the switch reads
       `locked` off that block directly (greeting_file_for,
       dialplan_service.py:3634). So it is resolved here rather than sent
       through the settings cascade, in the same output shape, so one component
       can draw both. */
    resolveGreeting: (slot: GreetingSlot): ResolvedSetting => {
      const locked = isActive && readRuleFlags(data?.greetings, `${slot}.override`).locked;
      const companyBlock = (data?.greetings as any)?.[slot];
      /* Both shapes, for the same reason `userSettings` above reads both: the
         record arrives folded differently depending on which query answered. */
      const personGreetings =
        (user as any)?.greetings ?? (user as any)?.user_info?.greetings ?? null;
      const personBlock = (personGreetings as any)?.[slot];
      const personHasOwn = !!personBlock && !!(personBlock.value || personBlock.uuid);
      const companyHasOwn = !!companyBlock && !!(companyBlock.value || companyBlock.uuid);

      /* The same precedence the switch applies: the person's own recording wins
         unless the company locked the slot, and the company's plays where the
         person has none. */
      const source = locked
        ? companyHasOwn
          ? 'company'
          : personHasOwn
            ? 'person'
            : 'default'
        : personHasOwn
          ? 'person'
          : companyHasOwn
            ? 'company'
            : 'default';

      return {
        key: slot,
        value: source === 'company' ? companyBlock : source === 'person' ? personBlock : null,
        source,
        locked,
        lockedAt: locked ? 'company' : null,
        lockedBy: locked ? companyAuthor : null,
        editable: !locked,
        freezesOwnValue: locked && source === 'person',
        lockable: true,
      };
    },

    officeName,

    lockedLocations: (column: PersonColumn, keys?: string[]): LockedLocation[] => {
      if (!isActive) return [];
      const wanted =
        keys && keys.length
          ? keys
          : (Object.keys(POLICY_FIELDS_MAP) as string[]);
      const out: LockedLocation[] = [];
      wanted.forEach((key) => {
        const feature = featureFor(key);
        if (!feature) return;
        if (!resolveKey(key).locked) return;
        feature.personPaths
          .filter((p) => p.column === column)
          .forEach((p) => out.push({ key, path: p.path }));
      });
      return out;
    },
  };
};
