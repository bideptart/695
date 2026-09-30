import { TAB_CONSTANT } from '@/pages/admin-settings/templates/user-settings/add-edit-user-settings/constants';
import CompanyRulesForm from './company-rules-form';
import CompanyVoicemailRules from './company-voicemail-rules';

/* Voicemail sits under the phone rules, outside their form: it saves its own two
   keys with its own button, so neither save can carry the other's stale copy. */
const PhoneRulesPage = () => (
  <div className="flex w-full flex-col gap-4">
    <CompanyRulesForm tab={TAB_CONSTANT.SETTING_PERMISSIONS} />
    <CompanyVoicemailRules />
  </div>
);

export default PhoneRulesPage;
