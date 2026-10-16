import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import moment from 'moment';
import { Link } from 'react-router-dom';
import { EmptyState } from '../kit/ui';
import { useAnalyticsCapabilities } from '../capabilities';
import { useAnalyticsRange } from '../kit/range';
import { captainReport } from '@/services/api/analytics-api';
import { CAPTAIN_API_BASE, captainFetch } from '@/lib/captain-api';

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
          if (!id || seen.has(id)) return;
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

/** The Captain report the server will offer; nothing is read until the capability is on. */
export const useCaptainReport = <T,>(capability: string, name: Parameters<typeof captainReport>[0]) => {
  const caps = useAnalyticsCapabilities();
  const range = useAnalyticsRange();
  const on = caps.has(capability);
  const body = { ...range.body, interval: range.interval };
  const q = useQuery({
    queryKey: ['analyticsCaptainReport', name, body],
    enabled: on,
    staleTime: 60 * 1000,
    retry: false,
    queryFn: async () => {
      const json = await captainReport(name, body);
      return (json?.data ?? json) as T;
    },
  });
  return { on, ready: caps.ready, data: q.data as T | undefined, isPending: on && q.isPending, isError: q.isError };
};

export const Loading = () => <div className="ab-empty-note">Loading…</div>;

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
