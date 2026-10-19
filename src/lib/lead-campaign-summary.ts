/* One person's place on their campaigns, as the Leads table shows it
 * (campaign-api lead/campaign-state, MCM_CAMPAIGN_TEAM_LEADS_V1). A person can
 * be a lead on several campaigns; the table shows the one that matters most
 * now - a booked callback, then one still being worked, then the rest - and
 * names the others on hover. Pure; lead-campaign-summary.test.ts. */

export type CampaignFilter = 'callable' | 'callback' | 'used' | 'hours';

export type LeadSummary = {
  campaigns: number;
  campaignNames: string;
  attempts: string;
  lastOutcome: string;
  owner: string;
  category: CampaignFilter | null;
};

const categoryOf = (row: any): CampaignFilter => {
  const status = String(row?.requestStatus || '').toUpperCase();
  if (status === 'CALLBACK_SCHEDULED') return 'callback';
  if (Number(row?.attemptsLeft) <= 0 && row?.attemptsLeft != null) return 'used';
  if (/hour|window|outside/i.test(String(row?.heldReason || ''))) return 'hours';
  return 'callable';
};

const RANK: Record<CampaignFilter, number> = { callback: 0, callable: 1, hours: 2, used: 3 };

export const leadSummary = (rows: any[] | undefined): LeadSummary => {
  const list = Array.isArray(rows) ? rows : [];
  if (!list.length) return { campaigns: 0, campaignNames: '', attempts: '', lastOutcome: '', owner: '', category: null };
  const ranked = [...list].sort((a, b) => RANK[categoryOf(a)] - RANK[categoryOf(b)]);
  const top = ranked[0];
  const made = Number(top?.attemptsMade) || 0;
  const max = Number(top?.maxAttempts) || 0;
  const more = list.length > 1 ? ` · +${list.length - 1} campaign${list.length > 2 ? 's' : ''}` : '';
  return {
    campaigns: list.length,
    campaignNames: list.map((r) => String(r?.campaignName || '')).filter(Boolean).join('\n'),
    attempts: `${made}${max ? ` of ${max}` : ''}${more}`,
    lastOutcome: String(top?.lastOutcome || ''),
    owner: String(top?.owner?.name || top?.owner?.extension || ''),
    category: categoryOf(top),
  };
};
