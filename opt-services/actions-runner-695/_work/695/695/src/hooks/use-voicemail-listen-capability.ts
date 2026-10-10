/* Does the server ENFORCE the "Who may listen" list yet? One hook, and the
 * voicemail dialog is its only caller today.
 *
 * It reads the same contract catalogue `useRoutingOptionsCapability` reads
 * (`POST /api/site/policy/catalog`), because that endpoint already exists and
 * already exists for exactly this purpose: the server saying what it accepts.
 * C10 piece 4's patcher adds `voicemail_listen_grant` to its `capabilities`
 * array, and adds it ONLY when both halves are true:
 *
 *   - `helpers/voicemailScope.js` is installed, and
 *   - VOICEMAIL_SCOPE_ENFORCE is the exact word `enforce`
 *
 * That second condition is the one that matters. While the guard is in report
 * mode it writes "would have refused" lines and lets every request through, so
 * the list is still RECORDED and not ENFORCED. A screen that said "enforced" on
 * the strength of a deployed-but-reporting guard would be lying in the most
 * expensive way available: an administrator would believe a mailbox was private
 * when anybody in the company could still play it.
 *
 * It answers false while the catalogue is loading and false if the request
 * fails, because the safe answer is always "say less than you can prove".
 *
 * ONE KNOWN LIMITATION, stated rather than hidden: `/api/site/policy/catalog`
 * is behind RequireAdminRole on 181 (siteRoute.js:23), so a non-administrator
 * gets no answer and therefore gets `false`. The voicemail dialog is an admin
 * screen, so that is the honest direction to fail in - a non-admin sees the
 * read-only preview, never a promise. If this hook is ever used on a screen
 * ordinary people reach, the capability needs its own unprivileged endpoint.
 */
import { useQuery } from '@tanstack/react-query';

import { readListenCapability } from '@/lib/voicemail-listen-capability';
import { OFFICE_POLICY_CATALOG_QUERY_KEY, fetchOfficePolicyCatalog } from '@/lib/site-policy-api';

export const useVoicemailListenCapability = (): boolean => {
  const { data } = useQuery({
    queryKey: OFFICE_POLICY_CATALOG_QUERY_KEY,
    queryFn: fetchOfficePolicyCatalog,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
  return readListenCapability(data);
};
