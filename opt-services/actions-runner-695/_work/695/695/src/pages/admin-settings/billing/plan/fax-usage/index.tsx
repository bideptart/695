import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ABSOLUTE } from '@/pages/admin-settings/billing/billing-sections';
import { getFaxLicence, getFaxUsage } from '@/services/api';
import { faxLicenceFacts, readFaxLicence } from '@/lib/fax-licence';
import { faxUsageRows, periodLabel, readFaxUsage, type UsageTone } from '@/lib/fax-billing';
import FaxHistory from './fax-history';

/* Billing ▸ Licences & resources ▸ Fax.
 *
 * Each fax line, whose it is, and how many of this month's included pages it
 * has used - with a bar, a warning from four fifths, and the pages beyond the
 * allowance with what they cost.
 *
 * Every figure is the server's: the lines and their counts from
 * `POST /api/fax/usage`, the licences and what a line includes from
 * `POST /api/fax/licence`. A line with no allowance says so in words; it is
 * not drawn as a bar at nought, which would read as "nothing used".
 * (lib/fax-billing.ts decides the words and has the tests.)
 *
 * Under it, History: every fax in a range of days, a row each (fax-history.tsx).
 */

const FILL: Record<UsageTone, string> = { ok: '', warn: ' warm', full: ' hot', none: '' };

const FaxUsage = () => {
  const {
    data: usage,
    isPending: usagePending,
    isError: usageFailed,
  } = useQuery({
    queryKey: ['faxUsage'],
    queryFn: async () => readFaxUsage(await getFaxUsage({})),
    retry: false,
  });
  const { data: licence, isPending: licencePending } = useQuery({
    queryKey: ['faxLicence'],
    queryFn: () => getFaxLicence({}),
    select: readFaxLicence,
    retry: false,
  });

  const rows = faxUsageRows(usage);
  const facts = faxLicenceFacts(licence, licencePending);

  return (
    <div className="mcm-soa p-3" data-testid="fax-usage">
      <section className="mcm-soa-card">
        <div className="mcm-soa-card-h">
          <div className="min-w-0">
            <h2>Fax lines</h2>
            <p>
              Pages each line has sent against what it includes a month. The allowance is per
              line and is not shared between lines; pages beyond it are charged per page.
            </p>
          </div>
          <div className="mcm-soa-period">
            <span className="mcm-soa-fig-l">Period</span>
            <span className="mcm-soa-period-v" data-testid="fax-usage-period">
              {usage ? periodLabel(usage.period) : '—'}
            </span>
          </div>
        </div>

        {/* The licence, in the server's figures. */}
        <dl className="grid gap-x-6 gap-y-2 px-[18px] py-3 text-xs sm:grid-cols-2">
          {facts.map((fact) => (
            <div key={fact.label} className="min-w-0">
              <dt className="font-semibold text-gray-900">{fact.label}</dt>
              <dd className="text-gray-600" data-testid={`fax-fact-${fact.label}`}>
                {fact.value}
              </dd>
            </div>
          ))}
        </dl>

        {usagePending ? (
          <p className="mcm-soa-note px-[18px] pb-4">Reading this month's fax usage…</p>
        ) : usageFailed || !usage ? (
          <p className="mcm-soa-note px-[18px] pb-4" data-testid="fax-usage-unreadable">
            Fax usage could not be read just now, so no figures are shown. Nothing about your fax
            lines has changed.
          </p>
        ) : !rows.length ? (
          <p className="mcm-soa-note px-[18px] pb-4" data-testid="fax-usage-empty">
            There are no fax lines on this account.
          </p>
        ) : (
          <div className="mcm-soa-meters">
            {rows.map((row) => (
              <div key={row.didNumber} className="mcm-soa-meter min-w-0" data-testid="fax-usage-line">
                <div className="mcm-soa-meter-h">
                  <span className="mcm-soa-meter-l min-w-0 break-words">
                    {row.didNumber}
                    <span className={`ml-1.5 font-normal ${row.assigned ? 'text-gray-600' : 'text-amber-800'}`}>
                      · {row.person}
                    </span>
                  </span>
                </div>
                {row.barPercent !== null ? (
                  <div
                    className="mcm-soa-bar"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={row.barPercent}
                    aria-label={`${row.didNumber}: ${row.usedText}`}
                  >
                    <span className={`mcm-soa-bar-fill${FILL[row.tone]}`} style={{ width: `${row.barPercent}%` }} />
                  </div>
                ) : null}
                <p className="mcm-soa-note" data-testid="fax-usage-used">
                  {row.usedText}
                </p>
                {row.warning ? (
                  <p
                    role="status"
                    data-testid="fax-usage-warning"
                    className="mt-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-[11.5px] text-gray-900"
                  >
                    {row.warning}
                  </p>
                ) : null}
                {row.beyondText ? (
                  <p className="mcm-soa-note font-medium text-gray-900" data-testid="fax-usage-beyond">
                    {row.beyondText}
                  </p>
                ) : null}
                {row.sentText ? <p className="mcm-soa-note">{row.sentText}</p> : null}
              </div>
            ))}
          </div>
        )}

        <p className="mcm-soa-note px-[18px] pb-3">
          Licences are bought and removed on{' '}
          <Link to={ABSOLUTE('add-ons')} className="font-medium text-primary hover:underline">
            Add-ons
          </Link>
          . Received faxes cost nothing and are not counted.
        </p>
      </section>

      {/* The lines the usage answer listed are the ones this person may see,
          so they are the choices of the history's line filter. */}
      <FaxHistory lines={usage?.lines ?? []} />
    </div>
  );
};

export default FaxUsage;
