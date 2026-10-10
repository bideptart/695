import { TAB_CONSTANT } from '@/pages/admin-settings/templates/user-settings/add-edit-user-settings/constants';
import CompanyRulesForm from './company-rules-form';
import CompanyVoicemailRules from './company-voicemail-rules';
import CompanySupervisionPolicy from './company-supervision-policy';

/* Voicemail sits under the phone rules, outside their form: it saves its own two
   keys with its own button, so neither save can carry the other's stale copy.
   Call supervision policy (CA-B6) is the same shape: its own keys, its own
   button, and — unlike the other two — every field on it disabled today, since
   none is enforced yet. */
const PhoneRulesPage = () => (
  <div className="flex w-full flex-col gap-4">
    <CompanyRulesForm tab={TAB_CONSTANT.SETTING_PERMISSIONS} />
    <CompanyVoicemailRules />
    <CompanySupervisionPolicy />
  </div>
);

export default PhoneRulesPage;
