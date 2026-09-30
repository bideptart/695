import { useState } from 'react';
import moment from 'moment';

import { Ic } from '@/components/mcm/icons';
import { usePlatformClock } from '@/hooks/use-platform-clock';
import { agoWords, dayTimeText } from '@/lib/platform-clock';
import { downloadCsv } from '@/lib/csv-download';
import { normalizeCallNumber } from '@/lib/call-number';
import {
  attemptDetail,
  attemptResult,
  attemptAgentName,
  spokenLength,
} from '@/lib/campaign-outcome-words';
import { fmt, num } from '../campaign-ui';
import { useCampaignAttempts, type CampaignHistory } from '../campaign-report-data';

/**
 * Every call this campaign has placed, newest first.
 *
 * A row is one dial attempt out of `campaign_call_logs`: when it went, who it
 * went to, the number, how it ended in our own words, and the one sentence
 * that says what that means — who took it, how long they talked, which try of
 * how many it was, or the word the carrier refused it with.
 *
 * HOW IT IS PAGED, honestly. No endpoint returns this campaign's calls as a
 * list: the rows can only be asked for by switch call id. So a page here is a
 * page of CONTACTS (newest activity first) and every call those contacts
 * made. The campaign's own total comes from the compliance report, which does
 * count every row. See useCampaignAttempts and the handover.
 */

const PAGE_SIZE = 25;

const ATTEMPT_CSV_HEAD = [
  'Time',
  'Contact',
  'Number',
  'Result',
  'Detail',
  'Agent',
  'Talk time (seconds)',
  'Outgoing number',
  'Call id',
];

const AttemptsTab = ({
  campaignId,
  campaignName,
  queueName,
  maxAttemptsPerRecord,
  history,
  isRunning,
}: {
  campaignId: string;
  campaignName: string;
  queueName: string;
  maxAttemptsPerRecord: number;
  history?: CampaignHistory | null;
  isRunning: boolean;
}) => {
  const [page, setPage] = useState(1);
  /* Row times in the header clock's zone, each with how long ago. */
  const { now, timeZone: clockZone, short: clockShort } = usePlatformClock(15000);
  const { data, isLoading, isFetching } = useCampaignAttempts({
    campaignId,
    page,
    limit: PAGE_SIZE,
    refreshEverySeconds: isRunning ? 30 : 0,
  });
  const rows = data?.rows || [];
  const contactsDialled = num(data?.contactsDialled);
  const pages = Math.max(1, Math.ceil(contactsDialled / PAGE_SIZE));
  /* The campaign's own count of calls placed, from the report that reads
     every row in the log rather than from this page. */
  const recorded = num(history?.totals?.calls);

  const exportPage = () => {
    downloadCsv(
      `${campaignName || 'campaign'}-attempts-page-${page}`,
      ATTEMPT_CSV_HEAD,
      rows.map((row) => [
        row?.time ? moment(row.time).format('YYYY-MM-DD HH:mm:ss') : '',
        row.contactName || '',
        normalizeCallNumber(row?.phone) || '',
        attemptResult(row).label,
        attemptDetail(row, {
          queueName,
          attempt: row.attempt,
          maxAttempts: maxAttemptsPerRecord,
        }),
        attemptAgentName(row),
        num(row?.billsec),
        String(row?.didNumber || ''),
        row.key,
      ]),
    );
  };

  return (
    <div className="panel-card">
      <div className="pc-head">
        <h3>Attempts</h3>
        <span className="src pc-right">
          {isLoading
            ? 'loading…'
            : `${fmt(recorded || rows.length)} attempt${(recorded || rows.length) === 1 ? '' : 's'} recorded`}
          {isFetching && !isLoading ? ' · refreshing' : ''}
        </span>
      </div>

      <div
        className="pc-body"
        style={{ display: 'flex', gap: 8, alignItems: 'center', paddingBottom: 0 }}
      >
        <span className="src">
          {fmt(contactsDialled)} contact{contactsDialled === 1 ? ' has' : 's have'} been dialled at
          least once. This page shows every call placed to{' '}
          {fmt(rows.length ? data?.contactsOnPage : 0)} of them, most recently dialled first.
        </span>
        <span style={{ flex: 1 }} />
        <button
          type="button"
          className="btn ghost sm"
          disabled={!rows.length}
          onClick={exportPage}
          title="Save the attempts on this page as a spreadsheet"
        >
          <Ic n="dl" size={13} />
          Export
        </button>
      </div>

      {rows.length ? (
        <div className="tbl-wrap" style={{ maxHeight: 520, overflowY: 'auto' }}>
          <table>
            <thead>
              <tr>
                <th style={{ width: 130 }}>Time ({clockShort})</th>
                <th style={{ minWidth: 150 }}>Contact</th>
                <th style={{ width: 160 }}>Number</th>
                <th style={{ width: 160 }}>Result</th>
                <th style={{ minWidth: 260 }}>Detail</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const result = attemptResult(row);
                const talk = num(row?.billsec);
                return (
                  <tr key={row.key}>
                    <td className="num" style={{ color: 'var(--ink-3)' }}>
                      {row?.time ? (
                        <>
                          {dayTimeText(row.time, clockZone, { withSeconds: true })}
                          <div style={{ fontSize: 11, color: 'var(--ink-4)' }}>
                            {agoWords(row.time, now)}
                          </div>
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>
                      <strong>{row.contactName || 'Unknown'}</strong>
                    </td>
                    <td className="num">
                      {/* The switch logs the number as it left for the
                          carrier, routing prefix and all. */}
                      {normalizeCallNumber(row?.phone) || '—'}
                    </td>
                    <td>
                      <span className={`tag ${result.tone}`}>{result.label}</span>
                      {talk > 0 ? (
                        <span className="num" style={{ marginLeft: 6, color: 'var(--ink-3)' }}>
                          {spokenLength(talk)}
                        </span>
                      ) : null}
                    </td>
                    <td style={{ color: 'var(--ink-3)' }}>
                      {attemptDetail(row, {
                        queueName,
                        attempt: row.attempt,
                        maxAttempts: maxAttemptsPerRecord,
                      }) || '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty">
          <Ic n="phone" />
          <b>{isLoading ? 'Loading attempts…' : 'No calls placed yet'}</b>
          <p>
            Every call this campaign places is written to its call log. The moment the first one
            goes out it appears here, with how it ended and why.
          </p>
        </div>
      )}

      <div className="pc-foot">
        {pages > 1 ? (
          <>
            <button
              type="button"
              className="fchip"
              disabled={page <= 1}
              onClick={() => setPage((current) => Math.max(1, current - 1))}
            >
              Previous
            </button>
            <span className="src">
              Page {page} of {pages}
            </span>
            <button
              type="button"
              className="fchip"
              disabled={page >= pages}
              onClick={() => setPage((current) => Math.min(pages, current + 1))}
            >
              Next
            </button>
          </>
        ) : null}
        <span className="pc-right src">
          A contact the dialer skipped — on the do-not-call list, outside its country&rsquo;s
          calling hours — never became a call, so it is not here; the contact&rsquo;s own row on
          Contacts says so instead.
        </span>
      </div>
    </div>
  );
};

export default AttemptsTab;
