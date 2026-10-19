import { addDncCampaign } from '@/services/api';

/* Add a number to do-not-call with its details (how it got here, why),
 * which campaign-api keeps once MCM_CAMPAIGN_RULES_V1 is installed. Before
 * that its validator refuses any field it does not know with a 422
 * ("... is not allowed"); then the plain add is sent again, so blocking a
 * number never fails for want of the update. Every other error is the
 * caller's to handle, 409 (already blocked) included. */
export const addDncWithDetails = async (
  base: { name: string; phone: string; email?: string; expires_at?: string },
  details: { origin?: 'manual' | 'agent'; reason?: string },
  options?: { hideToastOnError?: boolean },
) => {
  const extra = {
    ...(details.origin ? { origin: details.origin } : {}),
    ...(details.reason && details.reason.trim() ? { reason: details.reason.trim().slice(0, 200) } : {}),
  };
  try {
    return await addDncCampaign({ ...base, ...extra }, { hideToastOnError: true });
  } catch (error: any) {
    const status = error?.response?.status;
    const message = String(error?.response?.data?.error?.message || error?.response?.data?.message || '');
    if (status === 422 && Object.keys(extra).length && /not allowed/i.test(message)) {
      return addDncCampaign(base, options);
    }
    throw error;
  }
};
