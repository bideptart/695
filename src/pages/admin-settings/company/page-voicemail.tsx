/* Ring time and voicemail together: how long a phone rings, then where the call
   lands when nobody picks up. Splitting them made an admin set half a rule. */
import CompanyRingTime from './company-ring-time';
import CompanyVoicemail from './company-voicemail';
import CompanyRingAndVoicemailSummary from './ring-and-voicemail-summary';

const CompanyVoicemailPage = () => (
  <div className="flex flex-col gap-4">
    {/* The whole rule in one sentence, above the two cards that each own half
        of it. C10, §6.1 rule 1. */}
    <CompanyRingAndVoicemailSummary />
    <CompanyRingTime />
    <CompanyVoicemail />
  </div>
);

export default CompanyVoicemailPage;
