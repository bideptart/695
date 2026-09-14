import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { History } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import Loader from '@/components/custom/loader';
import {
  NOT_RECORDED,
  buildChangeLog,
  changeLogToCsv,
  filterChangeLog,
  sectionLabel,
  type AuditLogRow,
  type ChangeLogEntry,
  type HistoryRow,
} from '@/lib/change-log';
import { listAuditLog } from '@/services/api';
import {
  isEndpointAbsent,
  isListResult,
  listSections,
  sectionHistory,
} from '@/lib/company-settings-api';
import { migrateLegacyAllowlist } from '@/lib/ip-allowlist';
import { SectionHeading } from './section-heading';
import { BackButton } from './section-actions';

/* Company › Change log.
 *
 * Who changed which company rule, when, and what it was before. The server
 * has written one history row per section per save since 3 Sep 2026 and the
 * Security page keeps its own list of IP-allowlist decisions; until now no
 * screen read either. This one reads both and shows one line per changed
 * field, newest first, with a CSV for the auditor.
 *
 * The third source is the server's own configuration-change log
 * (GET /api/audit/log): people, roles, numbers, locations, desk phones and
 * recording access, written by the audit trail on those routers. Until that
 * build is on the server the request 404s and this screen simply shows the
 * two older sources; the note at the top says which it has. */

const HISTORY_PER_SECTION = 50;
const CHANGE_LOG_QUERY_KEY = ['companyChangeLog'];

interface ChangeLogData {
  entries: ChangeLogEntry[];
  auditAvailable: boolean;
}

const fetchChangeLog = async (): Promise<ChangeLogData> => {
  const listed = await listSections();
  if (!isListResult(listed)) return { entries: [], auditAvailable: false };
  const sections = Object.keys(listed.sections || {});
  const histories: Record<string, HistoryRow[]> = {};
  await Promise.all(
    sections.map(async (section) => {
      try {
        histories[section] = await sectionHistory(section, HISTORY_PER_SECTION);
      } catch (error) {
        /* One section's history failing must not blank the whole log; the
           section simply shows nothing and the rest still reads. */
        if (!isEndpointAbsent(error)) histories[section] = [];
      }
    }),
  );
  const security = listed.sections?.security?.settings;
  const allowlist = migrateLegacyAllowlist(security?.ip_allowlist);
  let auditRows: AuditLogRow[] = [];
  let auditAvailable = false;
  try {
    const response: any = await listAuditLog({ limit: 200 });
    const result = response?.data?.data?.result ?? response?.data?.result ?? response?.data;
    auditRows = Array.isArray(result?.rows) ? result.rows : [];
    auditAvailable = true;
  } catch {
    /* Older server without the audit route: the two other sources still read. */
    auditAvailable = false;
  }
  return { entries: buildChangeLog(histories, allowlist.audit_log || [], auditRows), auditAvailable };
};

const whenLabel = (iso: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso || '—';
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const CompanyChangeLog = () => {
  const { data, isLoading, isError, error } = useQuery({
    queryKey: CHANGE_LOG_QUERY_KEY,
    queryFn: fetchChangeLog,
    staleTime: 60 * 1000,
  });
  const entries = data?.entries ?? [];
  const auditAvailable = data?.auditAvailable ?? false;

  const [section, setSection] = useState('');
  const [actor, setActor] = useState('');
  const [text, setText] = useState('');

  const sections = useMemo(
    () => Array.from(new Set(entries.map((entry) => entry.section))).sort(),
    [entries],
  );
  const actors = useMemo(
    () => Array.from(new Set(entries.map((entry) => entry.actor))).sort(),
    [entries],
  );
  const rows = useMemo(
    () => filterChangeLog(entries, { section, actor, text }),
    [entries, section, actor, text],
  );

  const exportCsv = () => {
    const blob = new Blob([changeLogToCsv(rows)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `company-change-log-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col gap-4">
      <SectionHeading
        icon={<History className="size-5" />}
        title="Change log"
        description={
          <>
            Every change to a company rule on these pages, every IP allowlist decision from
            Security{auditAvailable ? ', and every change to people, roles, numbers, locations and desk phones, plus recording access' : ''}: who made it, when, and what it was before.
            {auditAvailable
              ? ' Rows from the server log show "not recorded" as the before value: the log keeps what was set, not what it replaced.'
              : ' Edits to people, numbers and recording access are not on this server build yet, so they do not appear here.'}
          </>
        }
        actions={
          <Button variant="outline" size="sm" onClick={exportCsv} disabled={!rows.length}>
            Export CSV
          </Button>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <select
          className="h-9 rounded-md border bg-background px-2 text-sm"
          value={section}
          onChange={(e) => setSection(e.target.value)}
          aria-label="Filter by section"
        >
          <option value="">All sections</option>
          {sections.map((key) => (
            <option key={key} value={key}>
              {sectionLabel(key)}
            </option>
          ))}
        </select>
        <select
          className="h-9 rounded-md border bg-background px-2 text-sm"
          value={actor}
          onChange={(e) => setActor(e.target.value)}
          aria-label="Filter by person"
        >
          <option value="">Everyone</option>
          {actors.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
        <Input
          className="h-9 w-64"
          placeholder="Search a setting or a value"
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label="Search the change log"
        />
        <span className="text-xs text-muted-foreground">
          {rows.length} of {entries.length} changes
        </span>
      </div>

      {isLoading ? (
        <Loader />
      ) : isError ? (
        <p className="text-sm text-red-600">
          The change log could not be read: {String((error as any)?.message || 'unknown error')}.
        </p>
      ) : !entries.length ? (
        <p className="text-sm text-muted-foreground">
          No changes recorded yet. The log starts with the first save on any Company Rules page.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">When</th>
                <th className="px-3 py-2 font-medium">Section</th>
                <th className="px-3 py-2 font-medium">Setting</th>
                <th className="px-3 py-2 font-medium">Before</th>
                <th className="px-3 py-2 font-medium">After</th>
                <th className="px-3 py-2 font-medium">Who</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((entry, index) => (
                <tr key={`${entry.at}-${entry.section}-${entry.field}-${index}`} className="border-t align-top">
                  <td className="whitespace-nowrap px-3 py-2 tabular-nums">{whenLabel(entry.at)}</td>
                  <td className="px-3 py-2">{sectionLabel(entry.section)}</td>
                  <td className="px-3 py-2 font-mono text-xs">{entry.field || '—'}</td>
                  <td className={`max-w-[16rem] break-words px-3 py-2 ${entry.before === NOT_RECORDED ? 'italic text-muted-foreground/70' : 'text-muted-foreground'}`}>{entry.before}</td>
                  <td className="max-w-[16rem] break-words px-3 py-2">{entry.after}</td>
                  <td className="whitespace-nowrap px-3 py-2">{entry.actor}</td>
                </tr>
              ))}
              {!rows.length ? (
                <tr>
                  <td colSpan={6} className="px-3 py-6 text-center text-muted-foreground">
                    Nothing matches these filters.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex justify-start border-t pt-4">
        <BackButton />
      </div>
    </div>
  );
};

export default CompanyChangeLog;
