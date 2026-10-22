import { useQuery } from '@tanstack/react-query';
import { inboxApiConfigured } from '@/services/api/inbox-axios';
import {
  filterInboxApiConversations,
  getInboxApiInboxes,
  type InboxApiConversation,
  type InboxApiFilterCondition,
  type InboxApiInbox,
} from '@/services/api/inbox-api';
import { inboxConversationsReport, resultOf } from '@/services/api/analytics-api';
import { useUser } from '@/hooks/use-user';
import { useAnalyticsCapabilities } from '../capabilities';
import { useAnalyticsAccess } from '../access';
import { useAnalyticsRange } from '../kit/range';

/**
 * Where the Digital channels page gets its numbers.
 *
 * With the server report installed (`inbox-report`) one call answers
 * everything, for the whole range, including resolution time and CSAT.
 *
 * Without it the page counts with inbox-api's own filter: the server returns
 * the true number of matches for any filter, so conversations per inbox, per
 * status and per day are exact. Two things cannot be exact: first reply time
 * and CSAT are only on the conversation rows, which come 25 to a page, so
 * they are averaged over the latest rows and the page says how many. There is
 * no resolved-at on a conversation at all, so resolution time is not shown.
 */

export interface DigitalInboxRow {
  id: string;
  name: string;
  channel: string;
  total: number;
  resolved: number;
  open: number;
  firstReplyAvgS: number | null;
  csatAvg: number | null;
}

export interface DigitalDay {
  day: string;
  resolved: number;
  open: number;
}

export interface DigitalData {
  source: 'report' | 'inbox';
  total: number;
  resolved: number;
  open: number;
  firstReplyAvgS: number | null;
  resolutionAvgS: number | null;
  csatAvg: number | null;
  inboxes: DigitalInboxRow[];
  days: DigitalDay[];
  /** How many conversations the first reply / CSAT averages were read from. */
  rowsRead: number;
  rowsOfTotal: number;
  /** True when the per-day chart was left out because the range is too long to count day by day. */
  daysSkipped: boolean;
  byAgent: { user_uuid: string; conversations: number; resolved: number; first_reply_avg_s: number | null; csat_avg: number | null }[];
}

const CHANNEL_LABEL: Record<string, string> = {
  'Channel::WebWidget': 'Website chat',
  'Channel::Email': 'Email',
  'Channel::Api': 'API',
  'Channel::Whatsapp': 'WhatsApp',
  'Channel::WhatsappInfobip': 'WhatsApp',
  'Channel::FacebookPage': 'Facebook',
  'Channel::Instagram': 'Instagram',
  'Channel::Telegram': 'Telegram',
  'Channel::Sms': 'SMS',
  'Channel::TwilioSms': 'SMS',
  'Channel::RcsInfobip': 'RCS',
};

export const channelLabel = (inbox: Pick<InboxApiInbox, 'channel_type'> & { channel?: any }) =>
  inbox.channel_type === 'Channel::TwilioSms' && inbox.channel?.medium === 'whatsapp'
    ? 'WhatsApp'
    : CHANNEL_LABEL[inbox.channel_type] || 'Other';

const MAX_ROW_PAGES = 8;
const MAX_DAYS_COUNTED = 14;

const shiftDay = (ymd: string, by: number) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + by);
  return d.toISOString().slice(0, 10);
};

const daysBetween = (from: string, to: string) => {
  const out: string[] = [];
  for (let d = from; d <= to && out.length < 400; d = shiftDay(d, 1)) out.push(d);
  return out;
};

/** The server compares dates only, strictly, so a day is "after the day before, before the day after". */
export const created = (from: string, to: string): InboxApiFilterCondition[] => [
  { attribute_key: 'created_at', filter_operator: 'is_greater_than', values: [shiftDay(from, -1)], query_operator: 'AND' },
  { attribute_key: 'created_at', filter_operator: 'is_less_than', values: [shiftDay(to, 1)] },
];

/** Joins conditions with AND (the server wants the operator on every condition but the last). */
export const all = (...parts: (InboxApiFilterCondition | InboxApiFilterCondition[])[]): InboxApiFilterCondition[] => {
  const flat = parts.flat().map((c) => ({ ...c, query_operator: undefined }));
  return flat.map((c, i) => (i < flat.length - 1 ? { ...c, query_operator: 'AND' as const } : c));
};

export const eq = (key: string, value: string | number): InboxApiFilterCondition => ({
  attribute_key: key,
  filter_operator: 'equal_to',
  values: [value],
});

const avg = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);

export const useDigitalData = () => {
  const range = useAnalyticsRange('7d');
  const caps = useAnalyticsCapabilities();
  const { reach } = useAnalyticsAccess();
  const { user } = useUser();
  const me = user?.user_info?.uuid as string | undefined;
  const useReport = caps.has('inbox-report');
  const { from, to } = range.value;
  const ownOnly = reach === 'self';

  /* Without the report, the figures are read straight from inbox-api; a build
     with no inbox-api address would send those requests to the portal itself. */
  const unconfigured = !useReport && !inboxApiConfigured();
  const query = useQuery<DigitalData>({
    queryKey: ['analyticsDigital', useReport, from, to, range.value.timezone, ownOnly ? me : 'all'],
    enabled: caps.ready && !unconfigured && (!ownOnly || useReport || !!me),
    staleTime: 60 * 1000,
    retry: false,
    queryFn: async () => {
      if (useReport) {
        const r: any = resultOf(await inboxConversationsReport({ ...range.body }));
        const t = r?.totals || {};
        return {
          source: 'report',
          total: Number(t.new) || 0,
          resolved: Number(t.resolved) || 0,
          open: Number(t.open) || 0,
          firstReplyAvgS: t.first_reply_avg_s ?? null,
          resolutionAvgS: t.resolution_avg_s ?? null,
          csatAvg: t.csat_avg ?? null,
          inboxes: (r?.by_inbox || []).map((b: any) => ({
            id: String(b.inbox_id ?? b.name),
            name: b.name,
            channel: b.channel || 'Other',
            total: Number(b.new) || 0,
            resolved: Number(b.resolved) || 0,
            open: Number(b.open) || 0,
            firstReplyAvgS: b.first_reply_avg_s ?? null,
            csatAvg: b.csat_avg ?? null,
          })),
          days: (r?.by_day || []).map((d: any) => ({ day: d.day, resolved: Number(d.resolved) || 0, open: Number(d.open) || 0 })),
          rowsRead: 0,
          rowsOfTotal: 0,
          daysSkipped: false,
          byAgent: r?.by_agent || [],
        } as DigitalData;
      }

      const mine = ownOnly && me ? [eq('assignee_id', me)] : [];
      const count = async (...conds: (InboxApiFilterCondition | InboxApiFilterCondition[])[]) => {
        const res = await filterInboxApiConversations(all(...conds));
        return Number(res.data?.meta?.all_count) || 0;
      };
      const inRange = created(from, to);

      const inboxList = ((await getInboxApiInboxes()).data?.data || []) as InboxApiInbox[];
      const [total, resolved] = await Promise.all([
        count(inRange, mine),
        count(inRange, mine, eq('status', 'resolved')),
      ]);

      const perInbox = await Promise.all(
        inboxList.map(async (inbox) => {
          const [t, r] = await Promise.all([
            count(inRange, mine, eq('inbox_id', inbox.id)),
            count(inRange, mine, eq('inbox_id', inbox.id), eq('status', 'resolved')),
          ]);
          return { inbox, t, r };
        }),
      );

      /* First reply and CSAT sit on the rows. Read the latest pages for the range. */
      const rows: InboxApiConversation[] = [];
      for (let page = 1; page <= MAX_ROW_PAGES && rows.length < total; page += 1) {
        const res = await filterInboxApiConversations(all(inRange, mine), page);
        const batch = res.data?.data || [];
        rows.push(...batch);
        if (batch.length < 25) break;
      }
      const replyOf = (c: InboxApiConversation) => {
        const first = c.first_reply_created_at ? Date.parse(String(c.first_reply_created_at)) : NaN;
        const made = Date.parse(c.created_at);
        return Number.isFinite(first) && Number.isFinite(made) && first >= made ? (first - made) / 1000 : null;
      };
      const stats = (list: InboxApiConversation[]) => ({
        reply: avg(list.map(replyOf).filter((v): v is number => v !== null)),
        csat: avg(list.map((c) => Number(c.csat_rating)).filter((v) => Number.isFinite(v) && v > 0)),
      });

      const dayList = daysBetween(from, to);
      const daysSkipped = dayList.length > MAX_DAYS_COUNTED;
      const days: DigitalDay[] =
        dayList.length >= 2 && !daysSkipped
          ? await Promise.all(
              dayList.map(async (day) => {
                const one = created(day, day);
                const [t, r] = await Promise.all([count(one, mine), count(one, mine, eq('status', 'resolved'))]);
                return { day, resolved: r, open: Math.max(0, t - r) };
              }),
            )
          : [];

      const overall = stats(rows);
      return {
        source: 'inbox',
        total,
        resolved,
        open: Math.max(0, total - resolved),
        firstReplyAvgS: overall.reply,
        resolutionAvgS: null,
        csatAvg: overall.csat,
        inboxes: perInbox
          .map(({ inbox, t, r }) => {
            const s = stats(rows.filter((c) => c.inbox_id === inbox.id));
            return {
              id: String(inbox.id),
              name: inbox.name,
              channel: channelLabel(inbox as any),
              total: t,
              resolved: r,
              open: Math.max(0, t - r),
              firstReplyAvgS: s.reply,
              csatAvg: s.csat,
            };
          })
          .filter((row) => row.total > 0)
          .sort((a, b) => b.total - a.total),
        days,
        rowsRead: rows.length,
        rowsOfTotal: total,
        daysSkipped,
        byAgent: [],
      } as DigitalData;
    },
  });

  return { range, query, useReport, ownOnly, ready: caps.ready, unconfigured: caps.ready && unconfigured };
};
