import type { QueryClient } from '@tanstack/react-query';
import { handleDate } from '@/components/custom/date-dropdown/constant';
import {
  callsCostReport,
  callsQualityReport,
  callsSummaryReport,
  callsUsersReport,
  meetingsReport,
  type RangeBody,
} from '@/services/api/analytics-api';
import { PAGE_LOADERS } from './page-loaders';
import { prefetchLiveSources } from './phone/live-sources';
import { costSmsQuery } from './phone/cost-sources';
import { captainReportQuery, serverReportQuery } from './speed';

/*
 * Getting a page ready before it is opened.
 *
 *  - Once the area is open and the browser is idle, the code of the pages in
 *    the open product (and Overview, Dashboards, Library) is fetched, one
 *    chunk at a time, so a click does not wait for it. Nothing is fetched on a
 *    data-saver or 2G connection, or while the tab is hidden.
 *  - Pointing at (or tabbing to) a menu link fetches that page's code and,
 *    where the page has one main question, asks it: the same request and cache
 *    entry the page itself uses, so the page opens on figures. A report is
 *    asked for only when this tab already knows the server has it.
 */

const loaded = new Set<string>();

/** The page's code, fetched once. */
export const loadPageCode = (id: string) => {
  const load = PAGE_LOADERS[id];
  if (!load || loaded.has(id)) return Promise.resolve();
  loaded.add(id);
  return load().then(
    () => undefined,
    () => {
      loaded.delete(id);
    },
  );
};

/* A sidebar link opens its page with no dates in the address: today, by the hour. */
const todayBody = (): RangeBody => {
  const v = handleDate('Today');
  return { from: v.from, to: v.to, tz: v.timezone, interval: 'hour' };
};

const REPORT_OF: Record<string, [string, (body: RangeBody) => Promise<any>]> = {
  'phone-calls': ['calls-summary', callsSummaryReport],
  'phone-quality': ['calls-quality', callsQualityReport],
  'phone-cost': ['calls-cost', callsCostReport],
  'phone-people': ['calls-users', callsUsersReport],
  'phone-meetings': ['meetings-report', meetingsReport],
};

/* Captain pages read one captain-api report each, for the dates in the address (today from the menu). */
const CAPTAIN_OF: Record<string, [string, 'assistants' | 'chat' | 'knowledge' | 'tools']> = {
  'ai-assistants': ['captain-reports', 'assistants'],
  'ai-voice': ['captain-reports', 'assistants'],
  'ai-leads': ['captain-reports', 'assistants'],
  'ai-chat': ['captain-reports', 'chat'],
  'ai-knowledge': ['captain-knowledge', 'knowledge'],
  'ai-tools': ['captain-tools', 'tools'],
};

/** The page's main question, asked ahead (a no-op for pages without one). */
const prefetchMainQuery = (id: string, client: QueryClient) => {
  /* People reads the same people list and departments as Calls & presence. */
  if (id === 'phone-live' || id === 'people') {
    prefetchLiveSources(client);
    return;
  }
  const captain = CAPTAIN_OF[id];
  if (captain) {
    const caps = client.getQueryData<Record<string, unknown>>(['captainReportCapabilities']);
    if (caps?.[captain[0]] !== true) return;
    const v = handleDate('Today');
    void client.prefetchQuery(captainReportQuery(captain[1], { from: v.from, to: v.to, tz: v.timezone }));
    return;
  }
  const report = REPORT_OF[id];
  if (!report) return;
  const caps = client.getQueryData<Record<string, boolean>>(['analyticsCapabilities']);
  if (caps?.[report[0]] !== true) return;
  void client.prefetchQuery(serverReportQuery(report[0], report[1], todayBody()));
  /* Usage & cost also counts text charges from the SMS log, asked beside its report. */
  if (id === 'phone-cost') void client.prefetchQuery(costSmsQuery(handleDate('Today')));
};

/** Pointer over, or focus on, a menu link. */
export const warmPage = (id: string, client: QueryClient) => {
  void loadPageCode(id);
  prefetchMainQuery(id, client);
};

/* Heavy pages that embed older screens: fetched on hover only, never in the background. */
const HOVER_ONLY = new Set(['phone-history']);

const slowLine = () => {
  const c = (navigator as any)?.connection;
  return Boolean(c?.saveData) || /(^|-)2g$/.test(String(c?.effectiveType || ''));
};

const whenIdle = (fn: () => void) => {
  const w = window as any;
  if (typeof w.requestIdleCallback === 'function') {
    const id = w.requestIdleCallback(fn, { timeout: 4000 });
    return () => w.cancelIdleCallback?.(id);
  }
  const id = window.setTimeout(fn, 500);
  return () => window.clearTimeout(id);
};

/** Fetches the code of these pages, one at a time, when the browser is idle. Returns a stop function. */
export const preloadPagesWhenIdle = (ids: string[]) => {
  if (typeof window === 'undefined' || slowLine()) return () => undefined;
  const queue = ids.filter((id) => !HOVER_ONLY.has(id) && !loaded.has(id) && PAGE_LOADERS[id]);
  let stopped = false;
  let cancel: () => void = () => undefined;
  const next = () => {
    if (stopped || !queue.length) return;
    if (document.visibilityState === 'hidden') {
      cancel = (() => {
        const t = window.setTimeout(next, 2000);
        return () => window.clearTimeout(t);
      })();
      return;
    }
    const id = queue.shift()!;
    void loadPageCode(id).then(() => {
      if (!stopped) cancel = whenIdle(next);
    });
  };
  /* Not before the open page has drawn and asked for its own figures. */
  const start = window.setTimeout(() => {
    cancel = whenIdle(next);
  }, 1500);
  return () => {
    stopped = true;
    window.clearTimeout(start);
    cancel();
  };
};
