/**
 * Lead or Contact — one rule, in one place.
 *
 * A directory record is either a CONTACT (someone you know: colleagues,
 * customers, suppliers) or a LEAD (someone a campaign may dial). A group is
 * likewise a contact group or a lead list, and a lead list carries a name and
 * holds many leads.
 *
 * The distinction is not cosmetic. campaign-api's LeadAssignmentHandler builds
 * a campaign's call queue from `ContactModel.distinct("_id", { groupMeta: … })`
 * filtered by `type: "LEAD"`, so a CONTACT-typed record sitting in a lead list
 * is dropped with no error, no warning and no count — the campaign simply
 * calls fewer people than the list shows. That fault has cost live tests twice
 * (13 Sep "sk usa" and "Saudi campaign", 14 Sep three empty lists).
 *
 * Before this module the kind was never asked for. It was inferred from the
 * browser URL in four mutually inconsistent ways:
 *
 *   pathname === '/campaign/leads'                       (exact)
 *   pathname.includes('leads')                           (substring)
 *   pathname.includes('leads') || pathname.includes('lead')
 *   an `isLead` prop defaulting to false
 *
 * So the same action produced a LEAD or a CONTACT depending on which screen
 * you happened to be standing on. The rule now: **the route only supplies a
 * default; the person saving picks the kind and can see what they picked.**
 */

export type ContactKind = 'LEAD' | 'CONTACT';

export const CONTACT_KIND = {
  LEAD: 'LEAD',
  CONTACT: 'CONTACT',
} as const satisfies Record<string, ContactKind>;

/** The route the lead list screens live on. */
const LEAD_ROUTE = '/campaign/leads';

/**
 * The kind a screen should start on, given its path. This is a *default* for
 * the picker, never the saved value — read the picker for that.
 *
 * Matches the leads route and anything nested under it, so `/campaign/leads`,
 * `/campaign/leads/`, `/campaign/leads/contact-logs` and a query string all
 * agree. It deliberately does not match a bare substring "lead": a future
 * route such as `/campaign/lead-scoring` must not silently change what a save
 * writes.
 */
export const defaultKindForPath = (pathname?: string | null): ContactKind => {
  const path = String(pathname ?? '')
    .split('?')[0]
    .split('#')[0]
    .replace(/\/+$/, '')
    .toLowerCase();

  return path === LEAD_ROUTE || path.startsWith(`${LEAD_ROUTE}/`)
    ? CONTACT_KIND.LEAD
    : CONTACT_KIND.CONTACT;
};

/** The kind the current browser location should start on. */
export const defaultKindForLocation = (): ContactKind =>
  defaultKindForPath(typeof window === 'undefined' ? '' : window.location?.pathname);

/** Coerce anything (an API value, a stale prop) to a valid kind. */
export const toContactKind = (value: unknown, fallback: ContactKind = CONTACT_KIND.CONTACT): ContactKind =>
  String(value ?? '').trim().toUpperCase() === CONTACT_KIND.LEAD ? CONTACT_KIND.LEAD : fallback;

export const isLeadKind = (kind: unknown): boolean => toContactKind(kind) === CONTACT_KIND.LEAD;

/** Bridge for the components still threading a boolean `isLead`. */
export const kindFromIsLead = (isLead: unknown): ContactKind =>
  isLead ? CONTACT_KIND.LEAD : CONTACT_KIND.CONTACT;

export const kindLabel = (kind: unknown, { plural = false, lower = false } = {}): string => {
  const base = isLeadKind(kind) ? 'Lead' : 'Contact';
  const word = plural ? `${base}s` : base;
  return lower ? word.toLowerCase() : word;
};

/** What a group of this kind is called on screen. */
export const groupLabel = (kind: unknown, { lower = false } = {}): string => {
  const word = isLeadKind(kind) ? 'Lead list' : 'Contact group';
  return lower ? word.toLowerCase() : word;
};

/**
 * Records put into a lead list must themselves be leads, or the dialer drops
 * them. Use when adding an existing record to a group.
 */
export const kindRequiredForGroup = (groupKind: unknown): ContactKind =>
  isLeadKind(groupKind) ? CONTACT_KIND.LEAD : CONTACT_KIND.CONTACT;
