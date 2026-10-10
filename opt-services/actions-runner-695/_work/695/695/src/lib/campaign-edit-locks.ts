/* What a campaign still lets you change, and why not when it does not.
 *
 * The old rule was one line - `Boolean(status) && status !== 'NEW'` - so a
 * campaign that had ever been started locked its lead list and its outgoing
 * number for good. The owner paused a campaign to fix it and found the Leads
 * box, the group chips and the upload button all dead, with nothing on screen
 * saying why. Pausing is the product's own answer to "I want to change this",
 * so a paused campaign must let you change it.
 *
 * Three answers, and each locked one carries the sentence the screen shows:
 *
 *   not started / paused / rescheduled  -> everything about the list is open
 *   running                             -> locked, pause it first
 *   completed                           -> locked, it keeps what it called
 *
 * Running is locked for one reason and one reason only: the server rebuilds
 * the campaign's lead assignments on every save, and that rebuild currently
 * deletes PENDING assignments for the whole company, not just this campaign
 * (campaign-api CampaignRepository.LeadAssignmentHandler, the `!isNewCampaign`
 * branch). Until that filter is campaign-scoped, offering "add a group while
 * it dials" would be offering something that quietly costs other campaigns
 * their queued leads. The handover carries the exact change.
 */

export type CampaignEditLock = {
  locked: boolean;
  /** Empty when nothing is locked; a whole sentence otherwise. */
  reason: string;
};

const OPEN: CampaignEditLock = { locked: false, reason: '' };

export const normalizeCampaignStatus = (status: unknown): string =>
  String(status ?? '')
    .trim()
    .toUpperCase();

/**
 * Whether this campaign's leads and outgoing number can be changed.
 *
 * Leads and the number move together: both are read by the same rebuild on
 * save, so a status that is safe for one is safe for the other.
 */
export const leadEditLock = (status: unknown, dialMethod?: unknown): CampaignEditLock => {
  const state = normalizeCampaignStatus(status);
  /* An inbound campaign dials nobody: it has no lead list, and it is created
     already PROCESSING, so the old rule locked the number customers call from
     the moment the campaign existed and never let it go. The same exemption
     isCampaignLocked already makes. */
  if (normalizeCampaignStatus(dialMethod) === 'INBOUND') return OPEN;
  if (state === 'PROCESSING')
    return {
      locked: true,
      reason:
        'The campaign is dialling this list right now. Pause it to change its leads or its outgoing number, then start it again.',
    };
  if (state === 'COMPLETED')
    return {
      locked: true,
      reason:
        'This campaign has finished, so it keeps the list it called. Create a new campaign to call a different list.',
    };
  return OPEN;
};

/** The short form, for the many places that only need the boolean. */
export const areLeadsLocked = (status: unknown, dialMethod?: unknown): boolean =>
  leadEditLock(status, dialMethod).locked;
