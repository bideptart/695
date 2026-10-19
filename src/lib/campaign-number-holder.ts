/* One number, one running campaign taking its calls (owner, 19 Oct 2026).
 *
 * A campaign that "sends calls to this number to its team" points the
 * number's rule at its own queue (forward_call_actions.call_handling
 * .business_hours, campaign_routed). Only one rule can hold a number, so a
 * second campaign taking the same number silently steals it - which is how
 * Test Inbound and Test Inbound 2 ended up sharing +1 659 242 7181 with only
 * one of them ever ringing. This says who holds a number now, so the wizard
 * can refuse to give it to anybody else while that campaign runs.
 * Pure; campaign-number-holder.test.ts. */

const parse = (raw: unknown): any => {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(String(raw));
  } catch {
    return {};
  }
};

export type NumberHolder = { name: string; queueUuid: string; running: boolean; campaignId: string };

export const numberHolder = (
  didRow: any,
  campaigns: any[],
  own: { campaignId?: string | null; queueUuid?: string | null } = {},
): NumberHolder | null => {
  const rule = parse(didRow?.forward_call_actions)?.call_handling?.business_hours;
  if (!rule || typeof rule !== 'object' || !rule.campaign_routed || String(rule.type).toUpperCase() !== 'QUEUE') return null;
  const queueUuid = String(rule.value || '');
  if (own.queueUuid && queueUuid === String(own.queueUuid)) return null;
  const ext = String(rule.extension || '').trim();
  const name = String(rule.name || rule.label || '').trim();
  const campaign = (Array.isArray(campaigns) ? campaigns : []).find(
    (c: any) =>
      (c?.queue_uuid && String(c.queue_uuid) === queueUuid) ||
      (ext && String(c?.queue || '').split('@')[0] === ext) ||
      (!ext && name && String(c?.name || '') === name),
  );
  if (campaign && own.campaignId && String(campaign._id) === String(own.campaignId)) return null;
  return {
    name: String(campaign?.name || name || 'another campaign'),
    queueUuid,
    campaignId: String(campaign?._id || ''),
    running: String(campaign?.campaignStatus || '').toUpperCase() === 'PROCESSING',
  };
};
