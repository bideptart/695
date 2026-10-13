import { TAB_CONSTANT } from '@/pages/admin-settings/templates/user-settings/add-edit-user-settings/constants';
import CompanyRulesForm from './company-rules-form';
import CompanyVoicemailRules from './company-voicemail-rules';
import CompanySupervisionPolicy from './company-supervision-policy';

/* Voicemail sits under the phone rules, outside their form: it saves its own two
   keys, so neither save can carry the other's stale copy. Call supervision
   policy (CA-B6) is the same shape: its own keys and — unlike the other two —
   every field on it disabled today, since none is enforced yet. All three are
   saved by the header's one Save settings. */
const PhoneRulesPage = () => (
  <div className="cr-stack">
    <CompanyRulesForm tab={TAB_CONSTANT.SETTING_PERMISSIONS} />
    <CompanyVoicemailRules />
    <CompanySupervisionPolicy />
  </div>
);

export default PhoneRulesPage;
