/* Voicemail rules, on Phone rules.
 *
 * Two parts, as in the owner's prototype (12 Oct 2026): the company voicemail
 * switches, and a read-only table of the voicemail rules that are saved on
 * other screens, with what is stored today and a link to the one place each is
 * changed - see src/lib/company-voicemail-rules.ts for why they are not edited
 * twice.
 */
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react';

import { COMPANY_DEFAULTS_QUERY_KEY, fetchCompanyDefaults } from '@/lib/company-defaults';
import { summariseVoicemailRules } from '@/lib/company-voicemail-rules';
import { readCompanyRingTime } from '@/lib/company-ring-time';

import { CrCard } from './rules-kit';
import CompanyVoicemail from './company-voicemail';

const CompanyVoicemailRules = () => {
  const { data: companyDefaults = null, isError } = useQuery({
    queryKey: COMPANY_DEFAULTS_QUERY_KEY,
    queryFn: fetchCompanyDefaults,
  });
  const rules = useMemo(() => summariseVoicemailRules(companyDefaults), [companyDefaults]);
  const ring = readCompanyRingTime((companyDefaults as any)?.settings ?? null);

  return (
    <CompanyVoicemail desc="Company-wide voicemail behaviour and a read-only summary of rules set on other screens.">
      <CrCard title="More voicemail rules" desc="Read-only. Each rule is set on the screen linked in its row.">
        {isError ? (
          <p className="cr-mut">The saved rules could not be loaded.</p>
        ) : (
          <div className="cr-tblwrap">
            <table className="cr-tbl cra-tbl-roomy">
              <caption className="sr-only">Voicemail rules set on other screens (read-only)</caption>
              <thead>
                <tr>
                  <th scope="col">Rule</th>
                  <th scope="col">Current value</th>
                  <th scope="col" className="cra-tbl-go">
                    Where it is set
                  </th>
                </tr>
              </thead>
              <tbody>
                {rules.map((rule) => (
                  <tr key={rule.id}>
                    <th scope="row">
                      {rule.label}
                      <small>{rule.actedOnBy}</small>
                    </th>
                    <td>{rule.value}</td>
                    <td className="cra-tbl-go">
                      <Link to={rule.editPath} className="cr-link">
                        {rule.editLabel}
                        <ChevronRight size={13} aria-hidden />
                      </Link>
                    </td>
                  </tr>
                ))}
                <tr>
                  <th scope="row">
                    How long a phone rings before voicemail
                    <small>Applied on every call.</small>
                  </th>
                  <td>{ring ? `${ring.seconds} seconds` : 'Not set — 30 seconds'}</td>
                  <td className="cra-tbl-go">
                    <Link to="/admin-settings/company/voicemail" className="cr-link">
                      Ringing & voicemail
                      <ChevronRight size={13} aria-hidden />
                    </Link>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </CrCard>
    </CompanyVoicemail>
  );
};

export default CompanyVoicemailRules;
