/**
 * Is a connected CRM actually still working?
 *
 * -----------------------------------------------------------------------------
 * THE DEFECT THIS EXISTS TO CLOSE
 *
 * `/api/crm/is-connected` is the Integration screen's only source of truth about
 * a CRM. On 104.194.8.181 it is served by `crm-integration-api`, whose
 * `CRMRepository.isConnected` builds its answer like this:
 *
 *     { $match:   { userId: userData.userUuid } },
 *     { $group:   { _id: "$type" } },
 *     { $project: { is_connected: { $literal: true }, ... } }
 *
 * `is_connected` is a LITERAL. It does not mean "this link works". It means
 * "a token row exists". Nothing reads `expiredAt`, nothing reads `lastSyncedAt`,
 * and nothing asks the provider.
 *
 * Measured on 181 on 20 Sep 2026, against the live `crm_tokens` collection:
 * of the 7 token rows, the ZOHO token expired 19 Sep 01:10 UTC and the HUBSPOT
 * token expired 19 Sep 10:54 UTC. Both still answer `is_connected: true`. Two
 * customers' screens said "Connected" for a CRM that had stopped working the
 * day before, and the screen had no field it could have read to know better.
 *
 * -----------------------------------------------------------------------------
 * WHY THIS MODULE DOES NOT REDEFINE `is_connected`
 *
 * The obvious fix — make `is_connected` false when the token has expired — is
 * the CC-13 mistake in a new costume. `is_connected` has a second reader:
 * `src/pages/admin-settings/knowledge-base/crm-options.ts:35` filters the AI
 * knowledge-base source list on `item?.is_connected === true`. AI is the owner's
 * lane. Flipping the meaning of that field would silently change which sources
 * an AI knowledge base offers, in somebody else's feature, as a side effect of a
 * badge on a different screen.
 *
 * So the server patch in `backend-patches/crm-integration-api/` is purely
 * ADDITIVE — it leaves `is_connected` exactly as it is and adds `expires_at`,
 * `last_synced_at` and `token_expired` beside it. This module reads the new
 * fields. Every existing reader of `is_connected` sees precisely what it saw
 * before.
 *
 * -----------------------------------------------------------------------------
 * THE HONESTY RULE, AND IT CUTS BOTH WAYS
 *
 * 1. An UNPATCHED server sends no `expires_at`. That is not health — it is
 *    absence of information. The state is then `unknown`, never `healthy`. A
 *    screen may not upgrade silence into reassurance.
 *
 * 2. `last_synced_at` is reported but NEVER decides the state. On 181 it is null
 *    on all 7 live token rows, and the reason is not that syncing is broken: the
 *    only writer of that field anywhere in `crm-integration-api` is
 *    `SalesforceRepository`'s polling job (`src/repositories/SalesforceRepository.ts:851`),
 *    and no tenant has a Salesforce integration. Reading "never synced" off a
 *    field nothing writes would put a false alarm on six healthy integrations —
 *    the same class of error as the five board rows that were disproved.
 */

/** How long before expiry the screen should start warning. */
export const EXPIRY_WARNING_DAYS = 7;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * One row of the `/api/crm/is-connected` array.
 *
 * `type`, `is_connected`, `is_integrated` and `app_url` are what the live server
 * sends today. The three snake_case health fields arrive only from a server
 * carrying the `crm-integration-api` health patch, so every one of them is
 * optional and may be absent, null, a Date, or an ISO string over the wire.
 */
export interface IntegrationRegistryRow {
  type?: string | null;
  is_connected?: boolean | null;
  is_integrated?: boolean | null;
  app_url?: string | null;
  expires_at?: string | Date | null;
  last_synced_at?: string | Date | null;
  token_expired?: boolean | null;
}

export type IntegrationHealthState =
  /** No token row at all. The card offers "Connect". */
  | 'not-connected'
  /** A token row exists, but this server does not report expiry. */
  | 'unknown'
  /** A token row exists and has not expired. */
  | 'healthy'
  /** Expires within EXPIRY_WARNING_DAYS. */
  | 'expiring'
  /** Already expired. The link is dead until someone reconnects it. */
  | 'expired';

export interface IntegrationHealth {
  type: string;
  state: IntegrationHealthState;
  /**
   * The row's own `is_connected`, passed straight through. It is here so a
   * caller never has to reach back into the raw row and accidentally reinvent
   * the meaning this module refuses to change.
   */
  connected: boolean;
  expiresAt: Date | null;
  lastSyncedAt: Date | null;
  /** Whole days from `now` to expiry. Negative once expired. Null if unknown. */
  daysUntilExpiry: number | null;
  /** True only for `expired`. `expiring` still works today. */
  needsReconnect: boolean;
  /** Two or three words for a badge. */
  label: string;
  /** One plain sentence, safe to show a customer. Empty when there is nothing to say. */
  detail: string;
}

const asDate = (value: unknown): Date | null => {
  if (value === null || value === undefined || value === '') return null;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date;
};

const asBool = (value: unknown): boolean => value === true;

/** 19 September 2026 — the form the rest of the product uses for a plain date. */
const plainDate = (date: Date): string =>
  `${date.getUTCDate()} ${
    ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][
      date.getUTCMonth()
    ]
  } ${date.getUTCFullYear()}`;

/**
 * Find the registry row for one card in the catalogue.
 *
 * The predicate is deliberately the same loose `includes` match the Integration
 * screen has always used (`crmName.toLowerCase().includes(item.type.toLowerCase())`),
 * because `crmList` ids and registry `type` values genuinely do not agree —
 * "Microsoft Teams" against `MS_TEAMS`, "EspoCRM" against `ESPOCRM`. Tightening
 * it would change which cards show as connected, which is a separate change with
 * its own risk. Null-safety is added; the matching is not.
 */
export const findIntegrationRow = (
  rows: IntegrationRegistryRow[] | null | undefined,
  crmId: string | null | undefined,
): IntegrationRegistryRow | null => {
  const needle = String(crmId ?? '').toLowerCase();
  if (!needle) return null;
  const found = (rows ?? []).find((row) => {
    const type = String(row?.type ?? '').toLowerCase();
    return type.length > 0 && needle.includes(type);
  });
  return found ?? null;
};

/**
 * The honest state of one integration.
 *
 * `now` is a parameter rather than a call to `Date.now()` so the behaviour on
 * the day a token expires is testable rather than assumed.
 */
export const integrationHealth = (
  row: IntegrationRegistryRow | null | undefined,
  now: Date = new Date(),
): IntegrationHealth => {
  const type = String(row?.type ?? '').toUpperCase();
  const connected = asBool(row?.is_connected);
  const expiresAt = asDate(row?.expires_at);
  const lastSyncedAt = asDate(row?.last_synced_at);

  const base = { type, connected, expiresAt, lastSyncedAt };

  if (!row || (!connected && !asBool(row?.is_integrated))) {
    return {
      ...base,
      state: 'not-connected',
      daysUntilExpiry: null,
      needsReconnect: false,
      label: 'Not connected',
      detail: '',
    };
  }

  /* A server without the health patch tells us nothing about expiry. Say so.
     `token_expired` is trusted when the server sends it even if `expires_at`
     did not survive serialisation. */
  const serverSaysExpired = row?.token_expired === true;
  if (!expiresAt && !serverSaysExpired) {
    return {
      ...base,
      state: 'unknown',
      daysUntilExpiry: null,
      needsReconnect: false,
      label: 'Connected',
      detail: 'This server does not report when the link expires, so we cannot say whether it still works.',
    };
  }

  const daysUntilExpiry = expiresAt
    ? Math.floor((expiresAt.getTime() - now.getTime()) / MS_PER_DAY)
    : null;

  const expired = serverSaysExpired || (expiresAt !== null && expiresAt.getTime() <= now.getTime());

  if (expired) {
    return {
      ...base,
      state: 'expired',
      daysUntilExpiry,
      needsReconnect: true,
      label: 'Reconnect needed',
      detail: expiresAt
        ? `The link to ${titleCase(type)} expired on ${plainDate(expiresAt)}. Nothing is syncing until someone connects it again.`
        : `The link to ${titleCase(type)} has expired. Nothing is syncing until someone connects it again.`,
    };
  }

  if (daysUntilExpiry !== null && daysUntilExpiry <= EXPIRY_WARNING_DAYS) {
    return {
      ...base,
      state: 'expiring',
      daysUntilExpiry,
      needsReconnect: false,
      label: 'Expires soon',
      detail:
        daysUntilExpiry <= 0
          ? `The link to ${titleCase(type)} expires today.`
          : `The link to ${titleCase(type)} expires in ${daysUntilExpiry} ${daysUntilExpiry === 1 ? 'day' : 'days'}.`,
    };
  }

  return {
    ...base,
    state: 'healthy',
    daysUntilExpiry,
    needsReconnect: false,
    label: 'Connected',
    detail: '',
  };
};

/** MS_TEAMS -> Ms Teams. Only ever used inside a sentence about one provider. */
export const titleCase = (value: string): string =>
  String(value ?? '')
    .toLowerCase()
    .split(/[\s_]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');

/**
 * Every integration that needs someone to act, worst first.
 *
 * A caller can use this for a page-level notice without walking the catalogue.
 * `unknown` is not included: it is missing information, not a known problem, and
 * a banner that fires on every unpatched server is a banner people learn to
 * ignore.
 */
export const integrationsNeedingAttention = (
  rows: IntegrationRegistryRow[] | null | undefined,
  now: Date = new Date(),
): IntegrationHealth[] => {
  const order: Record<IntegrationHealthState, number> = {
    expired: 0,
    expiring: 1,
    unknown: 2,
    healthy: 3,
    'not-connected': 4,
  };
  return (rows ?? [])
    .map((row) => integrationHealth(row, now))
    .filter((health) => health.state === 'expired' || health.state === 'expiring')
    .sort((a, b) => order[a.state] - order[b.state] || a.type.localeCompare(b.type));
};
