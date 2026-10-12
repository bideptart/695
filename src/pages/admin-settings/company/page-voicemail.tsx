/* Ring time and voicemail together: how long a phone rings, then where the call
   lands when nobody picks up. Splitting them made an admin set half a rule. */
import CompanyRingTime from './company-ring-time';
import CompanyVoicemail from './company-voicemail';
import './cra-calls.css';

const CompanyVoicemailPage = () => (
  <div className="cr-stack">
    {/* The one-line summary sits inside CompanyRingTime, which owns the
        seconds it shows while they are being edited. */}
    <CompanyRingTime />
    <CompanyVoicemail
      sectionId="ring-voicemail"
      desc="The same voicemail settings as on Phone rules — changing them here changes them there."
    />
  </div>
);

export default CompanyVoicemailPage;
