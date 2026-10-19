/* Starting a new campaign from an existing one, or from a saved template
 * (the prototype's "Copy" and "Start from"; was "Not live yet" until 19 Oct
 * 2026). The server already has what it needs: a campaign's detail, a create
 * through campaign/upsert without an id, and its own template collection
 * (campaign/template/campaign/list|detail|upsert). What is decided here is
 * which parts of the source a new campaign may take.
 *
 * Kept: the dialler, team, leads, script, outcomes, caller IDs, timers, hours,
 * recording and media - everything a person set up.
 * Dropped: the identity and history of the source (id, queue, status,
 * analytics, timestamps), its dates (a copy starts from today), and an
 * inbound number's routing: the number already sends its calls to the
 * source, and a copy must not quietly take them over.
 *
 * Pure; campaign-copy.test.ts. */

const DROP = new Set([
  '_id',
  'id',
  'campaignId',
  'queue',
  'queue_id',
  'queue_uuid',
  'queue_extension',
  'campaignStatus',
  'manualStatus',
  'pausedBy',
  'campaignAnalytics',
  'campaignAnalyticsStatus',
  'campaignMemberAnalytics',
  'createdAt',
  'updatedAt',
  'created_at',
  'updated_at',
  'createdById',
  'createdByName',
  'updatedById',
  '__v',
  'startDate',
  'endDate',
]);

export const copyName = (name: unknown, taken: Iterable<unknown> = []): string => {
  const base = String(name ?? '').trim() || 'Untitled campaign';
  const used = new Set(Array.from(taken, (value) => String(value ?? '').trim().toLowerCase()));
  let candidate = `${base} (copy)`;
  for (let n = 2; used.has(candidate.toLowerCase()); n += 1) candidate = `${base} (copy ${n})`;
  return candidate;
};

/** The source as a new, unsaved campaign the wizard can open on. */
export const campaignCopySource = (
  source: any,
  options: { kind?: 'campaign' | 'template'; takenNames?: Iterable<unknown> } = {},
): any | null => {
  if (!source || typeof source !== 'object') return null;
  const out: any = {};
  Object.entries(source).forEach(([key, value]) => {
    if (!DROP.has(key)) out[key] = value;
  });
  /* A template already holds the name it should start with; a copy of a
     campaign needs a free one, because names are unique in a company. */
  out.name = options.kind === 'template' ? String(source?.name ?? '').trim() : copyName(source?.name, options.takenNames);
  out.campaignStatus = 'NEW';
  const settings = source?.settings && typeof source.settings === 'object' ? { ...source.settings } : {};
  if (settings.inbound && typeof settings.inbound === 'object') {
    settings.inbound = { route_number: false };
  }
  out.settings = settings;
  return out;
};

/** What a new campaign starts from, as the wizard's "Start from" names it. */
export type CampaignStartFrom = { kind: 'campaign' | 'template'; id: string; name: string };
