import { useMemo, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import moment from 'moment';
import { Link } from 'react-router-dom';
import { EmptyState, SkelBlock } from '../kit/ui';
import { handleDate } from '@/components/custom/date-dropdown/constant';
import { useAnalyticsRange } from '../kit/range';
import { captainCapabilities, captainReport } from '@/services/api/analytics-api';
import { CAPTAIN_API_BASE, captainFetch } from '@/lib/captain-api';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { getMonitoringLiveCalls, isActiveMonitoringCall } from '@/pages/monitoring/live-call-helpers';
import { type ServerAssistants, aiLiveCalls, captainFigures } from './captain-figures';
import { captainReportQuery, keepFiguresOf, keepTabAnswer, readTabAnswer } from '../speed';

/* What Analytics can read from captain-api today, without a server report.
   captain-api answers in a few shapes ({ data: [...] }, a bare array, an error
   object), so every list goes through `listOf` and a failure reads as "none". */

export const listOf = (json: any): any[] => {
  if (Array.isArray(json)) return json;
  if (Array.isArray(json?.data)) return json.data;
  if (Array.isArray(json?.payload)) return json.payload;
  return [];
};

const getJson = async (path: string): Promise<any> => {
  const res = await captainFetch(`${CAPTAIN_API_BASE}${path}`);
  if (!res.ok) throw new Error(`captain ${path}: ${res.status}`);
  return res.json();
};

/** Never throws: a captain-api that is down reads as "nothing to show". */
const safeList = async (path: string): Promise<{ rows: any[]; ok: boolean; json: any }> => {
  try {
    const json = await getJson(path);
    return { rows: listOf(json), ok: true, json };
  } catch {
    return { rows: [], ok: false, json: null };
  }
};

export interface CaptainAssistant {
  id: string;
  name: string;
  description: string;
  config: Record<string, any>;
  response_guidelines: string[];
  guardrails: string[];
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()).map(String) : []);

export const useCaptainAssistants = () =>
  useQuery({
    queryKey: ['analyticsCaptainAssistants'],
    staleTime: 60 * 1000,
    retry: false,
    queryFn: async () => {
      const [a, s, v] = await Promise.all([safeList('/assistants'), safeList('/settings'), safeList('/voice/channels')]);
      const settings = s.json?.data !== undefined ? s.json.data : s.json;
      const assistants: CaptainAssistant[] = a.rows.map((r: any) => ({
        id: String(r.id),
        name: String(r.name || 'Assistant'),
        description: String(r.description || ''),
        config: r.config && typeof r.config === 'object' ? r.config : {},
        response_guidelines: strings(r.response_guidelines),
        guardrails: strings(r.guardrails),
      }));
      return {
        reachable: a.ok,
        assistants,
        voiceChannels: v.rows,
        defaults: {
          model: settings?.default_model_name ? String(settings.default_model_name) : '',
          enabled: typeof settings?.is_enabled === 'boolean' ? (settings.is_enabled as boolean) : null,
        },
      };
    },
  });

export interface CaptainConversation {
  id: string;
  inbox_id: string | null;
  inbox_name: string;
  visitor: string;
  page_url: string;
  status: string;
  owner: string;
  assistant_id: string | null;
  assistant_name: string;
  last_message: string;
  last_message_at: string | null;
  created_at: string | null;
  source: 'widget' | 'messenger';
}

/** Customer content. Only the owner's pages may call this. */
export const useCaptainConversations = (enabled: boolean) =>
  useQuery({
    queryKey: ['analyticsCaptainConversations'],
    enabled,
    staleTime: 60 * 1000,
    retry: false,
    queryFn: async () => {
      const [w, m] = await Promise.all([safeList('/conversations?assignee=all'), safeList('/messenger-conversations')]);
      const seen = new Set<string>();
      const rows: CaptainConversation[] = [];
      const add = (list: any[], source: 'widget' | 'messenger') =>
        list.forEach((r) => {
          const id = String(r?.id ?? '');
          if (!id) return;
          if (seen.has(id)) {
            /* /conversations has no assistant on its rows; /messenger-conversations
               lists the same conversations WITH assistant_id/assistant_name. */
            const had = rows.find((x) => x.id === id);
            if (had && !had.assistant_id && r?.assistant_id != null) {
              had.assistant_id = String(r.assistant_id);
              had.assistant_name = String(r.assistant_name || '');
            }
            return;
          }
          seen.add(id);
          rows.push({
            id,
            inbox_id: r.inbox_id != null ? String(r.inbox_id) : null,
            inbox_name: String(r.inbox_name || ''),
            visitor: String(r.visitor_name || r.visitor_email || 'Visitor'),
            page_url: String(r.page_url || ''),
            status: String(r.status || 'open'),
            owner: String(r.owner || ''),
            assistant_id: r.assistant_id != null ? String(r.assistant_id) : null,
            assistant_name: String(r.assistant_name || ''),
            last_message: String(r.last_message || ''),
            last_message_at: r.last_message_at || null,
            created_at: r.created_at || r.last_message_at || null,
            source,
          });
        });
      add(w.rows, 'widget');
      add(m.rows, 'messenger');
      return { rows, ok: w.ok || m.ok };
    },
  });

/** Conversations whose start falls inside the range (whole days, local). */
export const inRange = (iso: string | null, from: string, to: string) => {
  if (!iso) return false;
  const t = moment(iso);
  return t.isValid() && !t.isBefore(moment(from).startOf('day')) && !t.isAfter(moment(to).endOf('day'));
};

export interface KnowledgeRow {
  assistantId: string;
  assistantName: string;
  documents: number | null;
  ready: number;
  processing: number;
  failed: number;
  faqs: number | null;
  sampleOnly: boolean;
  /** Names of the documents on the first page (newest first). */
  names: { name: string; status: string }[];
}

const MAX_ASSISTANTS = 20;

const totalOf = (json: any, fallback: number) => {
  const n = Number(json?.meta?.total_count);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

export const useCaptainKnowledge = (assistants: CaptainAssistant[]) =>
  useQuery({
    queryKey: ['analyticsCaptainKnowledge', assistants.map((a) => a.id).join(',')],
    enabled: assistants.length > 0,
    staleTime: 60 * 1000,
    retry: false,
    queryFn: async () => {
      const rows: KnowledgeRow[] = await Promise.all(
        assistants.slice(0, MAX_ASSISTANTS).map(async (a) => {
          const [d, f] = await Promise.all([
            safeList(`/documents?assistant_id=${encodeURIComponent(a.id)}&page=1`),
            safeList(`/faqs?assistant_id=${encodeURIComponent(a.id)}&page=1`),
          ]);
          const count = (s: string) => d.rows.filter((x) => x?.status === s).length;
          return {
            assistantId: a.id,
            assistantName: a.name,
            documents: d.ok ? totalOf(d.json, d.rows.length) : null,
            ready: count('ready'),
            processing: count('processing'),
            failed: count('failed'),
            faqs: f.ok ? totalOf(f.json, f.rows.length) : null,
            sampleOnly: d.ok && totalOf(d.json, d.rows.length) > d.rows.length,
            names: d.rows.map((x) => ({ name: String(x?.name || x?.source_url || 'Document'), status: String(x?.status || '') })),
          };
        }),
      );
      return rows;
    },
  });

export interface ToolRow {
  assistantId: string;
  assistantName: string;
  custom: { id: string; title: string; kind: string; enabled: boolean }[];
  apps: { slug: string; name: string; status: string }[];
  loaded: boolean;
}

export const useCaptainTools = (assistants: CaptainAssistant[]) =>
  useQuery({
    queryKey: ['analyticsCaptainTools', assistants.map((a) => a.id).join(',')],
    enabled: assistants.length > 0,
    staleTime: 60 * 1000,
    retry: false,
    queryFn: async () => {
      const rows: ToolRow[] = await Promise.all(
        assistants.slice(0, MAX_ASSISTANTS).map(async (a) => {
          const [t, c] = await Promise.all([
            safeList(`/custom-tools?assistant_id=${encodeURIComponent(a.id)}`),
            safeList(`/composio/connections?assistant_id=${encodeURIComponent(a.id)}`),
          ]);
          const custom = t.rows
            .filter((x) => !String(x?.slug || '').startsWith('composio_dynamic_') && !(x?.kind === 'widget' && !x?.assistant_id))
            .map((x) => ({
              id: String(x.id),
              title: String(x.title || x.slug || 'Tool'),
              kind: String(x.kind || 'action'),
              enabled: x.enabled !== false,
            }));
          const apps = c.rows.map((x) => ({
            slug: String(x.toolkit_slug || ''),
            name: String(x.toolkit_name || x.toolkit_slug || 'App'),
            status: String(x.status || ''),
          }));
          return { assistantId: a.id, assistantName: a.name, custom, apps, loaded: t.ok || c.ok };
        }),
      );
      return rows;
    },
  });

export type CaptainCapability = 'captain-reports' | 'captain-knowledge' | 'captain-tools' | 'captain-guardrails' | 'captain-copilot' | 'captain-copilot-person';

/**
 * Which Captain reports captain-api itself says it has. Asked of captain-api,
 * not the main API: the reports are counted there, and they arrive with its
 * own server kit. Before that kit is installed the call answers 404 and every
 * report reads as off, so the pages keep their honest fallbacks.
 */
const CAPTAIN_TAB_ANSWER = 'captain-capabilities';

export const useCaptainCapabilities = () => {
  /* A failure is never cached as "no reports": the call is retried, asked again
     when the page is opened or the window regains focus, and while it is still
     being asked the pages show "Loading", not the fallback. (It used to swallow
     the error and keep `{}` for five minutes, so one blip - or the 404 from
     before the server kit was installed - read as "not installed" until the
     tab was reloaded.) A successful answer is kept for five minutes. */
  /* A successful answer is also kept for this browser tab (never a failure),
     so a Captain page asks for its report at once on the next visit instead
     of asking this question first. A new page load still asks captain-api
     again beside the report (the kept answer counts as old), so when
     captain-api is down the page says so, as before. */
  const { data, isFetched, isError, isFetching, refetch } = useQuery({
    queryKey: ['captainReportCapabilities'],
    staleTime: 5 * 60 * 1000,
    retry: 2,
    retryDelay: (attempt) => Math.min(800 * 2 ** attempt, 4000),
    refetchOnMount: (query) => (query.state.status === 'error' ? 'always' : true),
    refetchOnWindowFocus: (query) => query.state.status === 'error',
    queryFn: async () => {
      const map = await captainCapabilities();
      keepTabAnswer(CAPTAIN_TAB_ANSWER, map);
      return map;
    },
    initialData: () => readTabAnswer<Record<string, unknown>>(CAPTAIN_TAB_ANSWER)?.value,
    initialDataUpdatedAt: 0,
  });
  const map = (isError ? null : data) || {};
  return {
    /** True once captain-api answered (now or earlier in this tab), or failed after its retries. */
    ready: (isFetched || data !== undefined) && !(isError && isFetching),
    /** captain-api did not answer the capability question (after retries). */
    failed: isError && !isFetching,
    retry: () => void refetch(),
    has: (key: CaptainCapability) => map[key] === true,
    /** When the server began counting the logged reports (knowledge, tools, Copilot). */
    installedAt: typeof map.installed_at === 'string' ? (map.installed_at as string) : null,
  };
};

/** "Counted since 16 Oct 2026": the logged reports have nothing from before the kit was installed. */
export const sinceLabel = (iso: string | null | undefined) =>
  iso && moment(iso).isValid() ? `Counted since ${moment(iso).format('D MMM YYYY')}` : 'Counted since the report was installed';

export interface CaptainRangeBody {
  from: string;
  to: string;
  tz?: string;
}

/**
 * A Captain report for an explicit range: what the report pages, the Overview
 * card and the dashboards all go through. Keyed on { from, to, tz } (plus any
 * extra the report takes), so a page, the Overview and a board asking for the
 * same day share one answer and one set of numbers.
 */
export const useCaptainRangeReport = <T,>(
  capability: CaptainCapability,
  name: Parameters<typeof captainReport>[0],
  range: CaptainRangeBody,
  { extra = {}, enabled = true }: { extra?: Record<string, unknown>; enabled?: boolean } = {},
) => {
  const caps = useCaptainCapabilities();
  const on = caps.has(capability);
  const body = { from: range.from, to: range.to, tz: range.tz, ...extra };
  const q = useQuery({
    ...captainReportQuery<T>(name, body),
    enabled: on && enabled,
    /* New dates: the last dates' figures stay up (dimmed by the layout) until the new ones arrive. */
    placeholderData: keepFiguresOf((key) => key[1] === name),
  });
  return {
    on,
    ready: caps.ready,
    /** captain-api could not be asked which reports it has; the page shows its fallback with a retry. */
    capsFailed: caps.failed,
    retryCaps: caps.retry,
    installedAt: caps.installedAt,
    /* Only while captain-api says it has the report: an answer asked on this
       tab's kept capability list is not shown once captain-api stops saying so. */
    data: (on ? q.data : undefined) as T | undefined,
    /** Still being asked: the capability question, or the report itself. */
    isPending: !caps.ready || (on && enabled && q.isPending),
    isError: q.isError,
    refetch: () => void q.refetch(),
  };
};

/** The Captain report the server offers, for the range in the page's URL; nothing is read until captain-api says it has it. */
export const useCaptainReport = <T,>(
  capability: CaptainCapability,
  name: Parameters<typeof captainReport>[0],
  extra: Record<string, unknown> = {},
) => {
  const range = useAnalyticsRange();
  const { from, to, ...rest } = extra as { from?: string; to?: string };
  const r = useCaptainRangeReport<T>(
    capability,
    name,
    { from: from || range.body.from, to: to || range.body.to, tz: range.body.tz },
    { extra: rest },
  );
  return {
    ...r,
    /** As before: pending only once the report is switched on (callers check `ready` first). */
    isPending: r.on && r.ready && r.isPending,
    /** The range the figures are for, in words ("Today", "Last 7 Days"), for every tile. */
    rangeLabel: range.label,
  };
};

/**
 * THE Captain figures for a range - chats, calls, solved by AI, handed to a
 * person, leads, hand-over reasons, per day - from captain-api's assistants
 * report, worked out by `captainFigures`. The Captain live tiles, the Overview
 * card and every Dashboards Captain widget read this, so they agree.
 *
 * `state`: 'loading' while captain-api is being asked (never zeros),
 * 'failed' when it did not answer, 'off' when it says the report is not
 * installed, 'ready' with `figures`.
 */
export const useCaptainToday = (range?: CaptainRangeBody, { enabled = true }: { enabled?: boolean } = {}) => {
  const today = handleDate('Today');
  const body = range || { from: today.from, to: today.to, tz: today.timezone };
  const r = useCaptainRangeReport<ServerAssistants>('captain-reports', 'assistants', body, { enabled });
  const figures = useMemo(() => (r.data ? captainFigures(r.data) : null), [r.data]);
  const state: 'loading' | 'failed' | 'off' | 'ready' = !r.ready
    ? 'loading'
    : !r.on
      ? r.capsFailed
        ? 'failed'
        : 'off'
      : r.isPending
        ? 'loading'
        : r.isError || !figures
          ? 'failed'
          : 'ready';
  return { ...r, state, figures, report: r.data };
};

/**
 * AI calls in progress right now, from the live call feed the app already
 * holds open (the same rows the live boards read). The one Captain figure not
 * from the report: it is a right-now count, and 0 is true when nobody is on.
 */
export const useAiCallsNow = () => {
  const { liveCalls, eventLiveCallsData } = useSocketEvents();
  return useMemo(() => aiLiveCalls(getMonitoringLiveCalls(liveCalls, eventLiveCallsData).filter(isActiveMonitoringCall)), [liveCalls, eventLiveCallsData]);
};

export const Loading = () => <SkelBlock />;

/** captain-api did not answer which reports it has: say so, offer a retry, then show what Captain lists. */
export const ReportUnreachable = ({ onRetry }: { onRetry: () => void }) => (
  <div className="cap-unreachable" role="status">
    <span>The Captain report did not answer, so this page shows only what Captain lists.</span>
    <button type="button" className="ab-btn sm" onClick={onRetry}>
      Try again
    </button>
  </div>
);

/** Submissions per kind (lead / form) in the range, read from each list's own total. */
export const useCaptainLeadKinds = (enabled: boolean) => {
  const range = useAnalyticsRange();
  const { from, to } = range.value;
  return useQuery({
    queryKey: ['analyticsCaptainLeadKinds', from, to],
    enabled,
    staleTime: 60 * 1000,
    retry: 1,
    queryFn: async () => {
      const count = async (kind: string) => {
        const json = await getJson(`/template_submissions?kind=${kind}&from_date=${from}&to_date=${to}&page=1`);
        return totalOf(json, listOf(json).length);
      };
      const [lead, form] = await Promise.all([count('lead'), count('form')]);
      return { lead, form };
    },
  });
};

export const ReportMissing = ({ title, children }: { title: string; children?: ReactNode }) => (
  <EmptyState title={title} icon="alert">
    {children} This figure comes from the Captain report on the server, which is not installed yet, so nothing is shown rather than a guess.
  </EmptyState>
);

export const SettingsLink = ({ to, children }: { to: string; children: ReactNode }) => (
  <Link className="ab-btn sm" to={to}>
    {children}
  </Link>
);

export const NoAssistants = () => (
  <EmptyState title="No assistants yet" icon="spark">
    Create an assistant in Captain settings and its figures appear here.
  </EmptyState>
);

export const CaptainDown = () => (
  <EmptyState title="Captain could not be reached" icon="alert">
    The assistant list did not load. Try again in a moment.
  </EmptyState>
);
