import type { DialpadSession } from '@/context/dialpad-context';
import { useUser } from '@/hooks/use-user';
import { useUsersDirectory } from '@/hooks/use-users-directory';
import { getUserDisplayName, getUserExtension } from '@/lib/extension-utility';
import { firstCallerName, ownNameOf } from '@/lib/call-party-name';
import { inboundCampaignCallOfSession, isInboundLeadCall } from '@/lib/inbound-campaign-call';
import { campaignLeadOfSession } from '../campaign-lead-identity';
import { useCampaignLeadContact } from './use-campaign-lead-contact';

/**
 * The name of the person on a call, the same everywhere it is printed - the
 * lead card, the calls list, the "Callers waiting" rail (owner, 20 Oct 2026:
 * one screen said "USA Number" and another "sushil yadav" for one caller).
 *
 * A campaign's lead calling in is named by their own lead record first. The
 * switch's X-LeadContactName is the caller's phone-book name on a callback
 * route and for a lead of the joined campaign, so it comes second. The
 * record is the one the lead card already asks for (react-query keeps one
 * answer per lead, so a second reader costs nothing). Anybody else keeps
 * `fallback`, the name the caller worked out before.
 *
 * Placeholder words ("Unknown Contact") and the signed-in person's own name
 * are never a caller's name; '' means nobody is named.
 */
export const useCallPartyName = (session: DialpadSession | null | undefined, fallback = ''): string => {
  const { user } = useUser();
  const inbound = inboundCampaignCallOfSession(session);
  const isLead = isInboundLeadCall(inbound);
  const lead = campaignLeadOfSession(session);
  const { lead: record } = useCampaignLeadContact(isLead ? inbound.leadRowId || lead.leadId || null : null);
  const myName = ownNameOf(user);
  const { users } = useUsersDirectory();
  if (!isLead) {
    const named = firstCallerName([fallback], myName);
    if (named || inbound.inbound) return named;
    /* A call with a colleague on their extension: the directory names them
       (owner, 20 Oct 2026: a call with hamza user on ext 1000 read
       "Unknown caller 1000"). Only a bare internal extension, never an
       inbound-campaign caller. */
    const ext = String(session?.remoteNumber || '').trim();
    if (!/^\d{1,6}$/.test(ext)) return '';
    const colleague = (users || []).find((u: any) => String(getUserExtension(u) || '') === ext);
    const name = colleague ? String(getUserDisplayName(colleague) || '') : '';
    return firstCallerName([name === 'Unknown User' ? '' : name], myName);
  }
  return firstCallerName([record?.contactName, inbound.leadName, lead.name, fallback], myName);
};

/** The hook as an element, for a name printed inside a list's map. */
export const CallPartyName = ({
  session,
  fallback,
  empty,
}: {
  session: DialpadSession | null | undefined;
  fallback: string;
  /** What to print when nobody is named. */
  empty: string;
}) => <>{useCallPartyName(session, fallback) || empty}</>;
