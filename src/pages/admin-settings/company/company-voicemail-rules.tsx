/* Voicemail rules, on Phone rules.
 *
 * Two parts. The first is the company voicemail editor that already existed and
 * had been left reachable only by a typed URL. The second lists the voicemail
 * rules that are saved on other screens, with what is stored today and a link to
 * the one place each is changed - see src/lib/company-voicemail-rules.ts for why
 * they are not edited twice.
 */
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ListChecks } from 'lucide-react';

import { SettingCard, SettingRow } from '@/components/mcm/setting-card';
import { COMPANY_DEFAULTS_QUERY_KEY, fetchCompanyDefaults } from '@/lib/company-defaults';
import { summariseVoicemailRules } from '@/lib/company-voicemail-rules';

import CompanyVoicemail from './company-voicemail';

const CompanyVoicemailRules = () => {
  const { data: companyDefaults = null, isError } = useQuery({
    queryKey: COMPANY_DEFAULTS_QUERY_KEY,
    queryFn: fetchCompanyDefaults,
  });
  const rules = useMemo(() => summariseVoicemailRules(companyDefaults), [companyDefaults]);

  return (
    <div id="voicemail-rules" className="mcm-page flex w-full flex-col gap-4">
      <CompanyVoicemail />

      <section className="cs-section flex w-full flex-col gap-4">
        <SettingCard
          icon={<ListChecks className="h-5 w-5" />}
          title="More voicemail rules"
          description="These are saved on other screens. This shows what is set today and takes you to the one place each is changed."
        >
          {isError ? (
            <p className="text-xs text-gray-500">
              The saved rules could not be loaded, so nothing is shown rather than a guess.
            </p>
          ) : (
            rules.map((rule) => (
              <SettingRow
                key={rule.id}
                label={rule.label}
                description={rule.actedOnBy}
                control={
                  <span className="flex items-center gap-3 text-xs">
                    <strong className="text-gray-900">{rule.value}</strong>
                    <Link to={rule.editPath} className="font-medium text-primary underline">
                      {rule.editLabel}
                    </Link>
                  </span>
                }
              />
            ))
          )}
          <SettingRow
            label="How long a phone rings before voicemail"
            description="Read by the phone system on every call."
            control={
              <Link
                to="/admin-settings/company/voicemail"
                className="text-xs font-medium text-primary underline"
              >
                Open Ringing
              </Link>
            }
          />
        </SettingCard>
      </section>
    </div>
  );
};

export default CompanyVoicemailRules;
