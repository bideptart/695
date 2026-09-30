/* What the platform actually remembers about a campaign's life.
 *
 * READ THIS BEFORE ADDING A ROW. There is no change log. `campaign_event_logs`
 * sounds like one and is not: it is a presence table, one document per
 * campaign holding the list of people currently JOINED to it, pushed and
 * pulled as agents take and leave the campaign (campaign-api
 * CampaignRepository.campaignEventLogs). Nothing writes a row when a campaign
 * is started, paused, edited or finished — `changeCampaignState` sets the
 * status field and broadcasts it, and that is all.
 *
 * So the entries below are the only ones the record can support honestly:
 * the two stamps mongoose keeps (created, last changed) with the names the
 * upsert stored beside them, and the standing state with whatever the pause
 * carries. Where an action has no person against it, the actor is the system
 * and the screen says so — it never borrows the name from a different row.
 *
 * The rest of a campaign's history is its run, and that IS recorded: every
 * call is a row in the call log, which the compliance report returns day by
 * day. The History tab draws that beneath these entries.
 *
 * Pure: hand it the campaign document, get entries back.
 */

export type CampaignHistoryEntry = {
  key: string;
  /** ISO instant, or '' when the platform does not record when this happened. */
  when: string;
  /** The person's name, or '' when nothing named one. */
  who: string;
  /** What happened, in the product's own words. */
  what: string;
  /** The sentence under it; may be empty. */
  detail: string;
  tone: 'pos' | 'neu' | 'warn' | 'crit' | 'acc';
};

export type CampaignHistoryInput = {
  createdAt?: string | null;
  createdByName?: string | null;
  updatedAt?: string | null;
  updatedByName?: string | null;
  campaignStatus?: string | null;
  dialMethod?: string | null;
  name?: string | null;
  description?: string | null;
  pausedAt?: string | null;
  pausedBy?: string | null;
};

const clean = (value: unknown): string => String(value ?? '').trim();

const instant = (value: unknown): number => {
  const time = new Date(clean(value)).getTime();
  return Number.isFinite(time) ? time : NaN;
};

/** True when the two stamps are far enough apart to be two different acts. */
export const wasChangedAfterCreation = (
  createdAt: unknown,
  updatedAt: unknown,
  toleranceMs = 2000,
): boolean => {
  const created = instant(createdAt);
  const updated = instant(updatedAt);
  if (Number.isNaN(created) || Number.isNaN(updated)) return false;
  return updated - created > toleranceMs;
};

/** The standing state, said the way the header says it. */
export const standingStateEntry = (
  campaign: CampaignHistoryInput,
  pauseSentence?: { title?: string; text?: string } | null,
): CampaignHistoryEntry | null => {
  const status = clean(campaign?.campaignStatus).toUpperCase();
  const inbound = clean(campaign?.dialMethod).toUpperCase() === 'INBOUND';

  if (status === 'PROCESSING') {
    return {
      key: 'state-running',
      when: '',
      who: '',
      what: inbound ? 'Receiving calls' : 'Running',
      detail: inbound
        ? 'The line is open and the team is taking calls.'
        : 'The dialer is working through the contact list. The platform does not record the moment a campaign was started.',
      tone: 'pos',
    };
  }
  if (status === 'PAUSE') {
    const by = clean(campaign?.pausedBy).toUpperCase();
    return {
      key: 'state-paused',
      when: clean(campaign?.pausedAt),
      /* The pause records WHAT stopped it (a person, the hours, the system)
         but never WHO, so no name is claimed here. */
      who: '',
      what: clean(pauseSentence?.title) || 'Paused',
      detail:
        clean(pauseSentence?.text) ||
        (by === 'HOURS'
          ? 'The calling window closed; it starts itself again when the window opens.'
          : 'Nothing is being dialled until somebody starts it again.'),
      tone: by === 'SYSTEM' ? 'crit' : 'warn',
    };
  }
  if (status === 'COMPLETED') {
    return {
      key: 'state-completed',
      when: '',
      who: '',
      what: 'Completed',
      detail:
        'The campaign is finished and keeps the list it called. The platform does not record the moment it finished; the last day it placed calls is in the run below.',
      tone: 'neu',
    };
  }
  if (status === 'NEW') {
    return {
      key: 'state-new',
      when: '',
      who: '',
      what: 'Not started',
      detail: 'Nothing has been dialled yet.',
      tone: 'neu',
    };
  }
  return null;
};

/**
 * Every entry the campaign record itself can support, newest first.
 *
 * The standing state goes on top because it is the thing a reader wants
 * first, even when it has no timestamp to sort by.
 */
export const campaignRecordHistory = (
  campaign: CampaignHistoryInput | null | undefined,
  pauseSentence?: { title?: string; text?: string } | null,
): CampaignHistoryEntry[] => {
  if (!campaign) return [];
  const entries: CampaignHistoryEntry[] = [];

  const state = standingStateEntry(campaign, pauseSentence);
  if (state) entries.push(state);

  if (wasChangedAfterCreation(campaign?.createdAt, campaign?.updatedAt)) {
    entries.push({
      key: 'changed',
      when: clean(campaign?.updatedAt),
      who: clean(campaign?.updatedByName),
      what: 'Changed the campaign settings',
      detail:
        'The record was last written at this time. The platform keeps the latest version only, so what changed is not recorded.',
      tone: 'acc',
    });
  }

  if (clean(campaign?.createdAt)) {
    entries.push({
      key: 'created',
      when: clean(campaign?.createdAt),
      who: clean(campaign?.createdByName),
      what: 'Created the campaign',
      detail: clean(campaign?.description),
      tone: 'neu',
    });
  }

  return entries;
};

/** Who to show in the Who column when the record names nobody. */
export const historyActor = (who: unknown): string => clean(who) || 'The system';
