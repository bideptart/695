/* Change history — the prototype's scrHistory, from the server's audit log.
 *
 * GET /api/audit/log is the configuration-change trail the Company change log
 * already reads (people, roles, numbers, locations …). This screen keeps the
 * rows about roles and people. Each row shows what the log holds: the summary,
 * who, when, how it ended when the log says so, and the field changes when it
 * recorded them. When the route is not on the server, the screen says so —
 * it never shows invented entries.
 */
import { useState } from 'react';
import { ChevronRight, History, Info, Lock, Pencil, Plus, Trash2, Users } from 'lucide-react';
import { PkHead, PkNote, PkPage } from '@/components/mcm/people-kit';
import { NOT_RECORDED, isRefusal, outcomeLabel, readOutcome, showValue } from '@/lib/change-log';
import { RolesTabs, useRoleHistory, useRolesData } from '../roles-shared';

type Filter = 'all' | 'role' | 'people' | 'refused';

const whenLabel = (iso?: string): string => {
  const date = new Date(String(iso || ''));
  if (Number.isNaN(date.getTime())) return iso || 'time not recorded';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const humanAction = (action: string): string => {
  const words = action.replace(/[._-]+/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Change';
};

const iconFor = (action: string, refused: boolean) => {
  if (refused) return <Lock aria-hidden="true" />;
  const a = action.toLowerCase();
  if (/(delete|remove)/.test(a)) return <Trash2 aria-hidden="true" />;
  if (/(create|add|invite)/.test(a)) return <Plus aria-hidden="true" />;
  if (/role/.test(a) && /(bulk|assign|change)/.test(a)) return <Users aria-hidden="true" />;
  return <Pencil aria-hidden="true" />;
};

const ChangeHistory = () => {
  const data = useRolesData();
  const history = useRoleHistory();
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState<Set<string>>(new Set());

  const list = history.rows.filter((row) => {
    if (filter === 'all') return true;
    if (filter === 'refused') return isRefusal(readOutcome(row.outcome));
    return row.kind === filter;
  });

  return (
    <PkPage testId="change-history">
      <PkHead
        eyebrow="Admin Hub · People › Roles"
        title="Change history"
        sub="Changes to roles and to people, as the server’s audit log recorded them — newest first."
      />
      <RolesTabs current="history" roleCount={data.isPending ? undefined : data.roles.length} />

      {history.isLoading ? (
        <div className="pk-card">
          <div className="pk-empty">Loading the change log…</div>
        </div>
      ) : !history.available ? (
        <div className="pk-card" data-testid="history-unavailable">
          <div className="pk-empty">
            <History aria-hidden="true" />
            <b>Not available on this server yet</b>
            <span>
              The audit log route (GET /api/audit/log) did not answer, so there is nothing to show. Nothing
              here is made up: entries appear once the server returns them.
            </span>
          </div>
        </div>
      ) : (
        <>
          <div className="pk-toolbar">
            <div className="pk-seg" role="group" aria-label="Show">
              {(
                [
                  ['all', 'Everything'],
                  ['role', 'Role changes'],
                  ['people', 'People'],
                  ['refused', 'Refused'],
                ] as [Filter, string][]
              ).map(([id, label]) => {
                const unsupported = id === 'refused' && !history.outcomesRecorded;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={filter === id}
                    aria-disabled={unsupported || undefined}
                    title={unsupported ? 'The log on this server does not record how a request ended yet.' : undefined}
                    onClick={() => !unsupported && setFilter(id)}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            <span className="pk-hintr">
              {list.length} of {history.rows.length}
            </span>
          </div>
          {!history.outcomesRecorded && history.rows.length ? (
            <PkNote tone="info">
              This server’s log records changes that went through. It does not say yet whether an attempt was
              refused, so <b>Refused</b> is off.
            </PkNote>
          ) : null}
          <div className="pk-card">
            {list.map((row, i) => {
              const id = String(row.uuid || `${row.created_at}-${i}`);
              const isOpen = open.has(id);
              const outcome = readOutcome(row.outcome);
              const refused = isRefusal(outcome);
              const changes = row.changes && typeof row.changes === 'object' ? Object.entries(row.changes) : [];
              const hasBody = changes.length > 0 || Boolean(row.entity_uuid);
              return (
                <div key={id} className={`prl-aud${isOpen ? ' open' : ''}`}>
                  <button
                    type="button"
                    className="prl-audh"
                    aria-expanded={hasBody ? isOpen : undefined}
                    aria-disabled={!hasBody || undefined}
                    onClick={() =>
                      hasBody &&
                      setOpen((cur) => {
                        const next = new Set(cur);
                        if (next.has(id)) next.delete(id);
                        else next.add(id);
                        return next;
                      })
                    }
                  >
                    <span className={`prl-av2${refused ? ' bad' : ''}`}>{iconFor(row.action, refused)}</span>
                    <span className="prl-audt">
                      <b>{row.summary || humanAction(row.action)}</b>
                      <span>
                        {(row.actor_name && row.actor_name.trim()) || 'Someone'} · {whenLabel(row.created_at)}
                        {row.kind === 'role' ? ' · role' : ' · people'}
                      </span>
                    </span>
                    <span className="prl-audr">
                      {changes.length ? <span className="pk-tag acc">{changes.length} field{changes.length === 1 ? '' : 's'}</span> : null}
                      {refused ? <span className="pk-tag warn">{outcomeLabel(outcome)}</span> : null}
                      {outcome === 'failed' ? <span className="pk-tag bad">Failed</span> : null}
                      {hasBody ? (
                        <ChevronRight aria-hidden="true" className="prl-audchev" style={{ transform: isOpen ? 'rotate(90deg)' : undefined }} />
                      ) : null}
                    </span>
                  </button>
                  {isOpen ? (
                    <div className="prl-audb">
                      {changes.map(([key, change]) => {
                        const from =
                          !row.before_recorded && (change?.from === null || change?.from === undefined)
                            ? NOT_RECORDED
                            : showValue(change?.from);
                        return (
                          <div key={key} className="prl-dl">
                            <span>{key}</span>
                            <span>
                              <span className="prl-minus">{from}</span> → <span className="prl-plus">{showValue(change?.to)}</span>
                            </span>
                          </div>
                        );
                      })}
                      {row.entity_uuid ? (
                        <div className="prl-dl">
                          <span>{row.entity_type || 'Record'}</span>
                          <span className="prl-mono">{row.entity_uuid}</span>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            })}
            {!list.length ? (
              <div className="pk-empty">
                <Info aria-hidden="true" />
                <b>Nothing here yet</b>
                <span>
                  {history.rows.length
                    ? 'No entry matches this filter.'
                    : 'The log has no changes to roles or people yet.'}
                </span>
              </div>
            ) : null}
          </div>
        </>
      )}
    </PkPage>
  );
};

export default ChangeHistory;
