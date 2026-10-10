/* The prototype's Lists table. One row per lead list, from the group list
   API (name, kind, how many people, who made it, when it changed) and, when
   this person can see campaigns, which campaigns use it. "Still callable"
   and per-list do-not-call counts are not kept by the server for a whole
   list, so those columns are not drawn. */
import { useMemo } from 'react';
import { Download, ListChecks, PencilLine, Trash2, Upload } from 'lucide-react';
import { Card, Empty, IconAction, Tag, fmtNum } from '@/pages/auto-dialer/shared/cx';
import { fmtWhen, activeUses, useLeadCount, type ListUse } from './lead-people';

export type ListGates = {
  /** Why uploading into a list is refused ('' = allowed). */
  add: string;
  /** Why renaming / editing a list is refused. */
  edit: string;
  /** Why deleting a list is refused (before the in-use check). */
  del: string;
};

/* Do-not-call people in one list: the contact list's own tag filter, one
   count request per row (only the first rows asked, so a long list of lists
   stays cheap). */
const ListDnc = ({ id, on }: { id: string; on: boolean }) => {
  const q = useLeadCount(id, 'DNC', on);
  if (q.data != null) return <>{fmtNum(q.data)}</>;
  return <span className="cx-lead-quiet cx-lead-small">{q.isLoading && on ? '…' : 'Not counted'}</span>;
};

const LeadsLists = ({
  lists,
  loading,
  error,
  creatorOf,
  uses,
  search,
  gates,
  onOpen,
  onUpload,
  onDownload,
  onEdit,
  onDelete,
}: {
  lists: any[];
  loading: boolean;
  error: boolean;
  creatorOf: (list: any) => string;
  /** Campaigns per list id, or null when campaigns cannot be read here. */
  uses: Map<string, ListUse[]> | null;
  /** The text typed in the search box on the tab row. */
  search: string;
  gates: ListGates;
  onOpen: (list: any) => void;
  onUpload: (list: any) => void;
  onDownload: (list: any) => void;
  onEdit: (list: any) => void;
  onDelete: (list: any) => void;
}) => {
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? lists.filter((l) => String(l?.groupName || l?.name || '').toLowerCase().includes(q)) : lists;
  }, [lists, search]);
  const cols = 8;

  return (
    <>
      <Card
        foot={
          <span>
            {fmtNum(shown.length)} {shown.length === 1 ? 'list' : 'lists'}
            {search ? ' match' : ' you can see'}
            {lists.length >= 200 ? ' · the first 200 are shown' : ''}
          </span>
        }
      >
        <div className="cx-tblwrap">
          <table className="cx-tbl cx-lead-lists">
            <thead>
              <tr>
                <th>List</th>
                <th>Type</th>
                <th>People</th>
                <th title="Kept per campaign, not on the list yet">Still callable</th>
                <th>Do-not-call</th>
                <th>Used by</th>
                <th>Updated</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {error ? (
                <tr>
                  <td className="empty" colSpan={cols}>
                    The lists could not be loaded. Try again in a moment.
                  </td>
                </tr>
              ) : !shown.length ? (
                <tr>
                  <td className="empty" colSpan={cols}>
                    {loading ? (
                      'Loading lists…'
                    ) : (
                      <Empty
                        icon={ListChecks}
                        title={search ? 'No list matches' : 'No lists yet'}
                        text={search ? 'Try another name.' : 'Upload people to make your first list.'}
                      />
                    )}
                  </td>
                </tr>
              ) : (
                shown.map((l, idx) => {
                  const id = String(l?._id);
                  const count = Number(l?.leadCount) || 0;
                  const system = l?.generatedBy === 'SYSTEM';
                  const used = uses?.get(id) || [];
                  const inUse = activeUses(used);
                  const by = creatorOf(l);
                  const delReason = system
                    ? 'Lists made by the system cannot be deleted.'
                    : gates.del ||
                      (inUse.length
                        ? `In use by ${inUse.length} campaign${inUse.length === 1 ? '' : 's'} — remove it from ${
                            inUse.length === 1 ? 'it' : 'them'
                          } first`
                        : '');
                  return (
                    <tr key={id} className="click" onClick={() => onOpen(l)}>
                      <td className="cx-cname">
                        <b>{l?.groupName || l?.name || 'Unnamed list'}</b>
                        <span>{system ? 'Made by the system' : by ? `by ${by}` : 'Creator not recorded'}</span>
                      </td>
                      <td>
                        <Tag>{String(l?.groupMode || '').toUpperCase() === 'SMART' ? 'Smart · rule' : 'Static'}</Tag>
                      </td>
                      <td className="cx-num">{fmtNum(count)}</td>
                      <td>
                        {count ? (
                          <span className="cx-lead-quiet cx-lead-small" title="How many are still callable is kept per campaign, not on the list yet.">
                            Not recorded
                          </span>
                        ) : (
                          <Tag tone="bad">Empty</Tag>
                        )}
                      </td>
                      <td className="cx-num">{count ? <ListDnc id={id} on={idx < 40} /> : 0}</td>
                      <td>
                        {uses ? (
                          used.length ? (
                            <div className="cx-lead-used">
                              {used.slice(0, 3).map((u) => (
                                <Tag key={u.id} tone={u.state === 'done' ? undefined : 'acc'} title={u.stateLabel}>
                                  {u.name}
                                </Tag>
                              ))}
                              {used.length > 3 ? (
                                <Tag title={used.slice(3).map((u) => u.name).join('\n')}>+{used.length - 3}</Tag>
                              ) : null}
                            </div>
                          ) : (
                            <span className="cx-lead-quiet cx-lead-small">No campaign</span>
                          )
                        ) : (
                          <span className="cx-lead-quiet cx-lead-small" title="Your role cannot see campaigns.">
                            Not visible
                          </span>
                        )}
                      </td>
                      <td className="cx-lead-quiet cx-lead-small">
                        {fmtWhen(l?.updatedAt || l?.createdAt) || 'Not recorded'}
                      </td>
                      <td>
                        <div className="cx-acts">
                          <IconAction icon={Upload} label="Add people" reason={gates.add} onClick={() => onUpload(l)} />
                          <IconAction
                            icon={Download}
                            label="Download (names, email and number — call results are not in the file yet)"
                            onClick={() => onDownload(l)}
                          />
                          <IconAction
                            icon={PencilLine}
                            label="Edit list"
                            reason={system ? 'Lists made by the system cannot be edited.' : gates.edit}
                            onClick={() => onEdit(l)}
                          />
                          <IconAction icon={Trash2} label="Delete" reason={delReason} onClick={() => onDelete(l)} />
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
};

export default LeadsLists;
