/**
 * Adapter registry + host detection.
 *
 * The widget is told which host is embedding it by the ?crm= parameter, which we
 * control: it is baked into the content URL configured in each host's developer
 * console or app manifest. Detection from the embedding origin is only a
 * fallback for hosts that rewrite the URL, and for the Chrome extension, which
 * embeds the same widget with no host SDK at all.
 */
import { createHubspotAdapter } from './hubspot';
import { createTeamsAdapter } from './teams';
import type { CrmAdapter } from './types';
import { createZohoAdapter } from './zoho';

/** No host SDK: the widget runs on its own (Chrome extension panel, popup). */
const createStandaloneAdapter = (): CrmAdapter => ({
  id: 'standalone',
  label: 'MCM Dialer',
  connect() {
    /* nothing to subscribe to */
  },
});

const FACTORIES: Record<string, () => CrmAdapter> = {
  zoho: createZohoAdapter,
  hubspot: createHubspotAdapter,
  teams: createTeamsAdapter,
  standalone: createStandaloneAdapter,
};

/** Embedding origin -> adapter id, for hosts that drop our query string. */
const ORIGIN_HINTS: Array<[RegExp, string]> = [
  [/(^|\.)zoho\.(com|in|eu|com\.au|jp)$/i, 'zoho'],
  [/(^|\.)zohocloud\.ca$/i, 'zoho'],
  [/(^|\.)hubspot\.com$/i, 'hubspot'],
  [/(^|\.)teams\.microsoft\.com$/i, 'teams'],
  [/(^|\.)cloud\.microsoft$/i, 'teams'],
  [/(^|\.)skype\.com$/i, 'teams'],
];

/** The origin that framed us, when the browser will tell us. */
const embedderOrigin = (): string => {
  try {
    const ancestors = (window.location as any).ancestorOrigins;
    if (ancestors?.length) return String(ancestors[0]);
    if (document.referrer) return new URL(document.referrer).origin;
  } catch (_e) {
    /* cross-origin restrictions */
  }
  return '';
};

export const detectCrmId = (): string => {
  try {
    const explicit = new URLSearchParams(window.location.search).get('crm');
    if (explicit && FACTORIES[explicit.toLowerCase()]) return explicit.toLowerCase();
  } catch (_e) {
    /* ignore */
  }

  const origin = embedderOrigin();
  if (origin) {
    let host = '';
    try {
      host = new URL(origin).hostname;
    } catch (_e) {
      host = '';
    }
    const hit = ORIGIN_HINTS.find(([pattern]) => pattern.test(host));
    if (hit) return hit[1];
  }

  return 'standalone';
};

export const createAdapter = (id: string): CrmAdapter =>
  (FACTORIES[id] ?? createStandaloneAdapter)();

export type { CrmAdapter, CrmCallEvent, CrmDialRequest, CrmHost } from './types';
