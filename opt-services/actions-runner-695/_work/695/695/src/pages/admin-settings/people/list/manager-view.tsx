/* Admin › People › By manager — the prototype's mgrgrp / mgrhead / mgrrow.
 *
 * The grouping is the server's answer (readPeopleByManager), not this
 * screen's: only the server sees everybody, including people no page of the
 * list holds. A shortfall between its total and the people it grouped is
 * shown, never swallowed. Each row opens the person (their name) and sets
 * their manager (the pencil), as in the prototype. */
import { FC } from 'react';
import { Pencil, Users } from 'lucide-react';
import { PkNote } from '@/components/mcm/people-kit';
import { describeC12Error, type ManagerGroupRow } from '@/lib/c12-api';
import type { PersonRow } from '@/pages/directory/people-rows';

interface ManagerViewProps {
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  named: ManagerGroupRow[];
  unassigned: ManagerGroupRow | null;
  unassignedLabel: string;
  missing: number;
  total: number;
  myUuid: string;
  rowByUuid: Map<string, PersonRow>;
  canEdit: (row: PersonRow) => boolean;
  onOpen: (row: PersonRow) => void;
  onSetManager: (person: { uuid: string; name: string }, managerName: string) => void;
}

const ManagerView: FC<ManagerViewProps> = ({
  loading,
  error,
  onRetry,
  named,
  unassigned,
  unassignedLabel,
  missing,
  total,
  myUuid,
  rowByUuid,
  canEdit,
  onOpen,
  onSetManager,
}) => {
  const groups = [...named, ...(unassigned?.people?.length ? [unassigned] : [])];
  const listed = groups.reduce((sum, entry) => sum + (entry.people?.length || 0), 0);
  return (
    <>
      <p className="ppl-hint">
        Grouped by who each person reports to. Everybody with no manager is listed under &ldquo;{unassignedLabel}&rdquo;.
      </p>
      {loading ? (
        <div className="pk-card">
          <p className="ppl-msg">Loading the reporting lines…</p>
        </div>
      ) : error ? (
        <PkNote tone="bad">
          {describeC12Error(error, 'The reporting lines could not be loaded.')}{' '}
          <button type="button" className="ppl-linkbtn" onClick={onRetry}>
            Try again
          </button>
        </PkNote>
      ) : (
        <>
          {missing > 0 ? (
            <PkNote tone="warn">
              {missing} of {total} people are not in any group below, so this view is not showing everybody. Use the
              flat list until that is put right.
            </PkNote>
          ) : null}
          <div className="pk-card ppl-mgrcard">
            {groups.length ? (
              groups.map((entry) => {
                const managerName = entry.manager_uuid ? entry.label : unassignedLabel;
                return (
                  <section key={entry.manager_uuid || 'unassigned'} className="ppl-mgrgrp" aria-label={managerName}>
                    <h3 className="ppl-mgrhead">
                      <b>{managerName}</b>
                      <span className="pk-count">{entry.people?.length || 0}</span>
                    </h3>
                    {(entry.people || []).map((member) => {
                      const row = rowByUuid.get(member.uuid);
                      const editable = Boolean(row && canEdit(row));
                      const sub = row
                        ? [row.email, row.extension ? `ext ${row.extension}` : ''].filter(Boolean).join(' · ')
                        : '';
                      return (
                        <div key={member.uuid} className="ppl-mgrrow">
                          <div className="ppl-mgrrow-text">
                            <span className="ppl-nameline">
                              {editable && row ? (
                                <button
                                  type="button"
                                  className="ppl-name"
                                  title={member.name}
                                  onClick={() => onOpen(row)}
                                >
                                  {member.name}
                                </button>
                              ) : (
                                <b className="ppl-name" title={member.name}>
                                  {member.name}
                                </b>
                              )}
                              {member.uuid === myUuid ? <span className="pk-tag acc">You</span> : null}
                              {row?.state === 'PENDING' ? <span className="pk-tag warn">Pending</span> : null}
                            </span>
                            {sub ? (
                              <span className="ppl-sub" title={sub}>
                                {sub}
                              </span>
                            ) : null}
                          </div>
                          {editable ? (
                            <button
                              type="button"
                              className="pk-ib"
                              title={`Set manager for ${member.name}`}
                              aria-label={`Set manager for ${member.name}`}
                              onClick={() =>
                                onSetManager(
                                  { uuid: member.uuid, name: member.name },
                                  entry.manager_uuid ? entry.label : '',
                                )
                              }
                            >
                              <Pencil aria-hidden="true" />
                            </button>
                          ) : null}
                        </div>
                      );
                    })}
                  </section>
                );
              })
            ) : (
              <div className="pk-empty">
                <Users aria-hidden="true" />
                <b>Nobody to group yet</b>
              </div>
            )}
          </div>
          {listed > 0 ? (
            <div className="ppl-foot">
              {listed} of {total || listed} people
            </div>
          ) : null}
        </>
      )}
    </>
  );
};

export default ManagerView;
