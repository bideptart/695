import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { callTalkSeconds } from '@/hooks/use-call-stats';
import { formatMoney } from '@/lib/billing-money';
import { costSummary } from '@/pages/performance/reports/builders';
import { getSmsLogList } from '@/services/api';
import { smsDateFilter, smsTime } from '../data/sms-figures';
import { callsCostReport } from '@/services/api/analytics-api';
import { useAnalyticsCapabilities } from '../capabilities';
import { StackBars } from '../kit/charts';
import { fmtN } from '../kit/format';
import { useAnalyticsRange } from '../kit/range';
import { EmptyState, FilterBar, Kpis, PageHead, Panel } from '../kit/ui';
import {
  LoadingNote,
  ReportFailed,
  ReportTableView,
  SampleOf,
  chargeOf,
  ctxOf,
  dayLabel,
  dayOf,
  daysIn,
  useCallSample,
  useServerReport,
} from '../data/phone-data';
import { useExportRows, useExportTable } from '../kit/head-actions';

/* Money is written the way the rest of the app writes it (one company
   currency, see lib/billing-money). */
const money = (v: number | null | undefined) => formatMoney(v ?? 0) ?? '0.00';
const SMS_LIMIT = 1000;

const BillingLink = () => (
  <p className="ab-small ab-muted" style={{ margin: 0 }}>
    Plan, licences and number rental are on the bill in <Link to="/admin-settings/billing">Settings › Billing</Link>.
  </p>
);

interface ServerCost {
  call_charge: number;
  sms_charge: number;
  out_minutes: number;
  by_day: { day: string; calls: number; sms: number }[];
  by_office: { office: string; calls: number; out_minutes: number; call_charge: number; sms_charge: number }[];
}

const ServerCostView = () => {
  const { data, isPending, isError } = useServerReport<ServerCost>('calls-cost', callsCostReport);
  useExportRows(
    'cost-by-office',
    ['Office', 'Calls', 'Outgoing minutes', 'Call charges', 'SMS charges'],
    data ? (data.by_office || []).map((o) => [o.office, o.calls, o.out_minutes, Number(o.call_charge) || 0, Number(o.sms_charge) || 0]) : null,
  );
  if (isPending) return <LoadingNote />;
  if (isError || !data) return <ReportFailed />;
  const days = (data.by_day || []).map((d) => ({ label: dayLabel(d.day), calls: d.calls, sms: d.sms }));
  return (
    <>
      <Kpis
        items={[
          { label: 'Total spend', value: money((Number(data.call_charge) || 0) + (Number(data.sms_charge) || 0)) },
          { label: 'Call charges', value: money(data.call_charge) },
          { label: 'SMS charges', value: money(data.sms_charge) },
          { label: 'Outgoing minutes', value: fmtN(data.out_minutes) },
        ]}
      />
      {days.length > 1 ? (
        <Panel title="Spend by day">
          <StackBars
            data={days}
            format={(v) => money(v)}
            keys={[
              { key: 'calls', label: 'Calls' },
              { key: 'sms', label: 'SMS' },
            ]}
          />
        </Panel>
      ) : null}
      <Panel title="By office" flush>
        {(data.by_office || []).length === 0 ? (
          <EmptyState title="No charges in this range" />
        ) : (
          <div className="ab-tw">
            <table className="ab-table">
              <thead>
                <tr>
                  <th>Office</th>
                  <th className="n">Calls</th>
                  <th className="n">Outgoing minutes</th>
                  <th className="n">Call charges</th>
                  <th className="n">SMS charges</th>
                </tr>
              </thead>
              <tbody>
                {data.by_office.map((o) => (
                  <tr key={o.office}>
                    <td>
                      <b>{o.office}</b>
                    </td>
                    <td className="n">{fmtN(o.calls)}</td>
                    <td className="n">{fmtN(o.out_minutes)}</td>
                    <td className="n">{money(o.call_charge)}</td>
                    <td className="n">{money(o.sms_charge)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </>
  );
};

/* Call charge in total is the call log's own aggregate (exact). The day and
   number splits and the outgoing minutes are counted from the latest calls,
   and the text charge from the latest messages. */
const SampleCostView = () => {
  const range = useAnalyticsRange();
  const s = useCallSample();
  const sms = useQuery({
    queryKey: ['analyticsPhoneCostSms', range.value.from, range.value.to],
    queryFn: () =>
      getSmsLogList({
        page: 1,
        limit: SMS_LIMIT,
        filter_date: { from: range.value.from, to: range.value.to, timezone: range.value.timezone },
        filter: smsDateFilter(range.value.from, range.value.to),
      }),
    select: (res: any) => {
      const r = res?.data?.data?.result || {};
      return { rows: (Array.isArray(r.rows) ? r.rows : []) as any[], total: Number(r.totalItems ?? r.total ?? 0) || 0 };
    },
    staleTime: 60 * 1000,
  });

  const v = useMemo(() => {
    const perDay = new Map<string, { calls: number; sms: number }>();
    const bump = (day: string, key: 'calls' | 'sms', amount: number) => {
      const d = perDay.get(day) || { calls: 0, sms: 0 };
      d[key] += amount;
      perDay.set(day, d);
    };
    let outSeconds = 0;
    s.rows.forEach((r) => {
      bump(dayOf(r?.start_stamp), 'calls', chargeOf(r));
      if (String(r?.direction || '').toLowerCase() === 'outbound') outSeconds += callTalkSeconds(r);
    });
    let smsCharge = 0;
    (sms.data?.rows || []).forEach((r) => {
      const c = Number(r?.messageCost) || 0;
      smsCharge += c;
      bump(dayOf(smsTime(r)), 'sms', c);
    });
    return {
      smsCharge,
      outMinutes: Math.round(outSeconds / 60),
      days: daysIn(range.value.from, range.value.to).map((d) => ({
        label: dayLabel(d),
        calls: Math.round((perDay.get(d)?.calls || 0) * 100) / 100,
        sms: Math.round((perDay.get(d)?.sms || 0) * 100) / 100,
      })),
      byNumber: costSummary(ctxOf(s.rows, s.sampled)),
    };
  }, [s.rows, s.sampled, sms.data, range.value.from, range.value.to]);
  useExportTable('cost-by-number', s.isPending || sms.isPending ? null : v.byNumber);

  if (s.isPending || sms.isPending) return <LoadingNote />;
  const smsSampled = (sms.data?.total || 0) > (sms.data?.rows.length || 0);
  return (
    <>
      <Kpis
        items={[
          { label: 'Total spend', value: money(s.totals.charge + v.smsCharge), sub: 'calls plus texts' },
          { label: 'Call charges', value: money(s.totals.charge), sub: 'every call in the range' },
          { label: 'SMS charges', value: money(v.smsCharge), sub: smsSampled ? 'latest texts only' : 'every text in the range' },
          { label: 'Outgoing minutes', value: fmtN(v.outMinutes), sub: s.sampled ? 'latest calls only' : 'every call in the range' },
        ]}
      />
      {s.sampled || smsSampled ? (
        <p className="ab-small" style={{ margin: 0 }}>
          {s.sampled ? <SampleOf shown={s.shown} total={s.total} /> : null}{' '}
          {smsSampled ? <SampleOf shown={sms.data!.rows.length} total={sms.data!.total} what="text messages" /> : null}
        </p>
      ) : null}
      {v.days.length > 1 ? (
        <Panel title="Spend by day">
          <StackBars
            data={v.days}
            format={(n) => money(n)}
            keys={[
              { key: 'calls', label: 'Calls' },
              { key: 'sms', label: 'SMS' },
            ]}
          />
        </Panel>
      ) : null}
      <Panel title="By number" flush>
        {v.byNumber.rows.length === 0 ? (
          <EmptyState title="No charged calls in this range" />
        ) : (
          <ReportTableView table={v.byNumber} />
        )}
      </Panel>
      <p className="ab-small ab-muted" style={{ margin: 0 }}>
        Spend by office needs the cost report: calls and texts do not say which office they belong to.
      </p>
    </>
  );
};

const PhoneCostPage = () => {
  const caps = useAnalyticsCapabilities();
  return (
    <div className="ab-page">
      <PageHead saveView title="Usage & cost" sub="What calls and texts cost, by day and number" />
      <FilterBar interval={false} />
      {!caps.ready ? <LoadingNote /> : caps.has('calls-cost') ? <ServerCostView /> : <SampleCostView />}
      <BillingLink />
    </div>
  );
};

export default PhoneCostPage;
