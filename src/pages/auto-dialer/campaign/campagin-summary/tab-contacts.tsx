import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { Ic } from '@/components/mcm/icons';
import { downloadCsv } from '@/lib/csv-download';
import { normalizeCallNumber } from '@/lib/call-number';
import {
  CONTACT_CSV_HEAD,
  CONTACT_FILTERS,
  attemptsText,
  contactCsvRow,
  contactFilterCount,
  contactHold,
  contactLastResult,
  contactStatus,
  leadLocalZone,
  splitContactName,
  type CampaignContactRow,
} from '@/lib/campaign-contact-words';
import useDebounce from '@/hooks/use-debounce';
import { usePlatformClock } from '@/hooks/use-platform-clock';
import { timeAgoText } from '@/lib/platform-clock';
import { LEAD_TABS_CONST } from '@/pages/leads/const';
import { fmt, num } from '../campaign-ui';
import { useCampaignLeads } from '../campaign-report-data';

/**
 * Who this campaign is calling, and where each of them has got to.
 *
 * One row per `campaign_numbers` record: the contact, their number, the
 * status the dialer holds them in, how many of their attempts are used, and
 * what happened the last time anyone rang. The words are all in
 * src/lib/campaign-contact-words.ts, which is pure and tested, so the table
 * and the CSV can never say different things about the same contact.
 *
 * The chips are the server's own filters and their counts arrive with the
 * page, so switching one costs a single request and nothing is counted here.
 */

const PAGE_SIZE = 25;

const ContactsTab = ({
  campaignId,
  campaignName,
  maxAttemptsPerRecord,
  leadGroupCount,
  states,
  isRunning,
}: {
  campaignId: string;
  campaignName: string;
  maxAttemptsPerRecord: number;
  leadGroupCount: number;
  states: Record<string, number> | null;
  isRunning: boolean;
}) => {
  const navigate = useNavigate();
  /* Row times are written in the header clock's zone, with how long ago. */
  const { now, timeZone: clockZone } = usePlatformClock(15000);
  const [filterId, setFilterId] = useState('all');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  /* One request when the typing stops, not one per keystroke. */
  const debouncedSearch = useDebounce(search.trim(), 600);

  const filter = CONTACT_FILTERS.find((item) => item.id === filterId) || CONTACT_FILTERS[0];
  const { data, isLoading, isFetching } = useCampaignLeads({
    campaignId,
    filterKey: filter.serverKey,
    page,
    limit: PAGE_SIZE,
    search: debouncedSearch,
  });
  const rows: CampaignContactRow[] = data?.rows || [];
  const total = num(data?.total);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  /* The zone column is worked out from each number, so it is worth knowing
     whether any of them could be read at all before showing a column of
     dashes. */
  const anyZone = useMemo(
    () => rows.some((row) => Boolean(leadLocalZone(row?.contactNumber).iso2)),
    [rows],
  );
  /* The contact's own fields, where the record carries them. Today the lead
     endpoint returns the name and the number and no more - it does not
     project `contactEmail`, though the record stores one - so the email
     column appears only when a row actually has one. When the projection
     grows, the column arrives with it; until then nobody is shown a column
     of dashes. The handover names the one line to add. */
  const anyEmail = useMemo(() => rows.some((row) => Boolean(row?.contactEmail)), [rows]);

  const exportPage = () => {
    downloadCsv(
      `${campaignName || 'campaign'}-contacts-${filter.id}`,
      CONTACT_CSV_HEAD,
      rows.map((row) => contactCsvRow(row, maxAttemptsPerRecord)),
    );
  };

  return (
    <div className="panel-card">
      <div className="pc-head">
        <h3>Contacts</h3>
        <span className="src pc-right">
          {isLoading ? 'loading…' : `${fmt(total)} in this view`}
          {isFetching && !isLoading ? ' · refreshing' : ''}
        </span>
      </div>

      <div
        className="pc-body"
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 6,
          alignItems: 'center',
          paddingBottom: 0,
        }}
      >
        {CONTACT_FILTERS.map((item) => {
          const count = contactFilterCount(item.id, states);
          return (
            <button
              key={item.id}
              type="button"
              className={`fchip${filterId === item.id ? ' on' : ''}`}
              title={item.hint}
              onClick={() => {
                setFilterId(item.id);
                setPage(1);
              }}
            >
              {item.label}
              {count === null ? null : <span className="num"> {fmt(count)}</span>}
            </button>
          );
        })}

        <span style={{ flex: 1 }} />

        <div className="cmp-search" style={{ minWidth: 190 }}>
          <Ic n="search" />
          <input
            placeholder="Search name or number"
            aria-label="Search contacts"
            value={search}
            maxLength={50}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
          />
        </div>
        <button
          type="button"
          className="btn ghost sm"
          disabled={!rows.length}
          onClick={exportPage}
          title="Save what is on screen as a spreadsheet, with the filter you have chosen"
        >
          <Ic n="dl" size={13} />
          Export
        </button>
        {leadGroupCount ? (
          <button
            type="button"
            className="btn ghost sm"
            onClick={() =>
              navigate('/campaign/leads', {
                state: { defaultTab: LEAD_TABS_CONST.LEAD_GROUP_LIST },
              })
            }
            title="The lead groups this campaign was built from"
          >
            <Ic n="users" size={13} />
            Lead groups
          </button>
        ) : null}
      </div>

      {rows.length ? (
        <div className="tbl-wrap" style={{ maxHeight: 520, overflowY: 'auto' }}>
          <table>
            <thead>
              <tr>
                <th style={{ minWidth: 120 }}>First name</th>
                <th style={{ minWidth: 120 }}>Last name</th>
                <th style={{ width: 160 }}>Phone</th>
                {anyEmail ? <th style={{ minWidth: 150 }}>Email</th> : null}
                {anyZone ? <th style={{ width: 150 }}>Time zone</th> : null}
                <th style={{ width: 140 }}>Status</th>
                <th style={{ width: 80 }}>Attempts</th>
                <th style={{ minWidth: 190 }}>Last result</th>
                <th style={{ width: 130 }}>Last call</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => {
                const [first, last] = splitContactName(row?.contactName);
                const status = contactStatus(row);
                const zone = leadLocalZone(row?.contactNumber);
                /* Which gate is holding this lead, and until when - the
                   dialer already records both; nothing showed them. */
                const hold = contactHold(row, new Date(now));
                const holdUntil = hold?.until
                  ? new Intl.DateTimeFormat(undefined, {
                      timeZone: clockZone || undefined,
                      day: 'numeric',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    }).format(hold.until)
                  : '';
                return (
                  <tr key={`${row?.contactNumber || 'row'}-${index}`}>
                    <td>
                      <strong>{first || 'Unknown'}</strong>
                    </td>
                    <td>{last || <span style={{ color: 'var(--ink-4)' }}>—</span>}</td>
                    <td className="num">{normalizeCallNumber(row?.contactNumber) || '—'}</td>
                    {anyEmail ? (
                      <td style={{ color: 'var(--ink-3)' }}>
                        {row?.contactEmail || <span style={{ color: 'var(--ink-4)' }}>—</span>}
                      </td>
                    ) : null}
                    {anyZone ? (
                      <td style={{ color: 'var(--ink-3)' }}>
                        {zone.zone || zone.iso2 || <span style={{ color: 'var(--ink-4)' }}>—</span>}
                      </td>
                    ) : null}
                    <td>
                      <span className={`tag ${status.tone}`}>{status.label}</span>
                      {hold ? (
                        <div style={{ fontSize: 11.5, color: 'var(--ink-3)', marginTop: 2, maxWidth: 260 }}>
                          Held: {hold.reason}
                          {holdUntil ? ` · until ${holdUntil}` : ''}
                        </div>
                      ) : null}
                    </td>
                    <td className="num">
                      {attemptsText(row?.totalCallAttempts, maxAttemptsPerRecord)}
                    </td>
                    <td style={{ color: 'var(--ink-3)' }}>
                      {contactLastResult(row)}
                      {row?.disposition?.disposition &&
                      row.disposition.disposition !== 'No Disposition' ? (
                        <div style={{ fontSize: 11.5 }}>
                          agent coded it &ldquo;{row.disposition.disposition}&rdquo;
                        </div>
                      ) : null}
                    </td>
                    <td className="num" style={{ color: 'var(--ink-3)' }}>
                      {row?.callEndTime
                        ? timeAgoText(row.callEndTime, now, clockZone)
                        : row?.createdAt
                          ? timeAgoText(row.createdAt, now, clockZone)
                          : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty">
          <Ic n="users" />
          <b>{isLoading ? 'Loading contacts…' : 'No contacts in this view'}</b>
          <p>
            {search.trim()
              ? 'Nothing matches that name or number. Clear the search to see the whole list.'
              : filterId === 'all'
                ? 'This campaign has no contacts yet. Edit it and point it at a lead group.'
                : 'Try another filter — every contact on the campaign is under All.'}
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
          Attempts count this contact&rsquo;s own tries against the campaign&rsquo;s limit
          {maxAttemptsPerRecord > 0 ? ` of ${maxAttemptsPerRecord}` : ''}.
          {anyZone
            ? ' The time zone is worked out from the number itself — nothing on a contact records where they are.'
            : ''}
          {isRunning ? ' These counts move as the campaign dials.' : ''}
        </span>
      </div>
    </div>
  );
};

export default ContactsTab;
