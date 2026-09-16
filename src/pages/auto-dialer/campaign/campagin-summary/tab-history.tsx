import { Ic } from '@/components/mcm/icons';
import { usePlatformClock } from '@/hooks/use-platform-clock';
import { dayTimeText } from '@/lib/platform-clock';
import { campaignRecordHistory, historyActor } from '@/lib/campaign-history';
import type { CampaignHistoryEntry } from '@/lib/campaign-history';
import { useQuery } from '@tanstack/react-query';
import { getCampaignChangeHistory } from '@/services/api';
import type { CampaignPauseNotice } from '@/lib/campaign-pause-notice';
import { CampaignDailyTable, CampaignWindowSummary } from '../campaign-report-panels';
import type { CampaignHistory } from '../campaign-report-data';

/**
 * What has happened to this campaign, and what it did.
 *
 * Two halves, because the platform records the two halves very differently.
 *
 *   THE RECORD. Two timestamps and two names: who made the campaign and who
 *   last wrote to it, plus the state it stands in. That really is everything
 *   the platform keeps. There is no change log — `campaign_event_logs` is a
 *   list of the agents currently joined to a campaign, not a history of it,
 *   and nothing writes a row when a campaign is started, paused or finished.
 *   Rather than dress four facts up as a timeline of twenty, this says the
 *   four and says plainly what is missing. See src/lib/campaign-history.ts.
 *
 *   THE RUN. Every call the campaign placed IS recorded, one row per call in
 *   the campaign call log, and the compliance report returns it day by day.
 *   That table is the campaign's real history and it is the bulk of this tab.
 */

const HistoryTab = ({
  campaign,
  pauseNotice,
  history,
  isHistoryLoading,
  abandonCap,
  timezone,
  readAt,
}: {
  campaign: any;
  pauseNotice: CampaignPauseNotice | null;
  history?: CampaignHistory | null;
  isHistoryLoading: boolean;
  abandonCap: number;
  timezone: string;
  /** When the call log was last read. */
  readAt?: number;
}) => {
  /* The record's own standing state, plus every saved change the server wrote
     down (who, when, which fields) - so this tab answers "who altered this and
     when" instead of only showing the present. */
  const { data: changeRows = [] } = useQuery({
    queryKey: ['campaignChangeHistory', String(campaign?._id || '')],
    queryFn: () => getCampaignChangeHistory({ campaignId: String(campaign?._id || '') }),
    select: (res: any) => (Array.isArray(res?.data?.data?.result) ? res.data.data.result : []),
    enabled: Boolean(campaign?._id),
    staleTime: 30 * 1000,
  });
  const changeEntries: CampaignHistoryEntry[] = (changeRows as any[]).map((row, index) => ({
    key: `change-${index}-${row?.at || ''}`,
    when: row?.at ? new Date(row.at).toISOString() : '',
    who: String(row?.who || ''),
    what: `Settings changed (${(row?.changes || []).length} field${(row?.changes || []).length === 1 ? '' : 's'})`,
    detail: (row?.changes || [])
      .slice(0, 6)
      .map((c: any) => `${c.field}: ${c.from || '—'} → ${c.to || '—'}`)
      .join(' · ') + ((row?.changes || []).length > 6 ? ' · …' : ''),
    tone: 'neu',
  }));
  const entries = [...changeEntries, ...campaignRecordHistory(campaign, pauseNotice)];
  const { timeZone: clockZone, short: clockShort } = usePlatformClock(15000);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="panel-card">
        <div className="pc-head">
          <h3>The record</h3>
          <span className="src pc-right">
            {campaign?.name || ''} · times in {clockShort}
          </span>
        </div>
        {entries.length ? (
          <div className="tbl-wrap">
            <table>
              <thead>
                <tr>
                  <th style={{ width: 150 }}>When</th>
                  <th style={{ width: 170 }}>Who</th>
                  <th style={{ width: 220 }}>What</th>
                  <th style={{ minWidth: 260 }}>Detail</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => (
                  <tr key={entry.key}>
                    <td className="num" style={{ color: 'var(--ink-3)' }}>
                      {entry.when ? (
                        dayTimeText(entry.when, clockZone, { withYear: true })
                      ) : (
                        <span
                          style={{ color: 'var(--ink-4)' }}
                          title="The platform does not record a time for this"
                        >
                          not recorded
                        </span>
                      )}
                    </td>
                    <td>
                      {entry.who ? (
                        <strong>{entry.who}</strong>
                      ) : (
                        <span
                          style={{ color: 'var(--ink-4)' }}
                          title="Nothing on the record names a person for this, so it is shown as the system rather than guessed"
                        >
                          {historyActor(entry.who)}
                        </span>
                      )}
                    </td>
                    <td>
                      <span className={`tag ${entry.tone}`}>{entry.what}</span>
                    </td>
                    <td style={{ color: 'var(--ink-3)' }}>{entry.detail || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty">
            <Ic n="book" />
            <b>Nothing recorded about this campaign yet</b>
            <p>
              The record carries no timestamps, which normally means it has only just been made.
            </p>
          </div>
        )}
        <div className="pc-foot">
          The platform keeps the latest version of a campaign and two stamps — made and last
          written. It does not keep a log of starts, pauses and edits, so nothing above is a
          reconstruction: each line is a fact the record itself carries, and where there is no time
          or no person, it says so.
        </div>
      </div>

      {/* The campaign's real history: what it did, day by day. */}
      <CampaignWindowSummary
        history={history}
        isLoading={isHistoryLoading}
        cap={abandonCap}
        readAt={readAt}
      />
      <CampaignDailyTable history={history} cap={abandonCap} />

      <div className="panel-card">
        <div className="pc-head">
          <h3>What the run covers</h3>
        </div>
        <div className="pc-foot">
          The days above are this campaign&rsquo;s own run, counted in {timezone}: every call it
          placed, grouped by the day it was placed on, straight from the campaign call log. Up to 93
          days.
        </div>
      </div>
    </div>
  );
};

export default HistoryTab;
