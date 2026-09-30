/* The one sentence at the top of Company › Ringing & voicemail.
 *
 * The page below it has always been two cards — a ring time, and a voicemail
 * block — each of which is half a rule. §6.1 rule 1 says they are one decision,
 * so this band states the whole of it once, above both, with the source tag and
 * the pre-emption warning that neither card could carry on its own.
 *
 * The two cards keep their own controls. This is not a third editor: it reads
 * the same stored values and says what they add up to, which is the half an
 * admin cannot get by looking at either card.
 */

import { type FC } from 'react';
import { useQuery } from '@tanstack/react-query';

import RingAndVoicemailGroup from '@/components/mcm/ring-and-voicemail-group';
import { COMPANY_DEFAULTS_QUERY_KEY, fetchCompanyDefaults } from '@/lib/company-defaults';
import { readCompanyRingTime } from '@/lib/company-ring-time';
import { resolveSetting } from '@/lib/settings-resolver';
import type { AfterRing } from '@/lib/ring-and-voicemail';

/* The company level decides both halves here, so both tags read "From company
   default" whenever a value is stored and "Not set" when one is not. The
   resolver is asked rather than assumed so the words are the same ones every
   other governed control on the platform uses. */
const companyResolved = (settings: unknown, key: string) =>
  resolveSetting({ key, company: settings, person: null, enabled: false });

const CompanyRingAndVoicemailSummary: FC = () => {
  const { data: record } = useQuery({
    queryKey: COMPANY_DEFAULTS_QUERY_KEY,
    queryFn: fetchCompanyDefaults,
  });

  const settings = (record as any)?.settings ?? null;
  const stored = readCompanyRingTime(settings);
  const seconds = stored?.seconds ?? 30;

  /* Where the call lands is the company voicemail block below. A company that
     has not turned it on lands nowhere, and saying "the call ends" is the
     honest reading of that. */
  const voicemail = (settings as any)?.voicemail_pin ?? null;
  const after: AfterRing = voicemail
    ? { kind: 'voicemail' }
    : { kind: 'hang_up' };

  return (
    <RingAndVoicemailGroup
      seconds={seconds}
      after={after}
      ringTime={companyResolved(settings, 'business_hours')}
      destination={companyResolved(settings, 'voicemail')}
      /* Read-only here on purpose: the two cards below are the editors, and a
         third control writing the same key is how two screens start
         disagreeing about one number. */
      enforced={false}
      pendingNote="Change these in the two cards below. This line is what they add up to."
    />
  );
};

export default CompanyRingAndVoicemailSummary;
