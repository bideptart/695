import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  DollarSign,
  ExternalLink,
  Globe2,
  List,
  Search,
  User,
  X,
} from 'lucide-react';

import { handleAlert } from '@/lib/utils';
import {
  COMPANY_DEFAULTS_QUERY_KEY,
  fetchCompanyDefaults,
  saveCompanyDefaults,
  type CompanyDefaultTemplate,
} from '@/lib/company-defaults';
import { companySaveGate } from '@/lib/company-settings-save';
import { COUNTRY_OPTIONS, type CountryOption } from '@/lib/company-default-country';
import { normalizeDidCountries } from '@/lib/did-countries';
import { useHomeCountry } from '@/lib/home-country';
import { useUser } from '@/hooks/use-user';
import {
  buildCompanyInternationalRule,
  describeCompanyRule,
  readCompanyInternationalRule,
  toCountryList,
} from '@/lib/international-calling';
import {
  CrBanner,
  CrCard,
  CrIndent,
  CrLive,
  CrPill,
  CrRow,
  CrSection,
  CrSkeleton,
  CrStatus,
  CrToggle,
  sameValue,
  useSaveUnit,
} from './rules-kit';
import { useRiskConfirm, type Risk } from './crb-risk-confirm';
import './crb-calls2.css';

/**
 * Company calling permissions
 * -----------------------------------------------------------------------------
 * The established systems Office Settings that decide which number a person may show on an
 * outbound call, and where they may send a call once it is connected. They are
 * kept in the reserved user_template row called "Company Default", namespaced
 * under `settings.company_calling_permissions`, so nothing else in that blob is
 * touched on save.
 *
 * These are toll-fraud controls, not conveniences. Every one of them defaults to
 * OFF, which is how the safe default ships them, because each one is a way of turning a
 * call the company already pays for into a second leg the company also pays for —
 * and an outside caller who can reach a transfer prompt can dial a premium-rate
 * number on your bill.
 *
 * IMPORTANT — nothing in this product reads `settings.company_calling_permissions.*`
 * yet. Checked, then verified per setting:
 *
 *   - Caller ID choices are built in `src/hooks/use-dialpad-caller-id-options.ts`.
 *     It lists only the DIDs assigned to the signed-in user (`useGetAssignedDIDNumbers`,
 *     src/hooks/common.ts:72) and offers no office/group number and no hidden option,
 *     so neither caller-ID setting below has anything to switch on or off today.
 *   - Transfer targets are typed in `src/components/dialpad/components/dialpad-transfer-list.tsx`
 *     and dispatched by `handleTransfer` in `src/context/dialpad-context.tsx:2460`.
 *     The only check on an external target is `length >= 3` — no company lookup,
 *     no country test, no direction test.
 *   - Admin-side external forwarding destinations come from
 *     `src/components/custom/forwarding-actions.tsx` (the `PHONE` case, line 251),
 *     an unrestricted phone input that accepts any country.
 *
 * So every control on this page is a recorded decision, not an enforced rule. Each
 * one says so in its own words. Do not soften those notes: telling an admin a fraud
 * control is protecting them when it is not is worse than not shipping the control.
 *
 * The same is true of the newest control here, "Calling other countries", and it
 * is the most expensive one to get wrong in either direction. Its decision lives
 * in src/lib/international-calling.ts with its own tests; this screen only asks
 * the question and stores the answer, under
 * `settings.company_calling_permissions.international_calling`. Read that file
 * before changing anything about it — in particular, why the answer is NOT
 * stored on the `companies.allow_country` column (that column is the plan's
 * entitlement, filled at signup, and the console cannot write it), and why an
 * account that has configured nothing must go on calling everywhere.
 */

const PERMISSIONS_KEY = 'company_calling_permissions';
const PERMISSIONS_SCHEMA_VERSION = 1;

interface PermissionsForm {
  allow_office_or_group_caller_id: boolean;
  allow_hidden_caller_id: boolean;
  allow_external_transfer: boolean;
  allow_international_transfer: boolean;
  allow_outbound_call_external_transfer: boolean;
  allow_ivr_external_forwarding: boolean;
  ivr_external_forwarding_domestic_only: boolean;
  /* Which countries this company may call. See src/lib/international-calling.ts
     for the rule these two feed, and for why they are stored here rather than on
     the `companies.allow_country` column the plan fills in. */
  international_restricted: boolean;
  international_countries: string[];
}

/* These defaults describe what the product does TODAY, not what we would choose
   for a brand new account.
   
   That distinction became load-bearing the moment the transfer switches started
   being honoured. This page writes the whole permissions block on save, so if
   the transfer boxes arrived unticked, an admin who opened this page to look at
   caller ID and pressed Save would store "external transfer: not allowed" and
   stop every outside transfer in the company — having decided nothing about
   transfers at all. The form must therefore open showing what is actually
   happening, so that saving changes nothing and turning a control off is always
   a deliberate act.
   
   Off-by-default for new accounts is the right posture and belongs at signup,
   where it can be a real decision rather than a side effect of a Save button.
   
   The two caller-ID switches stay off because off IS today's behaviour for
   them: nothing offers a company or group number unless they are switched on. */
const DEFAULT_FORM: PermissionsForm = {
  allow_office_or_group_caller_id: false,
  allow_hidden_caller_id: false,
  allow_external_transfer: true,
  allow_international_transfer: true,
  allow_outbound_call_external_transfer: true,
  /* True because that is what menus do today. Off-by-default belongs at signup,
     not as a side effect of someone saving this page for another reason. */
  allow_ivr_external_forwarding: true,
  ivr_external_forwarding_domestic_only: false,
  /* Off, because off is what happens today: the platform places calls to every
     country for everybody. A company that has never opened this screen must go
     on working exactly as it does now, so the only way to restrict calling is
     for an admin to deliberately switch this on. */
  international_restricted: false,
  international_countries: [],
};

const toSettingsObject = (rawSettings: any): Record<string, any> => {
  if (!rawSettings) return {};
  if (typeof rawSettings === 'string') {
    try {
      const parsed = JSON.parse(rawSettings);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return typeof rawSettings === 'object' ? rawSettings : {};
};

const toGreetingsObject = (rawGreetings: any): Record<string, any> =>
  toSettingsObject(rawGreetings);

const toBoolean = (value: any, fallback: boolean): boolean =>
  typeof value === 'boolean' ? value : fallback;

const buildFormFromSettings = (settings: Record<string, any>): PermissionsForm => {
  const permissions = settings?.[PERMISSIONS_KEY] || {};
  const callerId = permissions?.caller_id || {};
  const transfers = permissions?.transfers || {};
  const ivrForwarding = permissions?.ivr_external_forwarding || {};
  const internationalRule = readCompanyInternationalRule(settings);

  const allowIvrForwarding = toBoolean(
    ivrForwarding?.allowed,
    DEFAULT_FORM.allow_ivr_external_forwarding,
  );
  const allowExternalTransfer = toBoolean(
    transfers?.allow_external,
    DEFAULT_FORM.allow_external_transfer,
  );

  return {
    allow_office_or_group_caller_id: toBoolean(
      callerId?.allow_office_or_group_number,
      DEFAULT_FORM.allow_office_or_group_caller_id,
    ),
    allow_hidden_caller_id: toBoolean(callerId?.allow_hidden, DEFAULT_FORM.allow_hidden_caller_id),
    allow_external_transfer: allowExternalTransfer,
    /* International is a child of external. A stored `true` under a parent that is
       off is read as off rather than shown checked-but-inert, so what is on screen
       is always what would actually be permitted. */
    allow_international_transfer:
      allowExternalTransfer &&
      toBoolean(transfers?.allow_international, DEFAULT_FORM.allow_international_transfer),
    allow_outbound_call_external_transfer: toBoolean(
      transfers?.allow_outbound_call_external,
      DEFAULT_FORM.allow_outbound_call_external_transfer,
    ),
    allow_ivr_external_forwarding: allowIvrForwarding,
    /* Never on under a parent that is off, on read as well as on write. */
    ivr_external_forwarding_domestic_only:
      allowIvrForwarding &&
      toBoolean(ivrForwarding?.domestic_only, DEFAULT_FORM.ivr_external_forwarding_domestic_only),
    /* Read through the shared module rather than by hand, so this screen and
       whatever eventually checks a live call read the stored answer the same
       way — including the part where anything missing means no restriction. */
    international_restricted: internationalRule.restricted,
    /* Sorted so that "has anything changed?" compares like with like, whatever
       order the countries happened to be stored in. */
    international_countries: [...internationalRule.countries].sort(),
  };
};

const buildPermissionsPayload = (form: PermissionsForm) => ({
  version: PERMISSIONS_SCHEMA_VERSION,
  updated_at: new Date().toISOString(),
  caller_id: {
    allow_office_or_group_number: form.allow_office_or_group_caller_id,
    allow_hidden: form.allow_hidden_caller_id,
  },
  transfers: {
    allow_external: form.allow_external_transfer,
    /* Written the same way it is read: the child can never be stored true while
       its parent is false, so a later reader cannot mistake a leftover value for
       a permission that was granted. */
    allow_international: form.allow_external_transfer && form.allow_international_transfer,
    allow_outbound_call_external: form.allow_outbound_call_external_transfer,
  },
  ivr_external_forwarding: {
    allowed: form.allow_ivr_external_forwarding,
    domestic_only: form.allow_ivr_external_forwarding && form.ivr_external_forwarding_domestic_only,
  },
  /* Built by the shared module so the stored shape is the one its reader
     expects, and so a country list can never be stored under a switch that is
     off — see src/lib/international-calling.ts. */
  international_calling: buildCompanyInternationalRule({
    restricted: form.international_restricted,
    countries: form.international_countries,
  }),
});

/* The line under the section title. The switch reads this now. It was stored-and-ignored until 30 August 2026,
   when the check went into the call path: the dialplan reads this company
   record and the person's own permission before it picks a carrier, and
   refuses the call if the country is not allowed.

   The safety rule that makes it harmless to leave alone - with the switch
   off, every country is allowed - is the warning inside the card. A
   restriction only exists once somebody sets one; switched on with no
   country chosen, every call abroad is refused (see
   src/lib/international-calling.ts). */
const INTERNATIONAL_ACTIVE_NOTE = 'Enforced by the phone system itself.';

/**
 * The list of countries a company may call.
 *
 * The prototype's picker — chips for what is chosen, a search over the rest —
 * with the list kept open underneath rather than in a pop-up. An admin doing
 * this job is answering "where does my business actually phone?", which means
 * seeing what is ticked and what is not at a glance.
 *
 * The company's own country is always ticked and cannot be unticked. A call
 * inside your own country is not an international call, so removing it could
 * only ever be a mistake — and on an account whose own country we cannot read,
 * it is the one entry that stops the list from cutting off local calling.
 */
interface CountryChooserProps {
  options: CountryOption[];
  selected: string[];
  /* The company's own country, or '' when the account does not have one. */
  homeCountry: string;
  homeCountryName: string;
  onToggle: (code: string, checked: boolean) => void;
  onSelectAll: () => void;
  onClearAll: () => void;
  /* True when the plan itself limits where this company can call. */
  isPlanLimited: boolean;
}

const CountryChooser = ({
  options,
  selected,
  homeCountry,
  homeCountryName,
  onToggle,
  onSelectAll,
  onClearAll,
  isPlanLimited,
}: CountryChooserProps) => {
  const [query, setQuery] = useState('');

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return options;
    return options.filter(
      (option) =>
        option.label.toLowerCase().includes(needle) || option.value.toLowerCase().includes(needle),
    );
  }, [options, query]);

  const chosen = new Set(selected);
  const nameOf = (code: string) => options.find((o) => o.value === code)?.label || code;

  return (
    <div className="crb-mp">
      {selected.length ? (
        <div className="cr-chips crb-mp-chips" aria-label="Allowed countries">
          {selected.map((code) =>
            homeCountry && code === homeCountry ? (
              <span key={code} className="cr-chip" title="Your own country — always allowed">
                {nameOf(code)}
              </span>
            ) : (
              <span key={code} className="cr-chip">
                {nameOf(code)}
                <button
                  type="button"
                  className="crb-chip-x"
                  aria-label={`Remove ${nameOf(code)}`}
                  onClick={() => onToggle(code, false)}
                >
                  <X size={12} aria-hidden />
                </button>
              </span>
            ),
          )}
        </div>
      ) : null}

      <div className="crb-mp-bar">
        <label className="cr-tb-s crb-mp-search">
          <Search size={14} aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search countries…"
            aria-label="Search countries"
          />
        </label>
        <button type="button" className="cr-btn sm" onClick={onSelectAll}>
          Select all
        </button>
        <button type="button" className="cr-btn sm ghost" onClick={onClearAll}>
          Clear all
        </button>
        <span className="cr-mut crb-mp-count">
          {selected.length} of {options.length} chosen
        </span>
      </div>

      <ul className="crb-mp-list" aria-label="Countries">
        {visible.length === 0 ? (
          <li className="crb-mp-none">No country matches your search.</li>
        ) : (
          visible.map((option) => {
            const isHome = Boolean(homeCountry) && option.value === homeCountry;
            const on = isHome || chosen.has(option.value);
            return (
              <li key={option.value}>
                <label className={on ? 'crb-mp-o sel' : 'crb-mp-o'}>
                  <input
                    type="checkbox"
                    className="crb-chk"
                    checked={on}
                    disabled={isHome}
                    onChange={(event) => onToggle(option.value, event.target.checked)}
                  />
                  <span className="crb-mp-ol">{option.label}</span>
                  {isHome ? <small>Your own country — always allowed</small> : null}
                </label>
              </li>
            );
          })
        )}
      </ul>

      {isPlanLimited ? (
        <div className="cr-fld-h">Limited to the countries your plan covers.</div>
      ) : null}
      {!homeCountry ? (
        <div className="cr-fld-h crb-warn-t">
          Your country was not detected. Tick{' '}
          {homeCountryName === 'your country' ? 'your own country' : homeCountryName} before you
          save.
        </div>
      ) : null}
    </div>
  );
};

/* The same pill on every choice that costs two call legs. */
const BothLegs = () => (
  <span className="cr-badge cr-badge-cost">
    <DollarSign size={11} aria-hidden />
    Billed for both legs
  </span>
);

const NotActiveYet = () => (
  <CrPill tone="soon" icon={<Clock size={11} aria-hidden />}>
    Not active yet
  </CrPill>
);

const onOff = (v: boolean) => (v ? 'On' : 'Off');

/* Review-drawer rows: label and anchor per switch. */
const SWITCH_ROWS: [keyof PermissionsForm, string, string][] = [
  ['international_restricted', 'Only allow calls to chosen countries', 'calling-countries'],
  ['allow_office_or_group_caller_id', 'Team may use office/group number as caller ID', 'calling-cid'],
  ['allow_hidden_caller_id', 'Team may hide caller ID', 'calling-cid'],
  ['allow_external_transfer', 'Transfer outside the company', 'calling-transfer'],
  ['allow_international_transfer', 'Transfer to international numbers', 'calling-transfer'],
  ['allow_outbound_call_external_transfer', 'Transfer a call the team made', 'calling-outbound-transfer'],
  ['allow_ivr_external_forwarding', 'Menu keys may forward outside', 'calling-ivr'],
  ['ivr_external_forwarding_domestic_only', 'Menu forwarding: own country only', 'calling-ivr'],
];

const CompanyCallingPermissions = () => {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<PermissionsForm>(DEFAULT_FORM);
  /* What the form is compared with: the loaded values, and the sent ones from
     the moment a save succeeds, so the header settles without waiting for the
     re-read. */
  const [baseline, setBaseline] = useState<PermissionsForm>(DEFAULT_FORM);
  const { user } = useUser();
  const { homeCountry, homeCountryName } = useHomeCountry();
  const { ask, dialog } = useRiskConfirm();

  /* Which countries an admin may even choose from.

     `companies.allow_country` is filled at signup from the plan the company
     bought, so it says what the PLAN covers rather than what the admin wants.
     That makes it the right menu and the wrong place to save the answer — the
     console cannot write that column at all. When a plan carries no list, every
     country is offered, because an empty plan list means "no plan limit" and
     not "nowhere". */
  const planCountries = useMemo(
    () => toCountryList(normalizeDidCountries(user?.company_info?.allow_country)),
    [user?.company_info?.allow_country],
  );

  const countryOptions = useMemo<CountryOption[]>(() => {
    if (!planCountries.length) return COUNTRY_OPTIONS;
    const allowed = new Set(planCountries);
    const fromPlan = COUNTRY_OPTIONS.filter((option) => allowed.has(option.value));
    /* A plan naming a country our own list does not know would otherwise vanish
       from the menu, so it is added back under its code rather than dropped. */
    const known = new Set(fromPlan.map((option) => option.value));
    const missing = planCountries
      .filter((code) => !known.has(code))
      .map((code) => ({ label: code, value: code }));
    return [...fromPlan, ...missing].sort((a, b) => a.label.localeCompare(b.label));
  }, [planCountries]);

  const isPlanLimited = planCountries.length > 0;

  const {
    data: companyDefaultTemplate = null,
    isLoading,
    isError,
  } = useQuery<CompanyDefaultTemplate | null>({
    queryKey: COMPANY_DEFAULTS_QUERY_KEY,
    queryFn: fetchCompanyDefaults,
  });

  const savedSettings = useMemo(
    () => toSettingsObject(companyDefaultTemplate?.settings),
    [companyDefaultTemplate],
  );

  const savedForm = useMemo(() => buildFormFromSettings(savedSettings), [savedSettings]);

  useEffect(() => {
    setForm(savedForm);
    setBaseline(savedForm);
  }, [savedForm]);

  const { mutateAsync: savePermissions, isPending: isSaving } = useMutation({
    mutationFn: saveCompanyDefaults,
    onSuccess: (response: any) => {
      handleAlert({
        text: response?.data?.message || 'Calling permissions saved',
        type: 'success',
      });
      /* The whole company record is invalidated, not just this card. Policies,
         holidays and emergency address all read the same row, so a save here must
         make them re-read — otherwise the next card saves a merge built on a stale
         blob and silently drops what was just written. */
      queryClient.invalidateQueries({ queryKey: COMPANY_DEFAULTS_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: ['userTemplateList'] });
    },
  });

  const updateForm = (patch: Partial<PermissionsForm>) =>
    setForm((prev) => ({ ...prev, ...patch }));

  /* Turning the parent off clears the child, so a stored "domestic only" can
     never sit under a setting that is switched off. */
  const setIvrExternalForwarding = (checked: boolean) =>
    updateForm({
      allow_ivr_external_forwarding: checked,
      ivr_external_forwarding_domestic_only: checked && form.ivr_external_forwarding_domestic_only,
    });

  /* Turning the parent off takes the child with it, in the form as well as in the
     payload, so the screen never shows an international permission sitting under a
     transfer permission that is switched off. */
  const setExternalTransfer = (checked: boolean) =>
    updateForm({
      allow_external_transfer: checked,
      allow_international_transfer: checked ? form.allow_international_transfer : false,
    });

  /* The company's own country is added on every write, not only on the tick.
     An admin who restricts calling and forgets to tick their own country would
     otherwise store a rule that treats every local call as a call abroad — the
     one mistake on this screen that could stop a business answering its own
     phones. Sorted on the way out as well, so that ticking a country and
     unticking it again leaves the form exactly as it was found. */
  const withHomeCountry = (codes: string[]): string[] =>
    [...(homeCountry && !codes.includes(homeCountry) ? [...codes, homeCountry] : codes)].sort();

  const setInternationalRestricted = (checked: boolean) =>
    updateForm({
      international_restricted: checked,
      /* Turning the restriction on with nothing chosen would read as "nowhere
         abroad", which is a real answer but never the one somebody means by
         ticking a box. They start from the countries already stored, plus home. */
      international_countries: checked ? withHomeCountry(form.international_countries) : [],
    });

  const toggleCountry = (code: string, checked: boolean) =>
    updateForm({
      international_countries: withHomeCountry(
        checked
          ? [...form.international_countries.filter((item) => item !== code), code]
          : form.international_countries.filter((item) => item !== code),
      ),
    });

  const selectAllCountries = () =>
    updateForm({ international_countries: withHomeCountry(countryOptions.map((o) => o.value)) });

  const clearAllCountries = () => updateForm({ international_countries: withHomeCountry([]) });

  /* Saving is refused while the company record is still loading, already
     saving, or - the one that loses data - failed to load. With the read
     failed the form below holds this screen's built-in defaults rather than
     the company's saved values, and `only` does not help: it protects every
     OTHER section and writes the defaults straight over this one. */
  const gate = companySaveGate({ loading: isLoading, loadFailed: isError, saving: isSaving });

  /* The prototype's warnings before saving, in this server's terms: a
     restriction with nothing chosen refuses every call abroad (see
     src/lib/international-calling.ts), it does not allow them all. */
  const risks = (): Risk[] => {
    const out: Risk[] = [];
    if (form.international_restricted && !form.international_countries.length)
      out.push({
        title: 'Restriction with no countries',
        message: 'With no country chosen, every call to another country is refused.',
      });
    if (baseline.allow_ivr_external_forwarding && !form.allow_ivr_external_forwarding)
      out.push({
        title: 'Phone-menu forwarding turned off',
        message:
          'Every menu key that forwards to an outside number is blocked, including menus that already exist.',
      });
    if (baseline.allow_external_transfer && !form.allow_external_transfer)
      out.push({
        title: 'Outside transfers turned off',
        message: 'Team members will no longer be able to hand live calls to outside numbers.',
      });
    return out;
  };

  const handleSave = async (): Promise<boolean> => {
    if (!gate.canSave) {
      handleAlert({ text: gate.reason as string, type: 'error' });
      return false;
    }
    if (!(await ask(risks()))) return false;

    // Merge, never replace: the Company Default row also carries the rest of the
    // company defaults blob, and other screens write into it.
    const nextSettings = {
      ...savedSettings,
      [PERMISSIONS_KEY]: buildPermissionsPayload(form),
    };

    try {
      await savePermissions({
        uuid: companyDefaultTemplate?.uuid,
        settings: nextSettings,
        greetings: toGreetingsObject(companyDefaultTemplate?.greetings),
        only: [PERMISSIONS_KEY],
      });
    } catch {
      return false;
    }
    setBaseline(form);
    return true;
  };

  const dirty = !isLoading && !sameValue(form, baseline);

  /* Saved by the header's Save settings (rules-kit/save-registry.tsx). */
  useSaveUnit({
    id: 'calling-permissions',
    label: 'Calling',
    anchor: 'calling-countries',
    dirty,
    saving: isSaving,
    blockedReason: gate.canSave || isSaving ? null : gate.reason,
    save: handleSave,
    discard: () => setForm(baseline),
    changes: () => {
      const out = SWITCH_ROWS.filter(([key]) => form[key] !== baseline[key]).map(
        ([key, label, anchor]) => ({
          label,
          from: onOff(baseline[key] as boolean),
          to: onOff(form[key] as boolean),
          anchor,
        }),
      );
      if (
        form.international_restricted &&
        !sameValue(form.international_countries, baseline.international_countries)
      ) {
        const names = (codes: string[]) =>
          codes.length
            ? codes
                .map((code) => COUNTRY_OPTIONS.find((o) => o.value === code)?.label || code)
                .join(', ')
            : 'None';
        out.push({
          label: 'Allowed countries',
          from: names(baseline.international_countries),
          to: names(form.international_countries),
          anchor: 'calling-countries',
        });
      }
      return out;
    },
  });

  if (isLoading) return <CrSkeleton lines={8} />;

  const restrictedNone = form.international_restricted && !form.international_countries.length;
  const posture: [boolean, string][] = [
    [
      form.international_restricted,
      !form.international_restricted
        ? 'Every country can be called.'
        : restrictedNone
          ? 'No calls to other countries are allowed.'
          : `Calls limited to ${form.international_countries.length} ${
              form.international_countries.length === 1 ? 'country' : 'countries'
            }.`,
    ],
    [
      !form.allow_external_transfer || !form.allow_international_transfer,
      !form.allow_external_transfer || !form.allow_international_transfer
        ? 'Transfers to other countries are blocked.'
        : 'Live calls can be handed to numbers abroad.',
    ],
    [
      !form.allow_outbound_call_external_transfer,
      !form.allow_outbound_call_external_transfer
        ? 'Outbound calls cannot be passed to outside numbers.'
        : 'Outbound calls can be passed on — you pay for both legs.',
    ],
    [
      !form.allow_ivr_external_forwarding || form.ivr_external_forwarding_domestic_only,
      !form.allow_ivr_external_forwarding
        ? 'Menu keys cannot forward outside.'
        : form.ivr_external_forwarding_domestic_only
          ? 'Menus may forward only inside your own country.'
          : 'Menu keys may forward abroad — billed for both legs.',
    ],
  ];

  return (
    <div className="cr-stack">
      <CrBanner tone="info" compact title="Why this tab matters">
        A transfer or menu forward to an outside number uses two call legs and you are billed for
        both. These settings are your main protection against expensive or fraudulent calls abroad.
      </CrBanner>

      {isError ? (
        <CrBanner tone="danger" title="We could not load the saved permissions">
          Showing defaults, not saved values. Saving is off until they load. Reload the page.
        </CrBanner>
      ) : null}

      <CrCard title="Cost and fraud posture" desc="A quick read of the choices below.">
        <ul className="crb-posture">
          {posture.map(([good, text]) => (
            <li key={text} className={good ? 'good' : 'warn'}>
              {good ? (
                <CheckCircle2 size={14} aria-hidden />
              ) : (
                <AlertTriangle size={14} aria-hidden />
              )}
              <span>{text}</span>
            </li>
          ))}
        </ul>
      </CrCard>

      {/* First on the page on purpose. Every other control here limits what
          happens to a call that already exists; this one limits what can be
          dialled at all, and it is the only one where a mistake shows up as
          money on an invoice. */}
      <CrSection
        id="calling-countries"
        icon={<Globe2 />}
        title="Calling other countries"
        badges={<CrStatus kind="active" />}
        desc={INTERNATIONAL_ACTIVE_NOTE}
      >
        <CrCard>
          {!form.international_restricted ? (
            <CrBanner tone="warn" compact title="Every country is allowed until you pick a list">
              Calls can be made to any country. Nothing is restricted.
            </CrBanner>
          ) : null}
          <CrRow
            title="Only allow calls to the countries chosen below"
            titleId="calling-restrict-t"
            desc="Turn on and tick countries to restrict. Unticked countries are refused."
            control={
              <CrToggle
                labelledby="calling-restrict-t"
                checked={form.international_restricted}
                onChange={setInternationalRestricted}
              />
            }
          />
          {form.international_restricted ? (
            <div className="cr-fld">
              <div className="cr-fld-l">Allowed countries</div>
              <CountryChooser
                options={countryOptions}
                selected={form.international_countries}
                homeCountry={homeCountry || ''}
                homeCountryName={homeCountryName}
                onToggle={toggleCountry}
                onSelectAll={selectAllCountries}
                onClearAll={clearAllCountries}
                isPlanLimited={isPlanLimited}
              />
              <div className="cr-fld-h">
                {describeCompanyRule({
                  restricted: form.international_restricted,
                  countries: form.international_countries,
                })}
              </div>
            </div>
          ) : null}
          {restrictedNone ? (
            <CrBanner tone="warn" compact title="No countries chosen">
              Until you choose at least one country, every call to another country is refused.
            </CrBanner>
          ) : null}
        </CrCard>
      </CrSection>

      <CrSection
        id="calling-cid"
        icon={<User />}
        title="Outbound caller ID"
        badges={<CrStatus kind="soon" />}
        desc="People can currently choose only the numbers assigned to them."
      >
        <CrCard tone="soon">
          <CrRow
            title="Allow team members to use the office number or group numbers they belong to as caller ID"
            titleId="calling-cid-office-t"
            badges={<NotActiveYet />}
            desc="Would show the office or group number instead of their own."
            control={
              <CrToggle
                labelledby="calling-cid-office-t"
                checked={form.allow_office_or_group_caller_id}
                onChange={(checked) => updateForm({ allow_office_or_group_caller_id: checked })}
              />
            }
          />
          <CrRow
            title="Allow team members to hide their caller ID; calls appear as “unknown”"
            titleId="calling-cid-hide-t"
            badges={<NotActiveYet />}
            desc="Your number still shows today. The person called would see no number."
            control={
              <CrToggle
                labelledby="calling-cid-hide-t"
                checked={form.allow_hidden_caller_id}
                onChange={(checked) => updateForm({ allow_hidden_caller_id: checked })}
              />
            }
          />
        </CrCard>
      </CrSection>

      <CrSection
        id="calling-transfer"
        icon={<ExternalLink />}
        title="Transferring calls"
        badges={<CrStatus kind="active" />}
        desc="Handing a live call to a number outside the company."
      >
        <CrCard title="Transferring a call outside the company" badges={<BothLegs />}>
          <CrRow
            title="Allow team members to transfer calls outside of the company"
            titleId="calling-ext-t"
            desc="Hands a live call to any outside number. Off stops transfers to outside numbers."
            control={
              <CrToggle
                labelledby="calling-ext-t"
                checked={form.allow_external_transfer}
                onChange={setExternalTransfer}
              />
            }
          />
          {form.allow_external_transfer ? (
            <CrIndent>
              <CrRow
                title="Allow transfers to international numbers"
                titleId="calling-intl-t"
                desc="Also allows numbers abroad. Off stops transfers to other countries."
                control={
                  <CrToggle
                    labelledby="calling-intl-t"
                    checked={form.allow_international_transfer}
                    onChange={(checked) => updateForm({ allow_international_transfer: checked })}
                  />
                }
              />
            </CrIndent>
          ) : (
            <CrBanner tone="warn" compact title="Outside transfers are blocked">
              Team members cannot hand live calls to outside numbers, at home or abroad.
            </CrBanner>
          )}
        </CrCard>
        <CrCard
          id="calling-outbound-transfer"
          title="Transferring a call your team made"
          badges={<BothLegs />}
        >
          <CrRow
            title="Allow transferring an outbound call to an external number"
            titleId="calling-out-t"
            desc="Lets people pass on a call they placed themselves. You pay for both legs — leave off unless needed."
            control={
              <CrToggle
                labelledby="calling-out-t"
                checked={form.allow_outbound_call_external_transfer}
                onChange={(checked) =>
                  updateForm({ allow_outbound_call_external_transfer: checked })
                }
              />
            }
          />
        </CrCard>
      </CrSection>

      <CrSection
        id="calling-ivr"
        icon={<List />}
        title="Sending a caller out of a phone menu"
        badges={<CrStatus kind="active" />}
        desc="Forwarding from IVR menus to outside numbers."
      >
        <CrCard>
          <CrRow
            title="Let a menu key forward to an outside number"
            titleId="calling-ivr-t"
            badges={<BothLegs />}
            desc="You are billed for both legs. Off blocks every menu key that forwards outside — existing menus included."
            control={
              <CrToggle
                labelledby="calling-ivr-t"
                checked={form.allow_ivr_external_forwarding}
                onChange={setIvrExternalForwarding}
              />
            }
          />
          {form.allow_ivr_external_forwarding ? (
            <CrIndent>
              <CrRow
                title="Only to numbers in your own country"
                titleId="calling-ivr-dom-t"
                desc="On keeps a menu from dialling abroad."
                control={
                  <CrToggle
                    labelledby="calling-ivr-dom-t"
                    checked={form.ivr_external_forwarding_domestic_only}
                    onChange={(checked) =>
                      updateForm({ ivr_external_forwarding_domestic_only: checked })
                    }
                  />
                }
              />
            </CrIndent>
          ) : (
            <CrBanner tone="warn" compact title="All menu forwarding is blocked">
              Every menu key that forwards to an outside number stops working, including menus that
              already exist.
            </CrBanner>
          )}
        </CrCard>
      </CrSection>

      <CrLive>
        Country, transfer and menu rules are enforced by the switch and reach it within about a
        minute.
      </CrLive>
      {dialog}
    </div>
  );
};

export default CompanyCallingPermissions;
