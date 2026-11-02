/* License Assignment › Fax: each fax line, whose it is and how many of this
   month's included pages it has used, then the history of every fax. Every
   figure is the server's (POST /api/fax/usage and /api/fax/licence); a figure it
   did not send is said in words. The words and the tests are in lib/fax-billing.ts. */

import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';

import { faxLicenceFacts, readFaxLicence } from '@/lib/fax-licence';
import { faxUsageRows, periodLabel, readFaxUsage, type UsageTone } from '@/lib/fax-billing';
import { getFaxLicence, getFaxUsage } from '@/services/api';
import FaxHistory from '@/pages/admin-settings/billing/plan/fax-usage/fax-history';

import type { TabProps } from '../tab-props';
import { Card, Chip, Empty, Kpi, KpiRow, Note } from '../parts-b/kit';
import { tabPath } from '../slugs';

const BAR: Record<UsageTone, string> = { ok: 'bg-primary', warn: 'bg-amber-500', full: 'bg-red-500', none: 'bg-gray-300' };

export default function FaxResource(_: TabProps) {
  const usageQ = useQuery({ queryKey: ['faxUsage'], queryFn: async () => readFaxUsage(await getFaxUsage({})), retry: false });
  const licenceQ = useQuery({ queryKey: ['faxLicence'], queryFn: () => getFaxLicence({}), select: readFaxLicence, retry: false });
  const usage = usageQ.data;
  const rows = faxUsageRows(usage);
  const facts = faxLicenceFacts(licenceQ.data, licenceQ.isPending);
  const warm = rows.filter((r) => r.tone === 'warn' || r.tone === 'full').length;

  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
      <Card title="Fax lines" right={<span className="text-xs text-gray-500">{usage ? periodLabel(usage.period) : '—'}</span>}>
        <KpiRow>
          <Kpi label="Fax lines" value={rows.length} sub="allowance is per line" />
          <Kpi label="Lines near the limit" value={warm} sub={warm ? 'from four fifths used' : 'all within their allowance'} />
          {facts.slice(0, 2).map((f) => (
            <Kpi key={f.label} label={f.label} value={<span className="text-base">{f.value}</span>} />
          ))}
        </KpiRow>
        {usageQ.isPending ? (
          <div className="px-4 pb-4 text-sm text-gray-500">Reading this month’s fax usage…</div>
        ) : usageQ.isError || !usage ? (
          <div className="px-4 pb-4">
            <Note tone="warn">Fax usage could not be read just now, so no figures are shown. Nothing about your fax lines has changed.</Note>
          </div>
        ) : !rows.length ? (
          <Empty title="No fax lines on this account">A fax line is a number with a fax licence. Licences are bought under Add-ons.</Empty>
        ) : (
          <ul className="grid gap-3 p-4 pt-0 md:grid-cols-2">
            {rows.map((r) => (
              <li key={r.didNumber} className="rounded-lg border border-gray-200 bg-white p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <b className="text-sm text-gray-900">{r.didNumber}</b>
                  <Chip tone={r.assigned ? 'mute' : 'warn'}>{r.person}</Chip>
                </div>
                {r.barPercent !== null ? (
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-gray-100" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={r.barPercent} aria-label={`${r.didNumber}: ${r.usedText}`}>
                    <i className={`block h-full rounded-full ${BAR[r.tone]}`} style={{ width: `${r.barPercent}%` }} />
                  </div>
                ) : null}
                <p className="mt-1.5 text-xs text-gray-600">{r.usedText}</p>
                {r.warning ? <p role="status" className="mt-1.5 rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-xs text-gray-900">{r.warning}</p> : null}
                {r.beyondText ? <p className="mt-1 text-xs font-medium text-gray-900">{r.beyondText}</p> : null}
                {r.sentText ? <p className="mt-1 text-xs text-gray-500">{r.sentText}</p> : null}
              </li>
            ))}
          </ul>
        )}
        <div className="grid gap-x-6 gap-y-1 border-t border-gray-100 px-4 py-3 text-xs text-gray-600 sm:grid-cols-2">
          {facts.map((f) => (
            <div key={f.label}>
              <b className="text-gray-900">{f.label}:</b> {f.value}
            </div>
          ))}
        </div>
        <p className="px-4 pb-4 text-xs text-gray-500">
          Licences are bought and removed under{' '}
          <Link to={tabPath('add-ons')} className="font-semibold text-primary hover:underline">
            Add-ons
          </Link>
          . Received faxes cost nothing and are not counted.
        </p>
      </Card>
      <FaxHistory lines={usage?.lines ?? []} />
    </div>
  );
}
