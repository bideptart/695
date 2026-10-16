import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { getFaxLedger, getSmsLogList } from '@/services/api';
import { defaultLedgerFilters, ledgerBody, readLedger, type LedgerRow } from '@/lib/fax-ledger';
import { useAnalyticsAccess } from '../access';
import { StackBars } from '../kit/charts';
import { fmtN } from '../kit/format';
import { useAnalyticsRange } from '../kit/range';
import { EmptyState, FilterBar, Kpis, PageHead, Panel, Who } from '../kit/ui';
import { LoadingNote, SampleOf, daysIn, dayLabel, dayOf } from '../data/phone-data';
import { useExportRows } from '../kit/head-actions';

const SMS_LIMIT = 1000;
const FAX_PAGE = 200;
const FAX_MAX_PAGES = 5;
/* Not failures: the same statuses the SMS log itself shows as normal. */
const SMS_OK = new Set(['Delivered', 'Success', 'Pending', 'Reset']);

const smsDirection = (row: any): 'out' | 'in' => {
  const said = String(row?.messages?.[0]?.metaData?.direction ?? row?.direction ?? '').toLowerCase();
  return said.includes('out') || said.includes('mt') ? 'out' : 'in';
};

const useSmsSample = () => {
  const range = useAnalyticsRange();
  return useQuery({
    queryKey: ['analyticsPhoneSms', range.value.from, range.value.to],
    queryFn: () =>
      getSmsLogList({
        page: 1,
        limit: SMS_LIMIT,
        filter_date: { from: range.value.from, to: range.value.to, timezone: range.value.timezone },
      }),
    select: (res: any) => {
      const result = res?.data?.data?.result || {};
      return {
        rows: (Array.isArray(result.rows) ? result.rows : []) as any[],
        total: Number(result.totalItems ?? result.total ?? 0) || 0,
      };
    },
    staleTime: 60 * 1000,
  });
};

/* The fax ledger, a few pages at most. Its server scope is the company's or
   the person's own lines, and it says which. */
const useFaxSample = (enabled: boolean) => {
  const range = useAnalyticsRange();
  return useQuery({
    queryKey: ['analyticsPhoneFax', range.value.from, range.value.to],
    enabled,
    staleTime: 60 * 1000,
    retry: false,
    queryFn: async () => {
      const filters = {
        ...defaultLedgerFilters(),
        from: String(range.value.from).slice(0, 10),
        to: String(range.value.to).slice(0, 10),
      };
      const rows: LedgerRow[] = [];
      let total: number | null = null;
      for (let page = 1; page <= FAX_MAX_PAGES; page += 1) {
        const ledger = readLedger(await getFaxLedger(ledgerBody(filters, page, FAX_PAGE)));
        if (!ledger) throw new Error('fax ledger unreadable');
        total = ledger.total;
        rows.push(...ledger.rows);
        if (ledger.rows.length < FAX_PAGE || (total !== null && rows.length >= total)) break;
      }
      return { rows, total };
    },
  });
};

const PhoneMessagesPage = () => {
  const { isAgent, passes } = useAnalyticsAccess();
  const range = useAnalyticsRange();
  const hasFax = passes('fax');
  const sms = useSmsSample();
  const fax = useFaxSample(hasFax);

  const view = useMemo(() => {
    const rows = sms.data?.rows || [];
    const days = daysIn(range.value.from, range.value.to);
    const perDay = new Map<string, { sent: number; recv: number }>();
    const people = new Map<string, { sms: number; faxOut: number; faxIn: number }>();
    const person = (name: string) => {
      const p = people.get(name) || { sms: 0, faxOut: 0, faxIn: 0 };
      people.set(name, p);
      return p;
    };
    let sent = 0;
    let recv = 0;
    let failed = 0;
    rows.forEach((r) => {
      const dir = smsDirection(r);
      const key = dayOf(r?.messages?.[0]?.metaData?.timestamp);
      const d = perDay.get(key) || { sent: 0, recv: 0 };
      if (dir === 'out') {
        sent += 1;
        d.sent += 1;
        /* Only the sender is known; a received text names no one of ours. */
        person(String(r?.fromName || '').trim() || 'Not named').sms += 1;
      } else {
        recv += 1;
        d.recv += 1;
      }
      perDay.set(key, d);
      const status = String(r?.dlrStatus || '').trim();
      if (status && !SMS_OK.has(status)) failed += 1;
    });
    const faxRows = fax.data?.rows || [];
    const faxFailed = faxRows.filter((f) => f.status === 'failed').length;
    faxRows.forEach((f) => {
      const p = person(f.userName || 'Not named');
      if (f.direction === 'outbound') p.faxOut += 1;
      else p.faxIn += 1;
    });
    return {
      sent,
      recv,
      failed,
      faxCount: fax.data?.total ?? faxRows.length,
      faxFailed,
      chart: days.map((d) => ({ label: dayLabel(d), sent: perDay.get(d)?.sent || 0, recv: perDay.get(d)?.recv || 0 })),
      people: [...people.entries()]
        .map(([name, p]) => ({ name, ...p }))
        .sort((a, b) => b.sms + b.faxOut + b.faxIn - (a.sms + a.faxOut + a.faxIn)),
    };
  }, [sms.data, fax.data, range.value.from, range.value.to]);

  useExportRows(
    isAgent ? 'my-messages-by-day' : 'messages-by-person',
    isAgent ? ['Day', 'SMS sent', 'SMS received'] : ['Person', 'SMS sent', ...(hasFax ? ['Faxes sent', 'Faxes received'] : [])],
    sms.isPending || sms.isError
      ? null
      : isAgent
        ? view.chart.map((d) => [d.label, d.sent, d.recv])
        : view.people.map((p) => [p.name, p.sms, ...(hasFax ? [p.faxOut, p.faxIn] : [])]),
  );

  const smsSampled = (sms.data?.total || 0) > (sms.data?.rows.length || 0);
  const faxSampled = fax.data?.total != null && fax.data.total > fax.data.rows.length;

  return (
    <div className="ab-page">
      <PageHead saveView
        title={isAgent ? 'My messages' : 'Messages & fax'}
        sub="Text messages and faxes sent, received and failed. Internal chat messages are not counted by the platform."
      />
      <FilterBar interval={false} />
      {sms.isPending ? (
        <LoadingNote />
      ) : (
        <>
          <Kpis
            items={[
              { label: 'SMS sent', value: fmtN(view.sent), to: '/analytics/phone/sms' },
              { label: 'SMS received', value: fmtN(view.recv), to: '/analytics/phone/sms' },
              { label: 'SMS failed', value: fmtN(view.failed), tone: view.failed ? 'warn' : '' },
              ...(hasFax
                ? [
                    {
                      label: 'Faxes',
                      value: fax.isPending ? 'Loading' : fax.isError ? 'Not available' : fmtN(view.faxCount),
                      sub: fax.data ? `${fmtN(view.faxFailed)} failed` : undefined,
                      to: '/analytics/phone/fax',
                    },
                  ]
                : []),
            ]}
          />
          {smsSampled || faxSampled ? (
            <p className="ab-small" style={{ margin: 0 }}>
              {smsSampled ? <SampleOf shown={sms.data!.rows.length} total={sms.data!.total} what="text messages" /> : null}{' '}
              {faxSampled ? <SampleOf shown={fax.data!.rows.length} total={fax.data!.total} what="faxes" /> : null}
            </p>
          ) : null}
          {sms.isError ? (
            <EmptyState title="Could not load text messages">Try again in a moment.</EmptyState>
          ) : (
            <div className="ab-cols2">
              <Panel title="SMS by day">
                {view.sent + view.recv === 0 ? (
                  <EmptyState title="No text messages in this range" icon="chat" />
                ) : (
                  <StackBars
                    grouped
                    data={view.chart}
                    keys={[
                      { key: 'sent', label: 'Sent' },
                      { key: 'recv', label: 'Received' },
                    ]}
                    height={200}
                  />
                )}
              </Panel>
              {isAgent ? null : (
                <Panel title="By person" flush>
                  {view.people.length === 0 ? (
                    <EmptyState title="Nothing sent in this range" />
                  ) : (
                    <div className="ab-tw">
                      <table className="ab-table">
                        <thead>
                          <tr>
                            <th>Person</th>
                            <th className="n">SMS sent</th>
                            {hasFax ? <th className="n">Faxes sent</th> : null}
                            {hasFax ? <th className="n">Faxes received</th> : null}
                          </tr>
                        </thead>
                        <tbody>
                          {view.people.map((p) => (
                            <tr key={p.name}>
                              <td>
                                <Who name={p.name} />
                              </td>
                              <td className="n">{fmtN(p.sms)}</td>
                              {hasFax ? <td className="n">{fmtN(p.faxOut)}</td> : null}
                              {hasFax ? <td className="n">{fmtN(p.faxIn)}</td> : null}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Panel>
              )}
            </div>
          )}
          <p className="ab-small ab-muted">
            Every message is in the <Link to="/analytics/phone/sms">SMS log</Link>
            {hasFax ? (
              <>
                {' '}
                and every fax in the <Link to="/analytics/phone/fax">Fax log</Link>
              </>
            ) : null}
            . A text received is not tied to a person, so the table counts texts each person sent.
          </p>
        </>
      )}
    </div>
  );
};

export default PhoneMessagesPage;

