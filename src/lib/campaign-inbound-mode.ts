/* Inbound mode for a campaign session (the owner's campaigns-role prototype,
 * round 19, 17 Oct 2026).
 *
 * When an agent joins a campaign they say what should happen to calls made
 * to their own number while they work it:
 *
 *   Blended   - they stay reachable. A direct call rings on the campaign
 *               screen between campaign calls; the dialler already holds back
 *               anybody the switch shows on a call, so the campaign waits.
 *   Protected - direct calls go to their voicemail for the session. Only
 *               outside callers: colleagues, transfers and the campaign's own
 *               calls still reach them, and so do callers on their priority
 *               list (the same rule Do Not Disturb follows).
 *
 * An admin can fix the mode for a campaign (`settings.inbound_session_mode`,
 * saved by the campaign wizard). Then the agent is not asked and cannot
 * change it. It rides under `settings` because that is the one free-form
 * object the campaign service already accepts, stores and returns to agents
 * (member-based projects it); a new top-level key is refused by its validator
 * with a 422 and dropped by its schema.
 *
 * Protected is enforced by the switch, not the browser - a browser can refuse
 * its own leg but not the desk phone or the mobile app. The screen keeps a
 * flag on the person's record (`call_forwarding.campaign_session`) through a
 * small endpoint; the flag carries its own expiry, set by the server, so an
 * agent who closes the browser without pressing Leave is not left unreachable.
 * The screen renews it every RENEW_EVERY_MS while the session lasts.
 *
 * Everything here is pure and tested (campaign-inbound-mode.test.ts); the
 * store and the renewal live in src/hooks/use-campaign-inbound-mode.ts. */

export type InboundMode = 'blended' | 'protected';
export type CampaignModeSetting = 'agent_choice' | InboundMode;

export const INBOUND_MODES: InboundMode[] = ['blended', 'protected'];

/** How often the joined tab renews the Protected flag. The server keeps it
    for 15 minutes, so two renewals can be missed before it lapses. */
export const RENEW_EVERY_MS = 5 * 60 * 1000;

export const INBOUND_MODE_WORDS: Record<InboundMode, { label: string; badge: string; description: string }> = {
  blended: {
    label: 'Blended',
    badge: 'Blended Mode',
    description: 'Stay reachable on your own number between campaign calls.',
  },
  protected: {
    label: 'Protected',
    badge: 'Protected Mode',
    description: 'Calls to your own number go to your voicemail while you work this campaign.',
  },
};

const isMode = (value: unknown): value is InboundMode => value === 'blended' || value === 'protected';

/** The admin's setting on a campaign, read defensively: anything unknown is
    "the agent chooses", which is how every campaign behaved before. */
export const campaignModeSetting = (campaign: unknown): CampaignModeSetting => {
  const raw = String((campaign as any)?.settings?.inbound_session_mode ?? '')
    .trim()
    .toLowerCase();
  return isMode(raw) ? raw : 'agent_choice';
};

/** The mode an admin fixed for this campaign, or null when the agent picks. */
export const lockedModeOf = (campaign: unknown): InboundMode | null => {
  const setting = campaignModeSetting(campaign);
  return setting === 'agent_choice' ? null : setting;
};

/** What the agent last chose, per campaign, plus their latest choice overall
    (the default the next Join offers). Kept in the browser only. */
export type ModeMemory = { last?: InboundMode; byCampaign?: Record<string, InboundMode> };

export const readModeMemory = (raw: string | null | undefined): ModeMemory => {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    const out: ModeMemory = {};
    if (isMode(parsed?.last)) out.last = parsed.last;
    if (parsed?.byCampaign && typeof parsed.byCampaign === 'object') {
      const by: Record<string, InboundMode> = {};
      Object.entries(parsed.byCampaign).forEach(([id, mode]) => {
        if (id && isMode(mode)) by[id] = mode;
      });
      out.byCampaign = by;
    }
    return out;
  } catch {
    return {};
  }
};

export const rememberMode = (memory: ModeMemory, campaignId: string, mode: InboundMode): ModeMemory => {
  const id = String(campaignId || '').trim();
  const byCampaign = { ...(memory.byCampaign || {}) };
  if (id) byCampaign[id] = mode;
  /* Bounded: a long-serving agent joins hundreds of campaigns. */
  const ids = Object.keys(byCampaign);
  if (ids.length > 50) ids.slice(0, ids.length - 50).forEach((old) => delete byCampaign[old]);
  return { last: mode, byCampaign };
};

/** The mode a session on this campaign runs in: the admin's lock, else what
    the agent chose for it, else their latest choice, else Blended - the way
    every campaign worked before the choice existed. */
export const effectiveMode = (campaign: unknown, memory: ModeMemory): InboundMode => {
  const locked = lockedModeOf(campaign);
  if (locked) return locked;
  const id = String((campaign as any)?._id || '').trim();
  return (id && memory.byCampaign?.[id]) || memory.last || 'blended';
};

/** The mode the Join window starts on. */
export const joinDefaultMode = effectiveMode;

/** What the server should be told when this tab's session changes.
    `previous` is what this tab last sent; null = it has sent nothing. */
export type SessionWrite = { mode: 'protected' | 'off'; campaignId: string };

export const sessionWriteFor = (input: {
  joinedCampaignId: string | null;
  mode: InboundMode;
  previous: SessionWrite | null;
}): SessionWrite | null => {
  const id = String(input.joinedCampaignId || '').trim();
  if (!id) {
    /* Only undo what this tab set. A tab that never joined must not clear a
       session another window of the same login is running. */
    if (input.previous && input.previous.mode === 'protected') return { mode: 'off', campaignId: input.previous.campaignId };
    return null;
  }
  if (input.mode === 'protected') {
    if (input.previous?.mode === 'protected' && input.previous.campaignId === id) return null;
    return { mode: 'protected', campaignId: id };
  }
  /* Blended needs no flag; only an earlier Protected has to be lifted. */
  if (input.previous?.mode === 'protected') return { mode: 'off', campaignId: input.previous.campaignId };
  return null;
};

/** Where the server flag stands, as the badge reports it. */
export type FlagState = 'idle' | 'on' | 'not_installed' | 'failed';

/** A 404 or 405 from the endpoint means the server script that adds it has
    not been run; anything else is a failure worth retrying. */
export const flagStateOfError = (status: number | undefined): FlagState =>
  status === 404 || status === 405 ? 'not_installed' : 'failed';

/** One honest line for the badge's window about the Protected flag. */
export const protectedFlagSentence = (state: FlagState): string | null => {
  if (state === 'not_installed')
    return 'Protected needs a server update that is not installed yet, so calls to your own number still ring.';
  if (state === 'failed') return 'Protected could not be switched on just now - calls to your own number may still ring. Retrying.';
  return null;
};

/** The admin's three choices on the campaign's Calling rules step. */
export const INBOUND_SESSION_CHOICES: { value: CampaignModeSetting; label: string }[] = [
  { value: 'agent_choice', label: 'Agent chooses when joining' },
  { value: 'blended', label: 'Always Blended' },
  { value: 'protected', label: 'Always Protected' },
];

/** The same, as the Review step words it. */
export const inboundSessionSummary = (setting: CampaignModeSetting): string =>
  setting === 'blended'
    ? 'Always Blended — agents stay reachable on their own number'
    : setting === 'protected'
      ? 'Always Protected — outside calls to agents go to voicemail'
      : 'Agents choose Blended or Protected when they join';
