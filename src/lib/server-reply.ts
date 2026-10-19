/* What a refused request means, in words for the person who pressed the
 * button. A 404 from one of the new routes means its server update is not
 * installed yet; the update's script is named so whoever reads it can act. */
export const serverRefusal = (error: any, fallback: string, update?: string): string => {
  if (error?.response?.status === 404 && update) return `This needs the server update ${update}, which is not installed yet.`;
  return String(error?.response?.data?.error?.message || error?.response?.data?.message || error?.message || fallback);
};

export const TEAM_LEADS_UPDATE = 'apply-campaign-team-leads.sh';
