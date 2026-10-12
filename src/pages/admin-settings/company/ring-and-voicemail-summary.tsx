/* The one line at the top of Company › Ringing & voicemail.
 *
 * Ring time and where the call lands are one decision (§6.1 rule 1), edited in
 * two places below. This strip states the whole of it once, after the owner's
 * prototype (12 Oct 2026): ring for N seconds → about N rings → then.
 *
 * It is not a third editor. The seconds come from the ring time card as it is
 * being edited; where the call lands is read from the saved company voicemail
 * block. A company that has none lands nowhere, and "the call ends" is the
 * honest reading of that.
 */

import { type FC } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react';

import { COMPANY_DEFAULTS_QUERY_KEY, fetchCompanyDefaults } from '@/lib/company-defaults';
import { SECONDS_PER_RING } from '@/lib/ring-and-voicemail';

const CompanyRingAndVoicemailSummary: FC<{ seconds: number }> = ({ seconds }) => {
  const { data: record } = useQuery({
    queryKey: COMPANY_DEFAULTS_QUERY_KEY,
    queryFn: fetchCompanyDefaults,
  });

  const voicemail = (record as any)?.settings?.voicemail_pin ?? null;
  const ok = Number.isFinite(seconds) && seconds > 0;

  return (
    <div className="cra-strip" aria-label="Ringing and voicemail, in one line">
      <div className="cra-strip-i">
        <small>Ring for</small>
        <b>{ok ? `${seconds} seconds` : 'Not set'}</b>
      </div>
      <ChevronRight size={16} className="cra-strip-a" aria-hidden />
      <div className="cra-strip-i">
        <small>About</small>
        <b>{ok ? `${Math.round(seconds / SECONDS_PER_RING)} rings` : 'Not set'}</b>
      </div>
      <ChevronRight size={16} className="cra-strip-a" aria-hidden />
      <div className="cra-strip-i">
        <small>Then</small>
        <b>{voicemail ? 'Voicemail or the next step' : 'The call ends'}</b>
      </div>
      <span className="cra-strip-n">Edit in the cards below.</span>
    </div>
  );
};

export default CompanyRingAndVoicemailSummary;
