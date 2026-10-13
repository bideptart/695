/* Corrected 19 Sep 2026, after reading the running default-api on 181.

   The idle timeout was badged "app-only" and described as reaching this app
   alone. It is enforced server-side: AuthMiddleware.js:154-164 deletes the
   device-session row and returns 401 {"reason":"idle_timeout"} once the limit
   passes; idleSecondsFor() is ScimService.js:38-42; values under 60 seconds are
   ignored.

   Understating a security control is not a harmless caution. This page is what
   an enterprise buyer is shown, and it was answering "no" to a question the
   platform answers "yes". */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Clock,
  Globe,
  History,
  Info,
  KeyRound,
  Lock,
  TriangleAlert,
  Users,
  X,
  Zap,
} from 'lucide-react';

import Loader from '@/components/custom/loader';
import { getEnv, handleAlert } from '@/lib/utils';
import { getUserList } from '@/services/api';
import { useUser } from '@/hooks/use-user';
import {
  type AllowlistAuditEntry,
  type AllowlistEntry,
  type AllowlistKind,
  type BreakGlassWindow,
  appendAudit,
  matches as ipMatchesCidr,
  migrateLegacyAllowlist,
} from '@/lib/ip-allowlist';
import { resolvedRoleKey } from '@/pages/admin-settings/roles/role-names';
import IpListPanel, { type IpListPanelHandle, IP_LIST_MAX_ENTRIES } from './ip-list-panel';
import {
  COMPANY_DEFAULTS_QUERY_KEY,
  fetchCompanyDefaults,
  saveCompanyDefaults,
} from '@/lib/company-defaults';
import { companySaveGate } from '@/lib/company-settings-save';
import { fetchAllPages, PEOPLE_MAX_PAGES } from '@/lib/fetch-all-pages';
import {
  CrBanner,
  CrField,
  CrGlance,
  CrLive,
  CrPill,
  CrSeg,
  CrStatus,
  CrToggle,
  sameValue,
  useSaveUnit,
  type UnitChange,
} from './rules-kit';
import { CrdDrawer, CrdModal, SecCard, Timeline, useRiskConfirm, type Risk } from './crd-parts';

/**
 * Company security
 * -----------------------------------------------------------------------------
 * This platform already has a "Security & Privacy" page, but it lives under
 * My Account (src/pages/settings/security/index.tsx) and it is personal: your
 * own password, your own signed-in devices. There was no place to write down a
 * rule that applies to the whole company. This page is that place.
 *
 * Storage follows the same route as the rest of Company info: one row per
 * section in the company's `company_settings` table (section
 * `company_security`; older tenants still fall back to the "Company Default"
 * user_template row). Everything written from here is namespaced under
 * `settings.company_security`, and the rest of the record is spread through
 * untouched on save.
 *
 * ---------------------------------------------------------------------------
 * WHAT READS EACH KEY (re-checked against the LIVE api2 build, 9 Sep 2026)
 * ---------------------------------------------------------------------------
 *   ip_allowlist   default-api AuthController.login + AuthMiddleware, enforced
 *                  since 2 Sep 2026 (IP_ALLOWLIST_ENFORCEMENT_ENABLED=true).
 *   idle_timeout   src/hooks/use-idle-timeout.ts — this browser signs the idle
 *                  person out; the API never checks a session's age, so the
 *                  card says "In this app only".
 *   sso            default-api AuthController samlLogin / samlAcs / samlMetadata
 *                  / ssoResolve read `company_settings` section company_security
 *                  key `sso` (enabled, idp_sso_url, idp_certificate) straight
 *                  from the company's own database. LIVE: the sign-in page's
 *                  "Continue with SSO" resolves the work email to the company
 *                  and redirects to the recorded IdP URL. idp_entity_id and
 *                  single_logout_uri are stored but not read.
 *   mfa            default-api AuthController.login (the "recognised device"
 *                  token shortcut) and sendOtp (the 30-day skip) — the anchored
 *                  dist patch backend-patches/default-api/
 *                  patch_auth_mfa_required_signin.py. The badge is driven by
 *                  MFA_ENFORCEMENT_LIVE below; flip it only once the patch is
 *                  applied on the box that takes sign-ins.
 *
 * A security page that looks live but is not is worse than no page at all,
 * because an admin reads it and believes they are covered. Every card below
 * carries a `status` saying which it is: "Coming soon" where the server does
 * not act on the key yet, "In this app only" where the browser does the work.
 * If a key's reader changes, change that card's status and rewrite its note —
 * do not leave a stale reassurance in place.
 */

const SECURITY_KEY = 'company_security';
const SECURITY_SCHEMA_VERSION = 1;

/* Whether the sign-in server honours `mfa.required` / `mfa.exempt_user_uuids`.
   True only once backend-patches/default-api/patch_auth_mfa_required_signin.py
   has been applied to the default-api that serves this portal. Applied and
   proven on api2 (unified) 9 Sep 2026 18:33 UTC. A build for a portal whose
   API does not carry it (unified2-5 -> api3/api4, 695, ucaas.in) must set this
   back to false: the two MFA cards then keep their "Coming soon" badge and say
   so; nothing else changes. */
const MFA_ENFORCEMENT_LIVE = true;

/* What the sign-in server actually does, read from the live code on 9 Sep
   2026 (default-api AuthController + security-api AlertRules). Shown in the
   "fixed by the platform" block at the bottom so an admin reads real values,
   not a description of some other product. */

/* other established systems: minimum 300 seconds (5 minutes), maximum 28800 seconds (8 hours).
   Expressed in minutes here because that is how an admin thinks about it; the
   value is stored in seconds, which is the unit other established systems itself uses. */
const IDLE_MIN_MINUTES = 5;
const IDLE_MAX_MINUTES = 480;

/* How long a pre-armed emergency bypass stays open. Long enough to be useful
   if a home connection's address changes overnight; short enough that arming
   it and forgetting about it is not a standing hole. */
const BREAK_GLASS_HOURS = 2;

/* Where a browser can ask what its own public address is. Run client-side
   because the alternative - a same-origin endpoint that echoes the request's
   source IP back - needs a backend deploy this session cannot make (see the
   file header). api64.ipify.org answers with IPv6 when the browser has v6
   connectivity and falls back to IPv4 otherwise, so one call covers both. */
const MY_IP_LOOKUP_URL = 'https://api64.ipify.org?format=json';

/* Roles this platform treats as administrative. the usual hard rule is that
   Company, Office and Regional Admins cannot be put on the MFA exception list;
   this account's nearest equivalents are ADMIN and SUB-ADMIN, which is also
   what the server's own MFA_ADMIN_ROLES holds.

   The RESOLVED role key is read first. Matching on a role's NAME as well is
   kept and is deliberate: a custom role called "Billing Admin" carries admin
   powers here even though it is not one of the built-in values. But the name
   is now a widening on top of the key rather than a substitute for it --
   reading the name FIRST meant an account owner whose custom role is called
   "Reports and monitoring" was read as not an administrator, and could be put
   on the MFA exception list. SUPER-ADMIN and SUPERADMIN are out of the list
   because they are not keys this server ever issues; the word is reserved on
   the way in instead (item C14). */
const ADMIN_ROLE_KEYS = ['ADMIN', 'SUB-ADMIN'];

interface SecurityForm {
  mfa_required: boolean;
  mfa_exempt_user_uuids: string[];
  idle_timeout_enabled: boolean;
  idle_timeout_minutes: string;
  ip_allow_enabled: boolean;
  ip_allow_entries: AllowlistEntry[];
  ip_block_enabled: boolean;
  ip_block_entries: AllowlistEntry[];
  ip_allowlist_audit: AllowlistAuditEntry[];
  ip_allowlist_break_glass: BreakGlassWindow | null;
  sso_enabled: boolean;
  sso_idp_entity_id: string;
  sso_idp_sso_url: string;
  sso_idp_certificate: string;
  sso_single_logout_uri: string;
}

const DEFAULT_FORM: SecurityForm = {
  /* Off until the company saves it on. The server treats "nothing saved" as
     "not required", so the switch must show that — showing it On for a
     company that never saved would tell an admin they are covered when they
     are not. (Earlier this defaulted to On as a written-down intent, back when
     nothing read the key.) */
  mfa_required: false,
  mfa_exempt_user_uuids: [],
  idle_timeout_enabled: false,
  idle_timeout_minutes: '30',
  ip_allow_enabled: false,
  ip_allow_entries: [],
  ip_block_enabled: false,
  ip_block_entries: [],
  ip_allowlist_audit: [],
  ip_allowlist_break_glass: null,
  sso_enabled: false,
  sso_idp_entity_id: '',
  sso_idp_sso_url: '',
  sso_idp_certificate: '',
  sso_single_logout_uri: '',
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

const toStringValue = (value: any, fallback: string): string =>
  typeof value === 'string' ? value : typeof value === 'number' ? String(value) : fallback;

const toBoolean = (value: any, fallback: boolean): boolean =>
  typeof value === 'boolean' ? value : fallback;

const toUuidList = (value: any): string[] =>
  Array.isArray(value)
    ? value.filter((item) => typeof item === 'string' && item.trim() !== '')
    : [];

const buildFormFromSettings = (settings: Record<string, any>): SecurityForm => {
  const security = settings?.[SECURITY_KEY] || {};
  const mfa = security?.mfa || {};
  const idle = security?.idle_timeout || {};
  const allowlist = migrateLegacyAllowlist(security?.ip_allowlist);
  const sso = security?.sso || {};

  const storedSeconds = Number(idle?.seconds);
  const storedMinutes =
    Number.isFinite(storedSeconds) && storedSeconds > 0
      ? String(Math.round(storedSeconds / 60))
      : DEFAULT_FORM.idle_timeout_minutes;

  return {
    mfa_required: toBoolean(mfa?.required, DEFAULT_FORM.mfa_required),
    mfa_exempt_user_uuids: toUuidList(mfa?.exempt_user_uuids),
    idle_timeout_enabled: toBoolean(idle?.enabled, DEFAULT_FORM.idle_timeout_enabled),
    idle_timeout_minutes: storedMinutes,
    ip_allow_enabled: allowlist.allow.enabled,
    ip_allow_entries: allowlist.allow.entries,
    ip_block_enabled: allowlist.block.enabled,
    ip_block_entries: allowlist.block.entries,
    ip_allowlist_audit: allowlist.audit_log,
    ip_allowlist_break_glass: allowlist.break_glass ?? null,
    sso_enabled: toBoolean(sso?.enabled, DEFAULT_FORM.sso_enabled),
    sso_idp_entity_id: toStringValue(sso?.idp_entity_id, DEFAULT_FORM.sso_idp_entity_id),
    sso_idp_sso_url: toStringValue(sso?.idp_sso_url, DEFAULT_FORM.sso_idp_sso_url),
    sso_idp_certificate: toStringValue(sso?.idp_certificate, DEFAULT_FORM.sso_idp_certificate),
    sso_single_logout_uri: toStringValue(
      sso?.single_logout_uri,
      DEFAULT_FORM.sso_single_logout_uri,
    ),
  };
};

const buildSecurityPayload = (form: SecurityForm) => ({
  version: SECURITY_SCHEMA_VERSION,
  updated_at: new Date().toISOString(),
  mfa: {
    required: form.mfa_required,
    /* Kept empty when MFA is not required, so a later reader can never mistake
       a leftover exception list for people who are currently being skipped. */
    exempt_user_uuids: form.mfa_required ? form.mfa_exempt_user_uuids : [],
  },
  idle_timeout: {
    enabled: form.idle_timeout_enabled,
    // Seconds, matching the unit other established systems stores and validates in.
    seconds: form.idle_timeout_enabled ? Number(form.idle_timeout_minutes) * 60 : null,
  },
  ip_allowlist: {
    /* Two fully independent lists, each with its own toggle - not a single
       list with a mode switch. A block match is always checked first and
       always wins, whatever the allow list says (see evaluateIpAllowlist in
       lib/ip-allowlist.ts); entries are kept even while a list is off, so
       pausing one never means retyping it later. */
    allow: {
      enabled: form.ip_allow_enabled,
      entries: form.ip_allow_entries,
    },
    block: {
      enabled: form.ip_block_enabled,
      entries: form.ip_block_entries,
    },
    audit_log: form.ip_allowlist_audit,
    break_glass: form.ip_allowlist_break_glass,
  },
  sso: {
    enabled: form.sso_enabled,
    idp_entity_id: form.sso_idp_entity_id.trim(),
    idp_sso_url: form.sso_idp_sso_url.trim(),
    idp_certificate: form.sso_idp_certificate.trim(),
    single_logout_uri: form.sso_single_logout_uri.trim(),
  },
});

const isWholeNumberInRange = (value: string, min: number, max: number) => {
  if (!/^\d+$/.test(value.trim())) return false;
  const parsed = Number(value);
  return parsed >= min && parsed <= max;
};

const isHttpsUrl = (value: string): boolean => {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
};

const isAdminPerson = (person: any, roleName: string): boolean => {
  const key = resolvedRoleKey(person);
  if (key && ADMIN_ROLE_KEYS.includes(key)) return true;
  /* The deliberate widening, kept: "Billing Admin" is meant to count. */
  return roleName.trim().toUpperCase().includes('ADMIN');
};

interface RosterPerson {
  uuid: string;
  name: string;
  extension: string;
  email: string;
  roleName: string;
  isAdmin: boolean;
}

const toRosterPerson = (person: any): RosterPerson | null => {
  const uuid = String(person?.uuid || person?.user_uuid || '');
  if (!uuid) return null;
  const roleName = String(
    person?.custom_role_data?.name || person?.role_data?.name || person?.role || '',
  );
  return {
    uuid,
    name:
      `${person?.first_name || ''} ${person?.last_name || ''}`.trim() ||
      String(person?.email || 'Unnamed user'),
    extension: String(person?.extension || ''),
    email: String(person?.email || ''),
    roleName: roleName || 'No role',
    isAdmin: isAdminPerson(person, roleName),
  };
};

/* How long a trusted device may skip the emailed code. Fixed by the sign-in
   server (sendOtp's 30-day skip); shown read-only because nothing here can
   change it. The prototype offers a choice the server does not store. */
const TRUSTED_DEVICE_DAYS = 30;

const AUDIT_ACTION_LABEL: Record<AllowlistAuditEntry['action'], string> = {
  add: 'Network added',
  remove: 'Network removed',
  enable: 'List switched on',
  disable: 'List switched off',
  break_glass_armed: 'Emergency bypass armed',
  break_glass_cleared: 'Emergency bypass disarmed',
};

/* Which block holds a validation error, so the header scrolls to it. */
const ERROR_ANCHOR: Record<string, string> = {
  mfa_exempt_user_uuids: 'sec-mfa',
  idle_timeout_minutes: 'sec-idle',
  ip_allow_entries: 'sec-ip',
  ip_allow_ack: 'sec-ip',
  ip_block_entries: 'sec-ip',
  ip_block_ack: 'sec-ip',
  sso_idp_entity_id: 'sec-sso',
  sso_idp_sso_url: 'sec-sso',
  sso_idp_certificate: 'sec-sso',
  sso_single_logout_uri: 'sec-sso',
};

const pad2 = (n: number) => String(n).padStart(2, '0');

/* Ticks on its own so the whole page does not re-render every second. */
const BypassCountdown = ({ until }: { until: string }) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  const s = Math.max(0, Math.round((Date.parse(until) - now) / 1000));
  return <>{`${Math.floor(s / 3600)}h ${pad2(Math.floor((s % 3600) / 60))}m ${pad2(s % 60)}s`}</>;
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const CompanySecurity = () => {
  const queryClient = useQueryClient();
  const { user } = useUser();
  const actorUuid = String(user?.user_info?.uuid || '');
  const actorName =
    `${user?.user_info?.first_name || ''} ${user?.user_info?.last_name || ''}`.trim() ||
    String(user?.user_info?.email || 'An admin');
  /* The SAML service-provider addresses are per company: the sign-in server
     mounts them at /api/auth/sso/saml/<company uuid>/{metadata,acs,login}
     (SAML_SP_BASE_URL on the box; the same host this portal's API calls go
     to). An identity provider needs these three when the platform is added
     as an application. */
  const companyUuid = String(
    user?.company_info?.uuid || (user as any)?.company_uuid || user?.user_info?.company_uuid || '',
  );
  const samlSpBase = companyUuid
    ? `${String(getEnv().VITE_API_BASE_URL || '').replace(/\/+$/, '')}/api/auth/sso/saml/${companyUuid}`
    : '';

  const [form, setForm] = useState<SecurityForm>(DEFAULT_FORM);
  const [peopleSearch, setPeopleSearch] = useState('');
  /* The lockout acknowledgement is deliberately not stored, and deliberately
     kept as two independent booleans: the allow list and the block list are
     two independent decisions to save, each with its own lockout risk, and
     ticking the box for one must never silently cover the other. Re-ticking
     on every save is the point. */
  const [allowLockoutAcknowledged, setAllowLockoutAcknowledged] = useState(false);
  const [blockLockoutAcknowledged, setBlockLockoutAcknowledged] = useState(false);

  /* ------------------------------------------------------- the allowlist UI */

  /* Which list is on screen. The two lists are independent data - own
     switch, own entries - but only one is shown at a time; the switcher
     marks the one holding a problem. */
  const [activeListTab, setActiveListTab] = useState<AllowlistKind>('allow');
  const allowPanelRef = useRef<IpListPanelHandle | null>(null);
  const blockPanelRef = useRef<IpListPanelHandle | null>(null);

  /* Looked up once per visit to the page, not on every keystroke or render -
     it is a real network call to a third party, and there is no reason to
     repeat it. `null` = not looked up yet, `''` = looked up and failed. */
  const [myIp, setMyIp] = useState<string | null>(null);
  const [myIpLoading, setMyIpLoading] = useState(false);
  const lookupStarted = useRef(false);

  useEffect(() => {
    if (lookupStarted.current) return;
    lookupStarted.current = true;
    setMyIpLoading(true);
    fetch(MY_IP_LOOKUP_URL)
      .then((response) => (response.ok ? response.json() : Promise.reject(response.status)))
      .then((data) => setMyIp(typeof data?.ip === 'string' ? data.ip : ''))
      .catch(() => setMyIp(''))
      .finally(() => setMyIpLoading(false));
  }, []);

  const [activityOpen, setActivityOpen] = useState(false);
  const [armOpen, setArmOpen] = useState(false);
  const [armReason, setArmReason] = useState('');
  const [armAck, setArmAck] = useState(false);
  const [armError, setArmError] = useState('');
  const { ask: askRisks, dialog: riskDialog } = useRiskConfirm();

  const {
    data: companyDefaultTemplate = null,
    isLoading,
    isError,
  } = useQuery({
    queryKey: COMPANY_DEFAULTS_QUERY_KEY,
    queryFn: fetchCompanyDefaults,
  });

  /* The exception list needs real people to choose from, and it needs each
     person's role so the admin rule can actually be applied rather than merely
     described. Read-only use of the existing roster endpoint. */
  const { data: roster = [], isLoading: isRosterLoading } = useQuery({
    queryKey: ['companySecurityRoster'],
    queryFn: () => fetchAllPages(getUserList, {}, { maxPages: PEOPLE_MAX_PAGES }),
    select: (rows: any): RosterPerson[] =>
      ((rows || []) as any[])
        .map(toRosterPerson)
        .filter((person): person is RosterPerson => person !== null),
  });

  const savedSettings = useMemo(
    () => toSettingsObject(companyDefaultTemplate?.settings),
    [companyDefaultTemplate],
  );

  const savedForm = useMemo(() => buildFormFromSettings(savedSettings), [savedSettings]);

  useEffect(() => {
    setForm(savedForm);
    setAllowLockoutAcknowledged(false);
    setBlockLockoutAcknowledged(false);
  }, [savedForm]);

  const { mutateAsync: saveSecurity, isPending: isSaving } = useMutation({
    mutationFn: saveCompanyDefaults,
    onSuccess: (response: any) => {
      handleAlert({
        text: response?.data?.message || 'Company security settings saved',
        type: 'success',
      });
      /* The whole company record is invalidated, not just this page. Policies,
         holidays and the emergency address all live in the same row, so a save
         here must make them re-read — otherwise the next page saves a merge
         built on a stale blob and silently drops what was just written. */
      queryClient.invalidateQueries({ queryKey: COMPANY_DEFAULTS_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: ['userTemplateList'] });
      setAllowLockoutAcknowledged(false);
      setBlockLockoutAcknowledged(false);
    },
  });

  const updateForm = (patch: Partial<SecurityForm>) => setForm((prev) => ({ ...prev, ...patch }));

  const logAllowlistAction = (action: AllowlistAuditEntry['action'], detail: string) => {
    updateForm({
      ip_allowlist_audit: appendAudit(form.ip_allowlist_audit, {
        at: new Date().toISOString(),
        actor_uuid: actorUuid || undefined,
        actor_name: actorName,
        action,
        detail,
      }),
    });
  };

  /* One pair of handlers, parameterised by which list, rather than four
     near-identical functions - the allow list and the block list add/remove
     entries and enable/disable the same way, they just write into a
     different half of `form` and log a different word. */
  const addEntry = (kind: AllowlistKind, entry: AllowlistEntry) => {
    if (kind === 'allow') {
      updateForm({ ip_allow_entries: [...form.ip_allow_entries, entry] });
    } else {
      updateForm({ ip_block_entries: [...form.ip_block_entries, entry] });
    }
    logAllowlistAction(
      'add',
      `${kind === 'block' ? 'Block list' : 'Allow list'}: ${
        entry.label ? `${entry.cidr} (${entry.label})` : entry.cidr
      }`,
    );
  };

  const removeEntry = (kind: AllowlistKind, entry: AllowlistEntry) => {
    if (kind === 'allow') {
      updateForm({
        ip_allow_entries: form.ip_allow_entries.filter((item) => item.id !== entry.id),
      });
    } else {
      updateForm({
        ip_block_entries: form.ip_block_entries.filter((item) => item.id !== entry.id),
      });
    }
    logAllowlistAction(
      'remove',
      `${kind === 'block' ? 'Block list' : 'Allow list'}: ${
        entry.label ? `${entry.cidr} (${entry.label})` : entry.cidr
      }`,
    );
  };

  /* Turning a list on does not, on its own, restrict anything yet. Nothing is
     enforced until the page is saved, and the validation below refuses that
     save while a list is on and empty (allow list only - an empty block list
     is a normal, harmless state), or its own lockout checkbox is unticked. */
  const toggleAllow = (enabled: boolean) => {
    updateForm({ ip_allow_enabled: enabled });
    logAllowlistAction(enabled ? 'enable' : 'disable', 'Allow list');
  };

  const toggleBlock = (enabled: boolean) => {
    updateForm({ ip_block_enabled: enabled });
    logAllowlistAction(enabled ? 'enable' : 'disable', 'Block list');
  };

  /* Arming writes the window into the form like every other control here; it
     reaches the sign-in server with the next Save settings, as it always has.
     The two hours count from the moment it is armed. */
  const armBreakGlass = (reason: string) => {
    const expires = new Date(Date.now() + BREAK_GLASS_HOURS * 60 * 60 * 1000).toISOString();
    const window: BreakGlassWindow = {
      active: true,
      expires_at: expires,
      created_by_uuid: actorUuid || undefined,
      created_by_name: actorName,
      reason: reason.trim() || 'No reason given',
    };
    updateForm({ ip_allowlist_break_glass: window });
    logAllowlistAction('break_glass_armed', `${BREAK_GLASS_HOURS}h window - ${window.reason}`);
  };

  const clearBreakGlass = () => {
    updateForm({ ip_allowlist_break_glass: null });
    logAllowlistAction('break_glass_cleared', 'Cleared before it expired');
  };

  const liveWindow = (w: BreakGlassWindow | null) =>
    w?.active && Date.parse(w.expires_at) > Date.now() ? w : null;
  const activeBreakGlass = liveWindow(form.ip_allowlist_break_glass);
  const bypassUnsaved = !sameValue(form.ip_allowlist_break_glass, savedForm.ip_allowlist_break_glass);

  const rosterByUuid = useMemo(() => {
    const map = new Map<string, RosterPerson>();
    roster.forEach((person) => map.set(person.uuid, person));
    return map;
  }, [roster]);

  const filteredRoster = useMemo(() => {
    const needle = peopleSearch.trim().toLowerCase();
    if (!needle) return roster;
    return roster.filter((person) =>
      `${person.name} ${person.extension} ${person.email} ${person.roleName}`
        .toLowerCase()
        .includes(needle),
    );
  }, [roster, peopleSearch]);

  /* Someone can be exempted today and promoted to admin tomorrow. When that
     happens the stored list quietly breaks the usual rule, so those entries are
     surfaced rather than hidden — an exception nobody can see is the dangerous
     kind. */
  const exemptAdmins = useMemo(
    () =>
      form.mfa_exempt_user_uuids
        .map((uuid) => rosterByUuid.get(uuid))
        .filter((person): person is RosterPerson => Boolean(person?.isAdmin)),
    [form.mfa_exempt_user_uuids, rosterByUuid],
  );

  const toggleExempt = (person: RosterPerson, checked: boolean) => {
    // the usual hard rule, enforced rather than merely written in the helper text.
    if (checked && person.isAdmin) {
      handleAlert({
        text: `${person.name} holds the ${person.roleName} role. Admins cannot be exempted from MFA.`,
        type: 'error',
      });
      return;
    }
    const next = checked
      ? Array.from(new Set([...form.mfa_exempt_user_uuids, person.uuid]))
      : form.mfa_exempt_user_uuids.filter((uuid) => uuid !== person.uuid);
    updateForm({ mfa_exempt_user_uuids: next });
  };

  const validateForm = (): Record<string, string> => {
    const nextErrors: Record<string, string> = {};

    if (form.mfa_required && exemptAdmins.length) {
      nextErrors.mfa_exempt_user_uuids = `Remove ${exemptAdmins
        .map((person) => person.name)
        .join(', ')} from the exception list — admins cannot skip MFA.`;
    }

    if (
      form.idle_timeout_enabled &&
      !isWholeNumberInRange(form.idle_timeout_minutes, IDLE_MIN_MINUTES, IDLE_MAX_MINUTES)
    ) {
      nextErrors.idle_timeout_minutes = `Enter a whole number of minutes between ${IDLE_MIN_MINUTES} and ${IDLE_MAX_MINUTES} (8 hours)`;
    }

    /* Two fully independent lists - each validated on its own, against its
       own lockout checkbox, with its own error key so one list's problem
       never blocks or masks the other's save. */
    if (form.ip_allow_enabled) {
      if (form.ip_allow_entries.length > IP_LIST_MAX_ENTRIES) {
        nextErrors.ip_allow_entries = `${form.ip_allow_entries.length} entries. The limit is ${IP_LIST_MAX_ENTRIES}.`;
      } else if (!form.ip_allow_entries.length) {
        /* An empty, enabled allow list means "let nobody in" - the one state
           the block list has no equivalent of, since an empty block list
           just means "block nobody", a perfectly ordinary starting point. */
        nextErrors.ip_allow_entries =
          'Add at least one address or block, or turn the allow list off. An empty allow list that is switched on would mean nobody.';
      } else if (!allowLockoutAcknowledged) {
        nextErrors.ip_allow_ack =
          'Confirm you have checked that your own public IP falls inside one of these blocks.';
      }
    }

    if (form.ip_block_enabled) {
      if (form.ip_block_entries.length > IP_LIST_MAX_ENTRIES) {
        nextErrors.ip_block_entries = `${form.ip_block_entries.length} entries. The limit is ${IP_LIST_MAX_ENTRIES}.`;
      } else if (form.ip_block_entries.length > 0 && !blockLockoutAcknowledged) {
        /* An empty, enabled block list blocks nobody yet - nothing to
           acknowledge. Only entries that could actually match something,
           including the admin's own address, need confirming. */
        nextErrors.ip_block_ack =
          'Confirm you have checked that your own public IP is not matched by any of these blocks.';
      }
    }

    if (form.sso_enabled) {
      if (!form.sso_idp_entity_id.trim()) {
        nextErrors.sso_idp_entity_id = 'Required when SSO is switched on';
      }
      if (!form.sso_idp_sso_url.trim()) {
        nextErrors.sso_idp_sso_url = 'Required when SSO is switched on';
      } else if (!isHttpsUrl(form.sso_idp_sso_url.trim())) {
        nextErrors.sso_idp_sso_url = 'Must be a full https:// URL from your identity provider';
      }
      if (!form.sso_idp_certificate.trim()) {
        nextErrors.sso_idp_certificate = 'Required when SSO is switched on';
      } else if (!form.sso_idp_certificate.includes('BEGIN CERTIFICATE')) {
        nextErrors.sso_idp_certificate =
          'Paste the whole PEM certificate, including the BEGIN CERTIFICATE and END CERTIFICATE lines';
      }
      if (form.sso_single_logout_uri.trim() && !isHttpsUrl(form.sso_single_logout_uri.trim())) {
        nextErrors.sso_single_logout_uri = 'Leave blank, or enter a full https:// URL';
      }
    }

    return nextErrors;
  };

  /* Checked live: the header's Save settings refuses while any is set and
     scrolls to its block, and each message also stands under its field. */
  const errors = validateForm();
  const firstErrorKey = Object.keys(errors)[0];

  /* Saving is refused while the company record is still loading or - the one
     that loses data - failed to load. With the read failed the form below
     holds this screen's built-in defaults rather than the company's saved
     values, and `only` does not help: it protects every OTHER section and
     writes the defaults straight over this one. */
  const gate = companySaveGate({ loading: isLoading, loadFailed: isError, saving: isSaving });

  const dirty = !sameValue(form, savedForm);

  const myIpCoveredBy = (entries: AllowlistEntry[]) =>
    !!myIp && entries.some((entry) => ipMatchesCidr(myIp, entry.cidr));

  /* The prototype's warnings before saving. The lockout checkboxes stay as
     they were; these add a last look at what the save changes for everyone. */
  const risks = (): Risk[] => {
    const out: Risk[] = [];
    if (form.ip_allow_enabled && myIp && !myIpCoveredBy(form.ip_allow_entries))
      out.push({
        title: 'You could lock yourself out',
        message: `The allowlist does not include your current network (${myIp}). Arm the emergency bypass first, or add your network.`,
      });
    if (form.ip_block_enabled && myIpCoveredBy(form.ip_block_entries))
      out.push({
        title: 'Your own network is blocked',
        message: `The blocklist covers your current network (${myIp}).`,
      });
    if (savedForm.mfa_required && !form.mfa_required)
      out.push({
        title: 'MFA turned off',
        message: 'Everyone signing in with a password will no longer need the emailed code.',
      });
    if (form.sso_enabled && !savedForm.sso_enabled)
      out.push({
        title: 'Sign-in through your identity provider',
        message:
          'People with your work email can sign in with “Continue with SSO”. Make sure the provider works and an admin can still sign in.',
      });
    return out;
  };

  const save = async (): Promise<boolean> => {
    if (!gate.canSave) {
      handleAlert({ text: gate.reason as string, type: 'error' });
      return false;
    }
    if (!(await askRisks(risks()))) return false;

    // Merge, never replace: the Company Default row carries the rest of the
    // company defaults blob, and other screens write into it.
    const nextSettings = {
      ...savedSettings,
      /* Keys this page does not edit (allowed_domains, provisioning - written
         by Admin › People › Authentication) ride along instead of being dropped. */
      [SECURITY_KEY]: { ...(savedSettings?.[SECURITY_KEY] || {}), ...buildSecurityPayload(form) },
    };

    try {
      await saveSecurity({
        uuid: companyDefaultTemplate?.uuid,
        settings: nextSettings,
        greetings: toGreetingsObject(companyDefaultTemplate?.greetings),
        only: [SECURITY_KEY],
      });
      return true;
    } catch {
      return false;
    }
  };

  const onOff = (v: boolean) => (v ? 'On' : 'Off');
  const listWords = (on: boolean, entries: AllowlistEntry[]) =>
    `${onOff(on)} · ${plural(entries.length, 'network')}`;
  const bypassWords = (w: BreakGlassWindow | null) =>
    liveWindow(w) ? `Armed until ${new Date((w as BreakGlassWindow).expires_at).toLocaleString()}` : 'Not armed';

  const changes = (): UnitChange[] => {
    const a = savedForm;
    const b = form;
    const out: UnitChange[] = [];
    const push = (label: string, from: string, to: string, anchor: string) => {
      if (from !== to) out.push({ label, from, to, anchor });
    };
    push('Require MFA for password sign-in', onOff(a.mfa_required), onOff(b.mfa_required), 'sec-mfa');
    if (!sameValue(a.mfa_exempt_user_uuids, b.mfa_exempt_user_uuids))
      out.push({
        label: 'MFA exception list',
        from: plural(a.mfa_exempt_user_uuids.length, 'person', 'people'),
        to: plural(b.mfa_exempt_user_uuids.length, 'person', 'people'),
        anchor: 'sec-mfa',
      });
    push(
      'Sign people out when idle',
      a.idle_timeout_enabled ? `After ${a.idle_timeout_minutes} minutes` : 'Off',
      b.idle_timeout_enabled ? `After ${b.idle_timeout_minutes} minutes` : 'Off',
      'sec-idle',
    );
    if (!sameValue([a.ip_allow_enabled, a.ip_allow_entries], [b.ip_allow_enabled, b.ip_allow_entries]))
      out.push({
        label: 'Only allow these networks',
        from: listWords(a.ip_allow_enabled, a.ip_allow_entries),
        to: listWords(b.ip_allow_enabled, b.ip_allow_entries),
        anchor: 'sec-ip',
      });
    if (!sameValue([a.ip_block_enabled, a.ip_block_entries], [b.ip_block_enabled, b.ip_block_entries]))
      out.push({
        label: 'Block these networks',
        from: listWords(a.ip_block_enabled, a.ip_block_entries),
        to: listWords(b.ip_block_enabled, b.ip_block_entries),
        anchor: 'sec-ip',
      });
    if (bypassUnsaved)
      out.push({
        label: 'Emergency bypass',
        from: bypassWords(a.ip_allowlist_break_glass),
        to: bypassWords(b.ip_allowlist_break_glass),
        anchor: 'sec-ip',
      });
    push('Single sign-on (SAML)', onOff(a.sso_enabled), onOff(b.sso_enabled), 'sec-sso');
    const ssoFields = (f: SecurityForm) => [
      f.sso_idp_entity_id,
      f.sso_idp_sso_url,
      f.sso_idp_certificate,
      f.sso_single_logout_uri,
    ];
    if (!sameValue(ssoFields(a), ssoFields(b)))
      out.push({ label: 'SAML configuration', from: 'As saved', to: 'Edited', anchor: 'sec-sso' });
    return out;
  };

  /* Saved by the header's Save settings (rules-kit/save-registry.tsx). */
  useSaveUnit({
    id: 'company-security',
    label: 'Security',
    anchor: firstErrorKey ? ERROR_ANCHOR[firstErrorKey] : 'sec-mfa',
    dirty,
    saving: isSaving,
    blockedReason: isLoading || isError ? gate.reason : null,
    invalid: firstErrorKey ? errors[firstErrorKey] : null,
    save,
    discard: () => {
      setForm(savedForm);
      setAllowLockoutAcknowledged(false);
      setBlockLockoutAcknowledged(false);
    },
    changes,
  });

  if (isLoading) {
    return (
      <div className="flex h-full w-full items-center justify-center py-10">
        <Loader />
      </div>
    );
  }

  const mfaBadge = <CrStatus kind={MFA_ENFORCEMENT_LIVE ? 'active' : 'soon'} />;
  const networksOn = form.ip_allow_enabled || form.ip_block_enabled;
  const ssoComplete = Boolean(
    form.sso_idp_entity_id.trim() && form.sso_idp_sso_url.trim() && form.sso_idp_certificate.trim(),
  );
  /* The lockout tick is asked again on every save, so an untouched page with
     a saved list is not shown as wrong until something is edited. */
  const listHasError = (kind: AllowlistKind) =>
    Boolean(errors[`ip_${kind}_entries`] || (dirty && errors[`ip_${kind}_ack`]));
  const segLabel = (kind: AllowlistKind, text: string) => {
    const on = kind === 'allow' ? form.ip_allow_enabled : form.ip_block_enabled;
    return (
      <>
        <span
          className={`crd-seg-dot${listHasError(kind) ? ' bad' : on ? ' on' : ''}`}
          aria-hidden
        />
        {text}
        <span className="sr-only">{listHasError(kind) ? ' (needs attention)' : on ? ' (on)' : ' (off)'}</span>
      </>
    );
  };

  return (
    <div className="cr-stack">
      {isError ? (
        <CrBanner tone="danger" title="We could not load the saved security settings">
          Saving is off until they load. Reload the page.
        </CrBanner>
      ) : null}

      <CrGlance
        items={[
          {
            icon: <KeyRound size={16} />,
            label: 'Multi-factor sign-in',
            value: form.mfa_required ? 'Required' : 'Not required',
            sub: form.mfa_required
              ? plural(form.mfa_exempt_user_uuids.length, 'exception')
              : 'Password only',
            tone: form.mfa_required ? 'ok' : 'warn',
          },
          {
            icon: <Clock size={16} />,
            label: 'Idle timeout',
            value: form.idle_timeout_enabled ? `${form.idle_timeout_minutes} minutes` : 'Off',
            sub: form.idle_timeout_enabled ? 'Signs people out when idle' : 'People stay signed in',
            tone: form.idle_timeout_enabled ? 'ok' : 'neutral',
          },
          {
            icon: <Globe size={16} />,
            label: 'Network rules',
            value:
              form.ip_allow_enabled && form.ip_block_enabled
                ? 'Allowlist and blocklist'
                : form.ip_allow_enabled
                  ? 'Allowlist'
                  : form.ip_block_enabled
                    ? 'Blocklist'
                    : 'Off',
            sub: `${plural(form.ip_allow_entries.length + form.ip_block_entries.length, 'network')}${
              activeBreakGlass ? ' · bypass armed' : ''
            }`,
            tone: activeBreakGlass ? 'warn' : networksOn ? 'ok' : 'neutral',
          },
          {
            icon: <Users size={16} />,
            label: 'Single sign-on',
            value: form.sso_enabled ? 'SAML on' : 'Off',
            sub: form.sso_enabled ? 'Identity provider' : 'Password sign-in',
            tone: form.sso_enabled ? 'ok' : 'neutral',
          },
        ]}
      />

      <CrLive>
        Security rules apply to everyone from their next sign-in. The network lists and the idle
        timeout are also checked on every request.
      </CrLive>

      {/* ---------- MFA ---------- */}
      <SecCard
        id="sec-mfa"
        icon={<KeyRound size={16} />}
        title="Require multi-factor authentication"
        badges={mfaBadge}
        desc={
          MFA_ENFORCEMENT_LIVE
            ? 'Everyone signing in with a password must enter the emailed code.'
            : 'Everyone signing in with a password must enter the emailed code. Not enforced on this server yet.'
        }
        status={
          <CrToggle
            label="Require MFA for password sign-in"
            checked={form.mfa_required}
            onChange={(checked) => updateForm({ mfa_required: checked })}
          />
        }
      >
        {form.mfa_required ? (
          <CrField
            label="Trusted-device behaviour"
            hint="Set by the sign-in server; it cannot be changed here."
          >
            <div className="crd-static">
              People on the exception list may skip the code on a trusted device for{' '}
              {TRUSTED_DEVICE_DAYS} days.
            </div>
          </CrField>
        ) : null}

        <div className="cr-fld">
          <label className="cr-fld-l" htmlFor="sec-mfa-search">
            MFA exception list
          </label>
          {form.mfa_required ? (
            <div className="crd-picker">
              <div className="crd-picker-top">
                {form.mfa_exempt_user_uuids.map((uuid) => {
                  const person = rosterByUuid.get(uuid);
                  const name = person?.name || 'Unknown person';
                  return (
                    <span key={uuid} className="cr-chip">
                      {name}
                      <button
                        type="button"
                        className="crd-chip-x"
                        aria-label={`Remove ${name} from the exception list`}
                        onClick={() =>
                          updateForm({
                            mfa_exempt_user_uuids: form.mfa_exempt_user_uuids.filter(
                              (item) => item !== uuid,
                            ),
                          })
                        }
                      >
                        <X size={12} aria-hidden />
                      </button>
                    </span>
                  );
                })}
                <input
                  id="sec-mfa-search"
                  placeholder="Search by name, extension, email or role…"
                  value={peopleSearch}
                  onChange={(event) => setPeopleSearch(event.target.value)}
                />
              </div>
              <ul className="crd-people" aria-label="People who may be exempted">
                {isRosterLoading ? <li className="crd-people-empty">Loading people…</li> : null}
                {!isRosterLoading && !filteredRoster.length ? (
                  <li className="crd-people-empty">
                    {roster.length
                      ? 'No person matches your search.'
                      : 'No people were returned for this account.'}
                  </li>
                ) : null}
                {filteredRoster.map((person) => {
                  const isChecked = form.mfa_exempt_user_uuids.includes(person.uuid);
                  const locked = person.isAdmin && !isChecked;
                  return (
                    <li key={person.uuid}>
                      <label className={`crd-person${locked ? ' dis' : ''}`}>
                        <input
                          type="checkbox"
                          checked={isChecked}
                          disabled={locked}
                          onChange={(event) => toggleExempt(person, event.target.checked)}
                        />
                        <span className="crd-person-b">
                          <b>{person.name}</b>
                          <small>
                            {person.extension ? `ext ${person.extension} · ` : ''}
                            {person.roleName}
                          </small>
                        </span>
                        {person.isAdmin ? (
                          <CrPill tone="neutral" icon={<Lock size={12} aria-hidden />}>
                            Admin — cannot be exempted
                          </CrPill>
                        ) : null}
                      </label>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : (
            <div className="crd-note">
              <Lock size={14} aria-hidden />
              Turn on the MFA requirement above to edit this list.
            </div>
          )}
          <div className="cr-fld-h">
            Search finds people by name, extension, email or role. Admins cannot be added: the list
            shows “Admin — cannot be exempted”.
          </div>
          {form.mfa_required && exemptAdmins.length ? (
            <CrBanner tone="danger" compact>
              {exemptAdmins.map((person) => person.name).join(', ')}{' '}
              {exemptAdmins.length === 1 ? 'is' : 'are'} on this list but now hold an admin role,
              most likely promoted after being added. Remove{' '}
              {exemptAdmins.length === 1 ? 'them' : 'those names'} before saving.
            </CrBanner>
          ) : null}
          {errors.mfa_exempt_user_uuids ? (
            <div className="cr-fld-e" role="alert">
              {errors.mfa_exempt_user_uuids}
            </div>
          ) : null}
        </div>
      </SecCard>

      {/* ---------- idle ---------- */}
      <SecCard
        id="sec-idle"
        icon={<Clock size={16} />}
        title="Idle timeout"
        badges={<CrStatus kind="active" />}
        desc="Signs people out after a period of inactivity."
        status={
          <CrToggle
            label="Sign people out when idle"
            checked={form.idle_timeout_enabled}
            onChange={(checked) => updateForm({ idle_timeout_enabled: checked })}
          />
        }
      >
        {form.idle_timeout_enabled ? (
          <CrField
            label="Sign out after (minutes)"
            htmlFor="sec-idle-minutes"
            hint={`${IDLE_MIN_MINUTES} to ${IDLE_MAX_MINUTES} minutes (8 hours). The server checks it on every request.`}
            error={errors.idle_timeout_minutes}
          >
            <input
              id="sec-idle-minutes"
              className="cr-inp cr-inp-num"
              type="number"
              inputMode="numeric"
              min={IDLE_MIN_MINUTES}
              max={IDLE_MAX_MINUTES}
              step={1}
              value={form.idle_timeout_minutes}
              aria-invalid={errors.idle_timeout_minutes ? true : undefined}
              onChange={(event) => updateForm({ idle_timeout_minutes: event.target.value })}
            />
          </CrField>
        ) : (
          <div className="cr-mut">Off — people stay signed in until they sign out.</div>
        )}
      </SecCard>

      {/* ---------- IP ---------- */}
      <SecCard
        id="sec-ip"
        icon={<Globe size={16} />}
        title="IP allowlist / blocklist"
        badges={<CrStatus kind="active" />}
        desc="Networks people may or may not sign in from. Two separate lists, each with its own switch; a network on the blocklist is always refused."
      >
        <CrSeg
          label="Which list"
          className="crd-seg-full"
          value={activeListTab}
          onChange={setActiveListTab}
          options={[
            { value: 'allow', label: segLabel('allow', 'Only allow these') },
            { value: 'block', label: segLabel('block', 'Block these') },
          ]}
        />

        {activeListTab === 'allow' ? (
          <IpListPanel
            ref={allowPanelRef}
            kind="allow"
            enabled={form.ip_allow_enabled}
            entries={form.ip_allow_entries}
            onToggle={toggleAllow}
            onAddEntry={(entry) => addEntry('allow', entry)}
            onRemoveEntry={(entry) => removeEntry('allow', entry)}
            myIp={myIp || ''}
            myIpLoading={myIpLoading}
            actorUuid={actorUuid}
            actorName={actorName}
            lockoutAcknowledged={allowLockoutAcknowledged}
            onLockoutAcknowledgedChange={setAllowLockoutAcknowledged}
            saveError={errors.ip_allow_entries}
            ackError={dirty ? errors.ip_allow_ack : undefined}
          />
        ) : (
          <IpListPanel
            ref={blockPanelRef}
            kind="block"
            enabled={form.ip_block_enabled}
            entries={form.ip_block_entries}
            onToggle={toggleBlock}
            onAddEntry={(entry) => addEntry('block', entry)}
            onRemoveEntry={(entry) => removeEntry('block', entry)}
            myIp={myIp || ''}
            myIpLoading={myIpLoading}
            actorUuid={actorUuid}
            actorName={actorName}
            lockoutAcknowledged={blockLockoutAcknowledged}
            onLockoutAcknowledgedChange={setBlockLockoutAcknowledged}
            saveError={errors.ip_block_entries}
            ackError={dirty ? errors.ip_block_ack : undefined}
          />
        )}

        {/* Break-glass: armed while you can still get in, in case your own
            address changes before you are back to fix a list. Shared by both
            lists - not something a locked-out admin can reach for - the escape
            route for that case is the operations runbook in
            backend-patches/default-api/, not a button on this screen. */}
        {activeBreakGlass ? (
          <div className="crd-bypass armed">
            <div>
              <b>
                <TriangleAlert size={14} aria-hidden />
                Emergency bypass is armed
              </b>
              <p>
                Every network may sign in until{' '}
                {new Date(activeBreakGlass.expires_at).toLocaleString()} (
                <BypassCountdown until={activeBreakGlass.expires_at} /> left), whatever either list
                says. Armed by {activeBreakGlass.created_by_name || 'an admin'}
                {activeBreakGlass.reason ? `: “${activeBreakGlass.reason}”` : '.'}
              </p>
            </div>
            <div className="crd-acts">
              <button type="button" className="cr-btn ghost sm" onClick={() => setActivityOpen(true)}>
                <History size={14} aria-hidden />
                Show recent activity
              </button>
              <button type="button" className="cr-btn sm" onClick={clearBreakGlass}>
                Disarm now
              </button>
            </div>
          </div>
        ) : (
          <div className="crd-bypass">
            <div>
              <b>Emergency bypass</b>
              <p>
                Not armed. Allows every network for {BREAK_GLASS_HOURS} hours. Arm it before you
                need it, for example before changing a network list.
              </p>
            </div>
            <div className="crd-acts">
              <button type="button" className="cr-btn ghost sm" onClick={() => setActivityOpen(true)}>
                <History size={14} aria-hidden />
                Show recent activity ({form.ip_allowlist_audit.length})
              </button>
              <button
                type="button"
                className="cr-btn sm"
                onClick={() => {
                  setArmReason('');
                  setArmAck(false);
                  setArmError('');
                  setArmOpen(true);
                }}
              >
                <Zap size={14} aria-hidden />
                Arm {BREAK_GLASS_HOURS}h window
              </button>
            </div>
          </div>
        )}
        {bypassUnsaved ? (
          <div className="cr-row-n" role="status">
            <Info size={13} aria-hidden />
            The emergency bypass change reaches the sign-in server when you save settings.
          </div>
        ) : null}
      </SecCard>

      {/* ---------- SSO ---------- */}
      <SecCard
        id="sec-sso"
        icon={<Users size={16} />}
        title="Single sign-on (SAML)"
        badges={<CrStatus kind="active" />}
        desc="Hands sign-in over to your identity provider."
        status={
          <CrToggle
            label="Use SAML single sign-on"
            checked={form.sso_enabled}
            onChange={(checked) => updateForm({ sso_enabled: checked })}
          />
        }
      >
        <div className="crd-pills">
          {form.sso_enabled ? (
            <CrPill tone="ok" icon={<CheckCircle2 size={12} aria-hidden />}>
              Enabled
            </CrPill>
          ) : (
            <CrPill tone="neutral">Disabled</CrPill>
          )}
          {ssoComplete ? (
            <CrPill tone="ok" icon={<CheckCircle2 size={12} aria-hidden />}>
              Configuration complete
            </CrPill>
          ) : (
            <CrPill tone="warn" icon={<TriangleAlert size={12} aria-hidden />}>
              Configuration incomplete
            </CrPill>
          )}
        </div>
        {!form.sso_enabled ? (
          <div className="cr-mut">
            Off — people sign in with their password
            {form.mfa_required ? ' and the emailed code.' : '.'}
          </div>
        ) : (
          <>
            {form.mfa_required ? (
              <CrBanner tone="info" compact>
                MFA applies to password sign-in only. People signing in through SSO use your
                provider’s own checks.
              </CrBanner>
            ) : null}
            <div className="cr-grid2">
              <CrField
                label="Entity ID (issuer)"
                htmlFor="sso-entity"
                required
                error={errors.sso_idp_entity_id}
              >
                <input
                  id="sso-entity"
                  className="cr-inp"
                  placeholder="https://idp.example.com/saml/metadata"
                  spellCheck={false}
                  value={form.sso_idp_entity_id}
                  aria-invalid={errors.sso_idp_entity_id ? true : undefined}
                  onChange={(event) => updateForm({ sso_idp_entity_id: event.target.value })}
                />
              </CrField>
              <CrField
                label="Single sign-on URL"
                htmlFor="sso-url"
                required
                error={errors.sso_idp_sso_url}
              >
                <input
                  id="sso-url"
                  className="cr-inp"
                  inputMode="url"
                  placeholder="https://idp.example.com/saml/sso"
                  spellCheck={false}
                  value={form.sso_idp_sso_url}
                  aria-invalid={errors.sso_idp_sso_url ? true : undefined}
                  onChange={(event) => updateForm({ sso_idp_sso_url: event.target.value })}
                />
              </CrField>
            </div>
            <CrField
              label="Signing certificate (PEM)"
              htmlFor="sso-certificate"
              required
              hint="Include the BEGIN and END lines."
              error={errors.sso_idp_certificate}
            >
              <textarea
                id="sso-certificate"
                className="cr-inp"
                rows={6}
                spellCheck={false}
                style={{ fontFamily: 'var(--mono, ui-monospace, monospace)' }}
                placeholder={'-----BEGIN CERTIFICATE-----\n...\n-----END CERTIFICATE-----'}
                value={form.sso_idp_certificate}
                aria-invalid={errors.sso_idp_certificate ? true : undefined}
                onChange={(event) => updateForm({ sso_idp_certificate: event.target.value })}
              />
            </CrField>
            <div className="cr-grid2">
              <CrField
                label="Single logout URL (optional)"
                htmlFor="sso-slo"
                hint="Recorded only; not used yet."
                error={errors.sso_single_logout_uri}
              >
                <input
                  id="sso-slo"
                  className="cr-inp"
                  placeholder="https://idp.example.com/saml/slo"
                  spellCheck={false}
                  value={form.sso_single_logout_uri}
                  aria-invalid={errors.sso_single_logout_uri ? true : undefined}
                  onChange={(event) => updateForm({ sso_single_logout_uri: event.target.value })}
                />
              </CrField>
            </div>
            <div className="cr-card">
              <div className="cr-card-b">
                <div className="cr-fld-l">What to give your identity provider</div>
                {samlSpBase ? (
                  <dl className="cr-kv">
                    <dt>SP Entity ID</dt>
                    <dd className="crd-mono">{samlSpBase}/metadata</dd>
                    <dt>ACS (reply) URL</dt>
                    <dd className="crd-mono">{samlSpBase}/acs</dd>
                    <dt>SP metadata</dt>
                    <dd className="crd-mono">
                      <a
                        className="cr-link"
                        href={`${samlSpBase}/metadata`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {samlSpBase}/metadata
                      </a>
                    </dd>
                    <dt>Name ID / attribute</dt>
                    <dd>Work email</dd>
                  </dl>
                ) : (
                  <p className="cr-mut">Reload the page to see the addresses.</p>
                )}
              </div>
            </div>
          </>
        )}
      </SecCard>

      <CrdModal
        open={armOpen}
        onOpenChange={setArmOpen}
        title="Arm emergency bypass"
        desc={`Allows sign-in from every network for ${BREAK_GLASS_HOURS} hours, ignoring the allowlist and the blocklist.`}
        footer={
          <>
            <button type="button" className="cr-btn" onClick={() => setArmOpen(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="cr-btn danger"
              onClick={() => {
                if (armReason.trim().length < 5) {
                  setArmError('Enter a reason of at least 5 characters.');
                  return;
                }
                if (!armAck) {
                  setArmError('Confirm that you understand before arming.');
                  return;
                }
                armBreakGlass(armReason);
                setArmOpen(false);
              }}
            >
              Arm {BREAK_GLASS_HOURS}h window
            </button>
          </>
        }
      >
        <div className="crd-form">
          <CrBanner tone="warn" compact title="This weakens your network protection">
            Anyone with valid credentials can sign in from anywhere until the window ends. It is
            recorded in this page’s recent activity. The {BREAK_GLASS_HOURS} hours count from now
            and the window opens when you save settings.
          </CrBanner>
          <CrField label="Reason" htmlFor="sec-bypass-reason" required>
            <input
              id="sec-bypass-reason"
              className="cr-inp"
              maxLength={120}
              placeholder="e.g. travelling next week"
              value={armReason}
              onChange={(event) => {
                setArmReason(event.target.value);
                setArmError('');
              }}
            />
          </CrField>
          <CrField label="Duration">
            <div className="crd-static">{BREAK_GLASS_HOURS} hours (fixed)</div>
          </CrField>
          <label className="crd-check">
            <input
              type="checkbox"
              checked={armAck}
              onChange={(event) => {
                setArmAck(event.target.checked);
                setArmError('');
              }}
            />
            <span>I understand every network will be allowed for {BREAK_GLASS_HOURS} hours.</span>
          </label>
          {armError ? (
            <div className="cr-fld-e" role="alert">
              {armError}
            </div>
          ) : null}
        </div>
      </CrdModal>

      <CrdDrawer
        open={activityOpen}
        onOpenChange={setActivityOpen}
        title="Recent security activity"
        desc="Every change to the network lists and the emergency bypass, newest first. The last 30 are kept with these settings; changes not yet saved are included."
      >
        {form.ip_allowlist_audit.length ? (
          <Timeline
            items={form.ip_allowlist_audit.map((entry) => ({
              title: AUDIT_ACTION_LABEL[entry.action] ?? entry.action.replace(/_/g, ' '),
              meta: `${entry.actor_name || 'Someone'} · ${new Date(entry.at).toLocaleString()}`,
              body: entry.detail,
              tone: entry.action === 'break_glass_armed' ? 'warn' : 'neutral',
            }))}
          />
        ) : (
          <p className="cr-mut">Nothing recorded yet.</p>
        )}
      </CrdDrawer>

      {riskDialog}
    </div>
  );
};

export default CompanySecurity;
