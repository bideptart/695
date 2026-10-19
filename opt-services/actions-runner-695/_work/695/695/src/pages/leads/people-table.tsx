/* The prototype's peopleTable: search, a filter, select people, act on them
   in bulk, open one. Real rows from the contact list API; columns the server
   keeps nothing for (attempts, last outcome, owner) are left out and the
   footer says so. */
import { addDncWithDetails } from '@/lib/dnc-add';
import { isSmartList } from '@/lib/smart-list-rules';
import { TEAM_LEADS_UPDATE, serverRefusal } from '@/lib/server-reply';
import { leadSummary, type CampaignFilter } from '@/lib/lead-campaign-summary';
import LeadCampaignActions, { type LeadAction } from './lead-campaign-actions';
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, ChevronLeft, ChevronRight, ListPlus, PencilLine, Trash2, Users } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { getLeadCampaignState, updateLeadGroup } from '@/services/api';
import { useGetGroupList } from '@/hooks/common';
import useDebounce from '@/hooks/use-debounce';
import { handleAlert, normalizeSearchText } from '@/lib/utils';
import { Btn, Card, Empty, IconAction, Modal, SearchBox, Tag, fmtNum } from '@/pages/auto-dialer/shared/cx';
import {
  personCompany,
  personLists,
  personName,
  personNumbers,
  personState,
  showNumber,
  theirTime,
  useLeadCount,
  useLeadPeople,
  type PeopleFilter,
} from './lead-people';

export type PeopleGates = {
  /** Why editing one person is refused ('' = allowed). */
  edit: string;
  /** Why deleting one person is refused. */
  del: string;
  /** Why moving / adding people to a list is refused. */
  move: string;
  /** Why adding to do-not-call is refused. */
  dnc: string;
  /** Why resetting attempts is refused (the tier's reason; the API is not there). */
  reset: string;
};

const PAGE = 25;

/** Add each person's main number to do-not-call, one request each (the API
    takes one number). Returns how many went in and how many were refused. */
export const addPeopleToDnc = async (people: any[]) => {
  let added = 0;
  let failed = 0;
  let skipped = 0;
  for (const p of people) {
    const phone = String(p?.contact?.phone ?? '').trim();
    if (!phone) {
      skipped += 1;
      continue;
    }
    try {
      await addDncWithDetails(
        {
          phone,
          name: personName(p) || showNumber(phone),
          ...(p?.contact?.email ? { email: p.contact.email } : {}),
        },
        { origin: 'manual', reason: 'Added from Leads' },
      );
      added += 1;
    } catch {
      failed += 1;
    }
  }
  return { added, failed, skipped };
};

const PeopleTable = ({
  groupId,
  groupName,
  withList,
  gates,
  onOpenPerson,
  onEdit,
  onDelete,
  emptyText,
}: {
  /** The list on screen; none = every lead in every list. */
  groupId?: string;
  groupName?: string;
  withList?: boolean;
  gates: PeopleGates;
  onOpenPerson: (p: any) => void;
  onEdit: (p: any) => void;
  onDelete: (p: any) => void;
  emptyText?: string;
}) => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const debounced = normalizeSearchText(useDebounce(search, 500));
  const [filter, setFilter] = useState<PeopleFilter>('all');
  const [page, setPage] = useState(1);
  const [picked, setPicked] = useState<Map<string, any>>(new Map());
  const [moveOpen, setMoveOpen] = useState(false);
  const [dncOpen, setDncOpen] = useState(false);
  const [leadAction, setLeadAction] = useState<LeadAction | null>(null);
  /* The four campaign filters read each person's campaign state, which is
     asked for the people on this page (lead/campaign-state). */
  const [stateFilter, setStateFilter] = useState<CampaignFilter | null>(null);

  useEffect(() => {
    setPage(1);
  }, [debounced, filter, groupId]);
  useEffect(() => {
    setPicked(new Map());
  }, [groupId]);

  const { data, isLoading, isFetching, isError } = useLeadPeople({ groupId, search: debounced, filter, page, limit: PAGE });
  const pageRows = data?.rows ?? [];
  const pageContactIds = pageRows.map((r: any) => String(r?._id)).filter(Boolean);
  const campaignState = useQuery({
    queryKey: ['leadCampaignState', pageContactIds],
    queryFn: () => getLeadCampaignState({ contactIds: pageContactIds }),
    select: (res: any) => (res?.data?.data?.result?.states || {}) as Record<string, any[]>,
    enabled: pageContactIds.length > 0,
    retry: false,
    staleTime: 30 * 1000,
  });
  const summaryOf = (id: string) => leadSummary(campaignState.data?.[id]);
  const rows = stateFilter ? pageRows.filter((r: any) => summaryOf(String(r?._id)).category === stateFilter) : pageRows;
  const total = data?.total ?? 0;
  const all = useLeadCount(groupId, 'all');
  const dnc = useLeadCount(groupId, 'DNC');
  const blocked = useLeadCount(groupId, 'BLOCK');

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['getGroupContactsById'] });

  const sel = picked.size;
  const pageIds = rows.map((r) => String(r?._id));
  const allOnPage = pageIds.length > 0 && pageIds.every((id) => picked.has(id));
  const toggle = (p: any) =>
    setPicked((prev) => {
      const next = new Map(prev);
      const id = String(p?._id);
      if (next.has(id)) next.delete(id);
      else next.set(id, p);
      return next;
    });
  const toggleAll = () =>
    setPicked((prev) => {
      const next = new Map(prev);
      if (allOnPage) pageIds.forEach((id) => next.delete(id));
      else rows.forEach((r) => next.set(String(r?._id), r));
      return next;
    });

  const { mutate: runDnc, isPending: dncPending } = useMutation({
    mutationFn: () => addPeopleToDnc(Array.from(picked.values())),
    onSuccess: ({ added, failed, skipped }) => {
      const bits = [
        `${added} added to do-not-call`,
        failed ? `${failed} refused by the server (already on it, or not a valid number)` : '',
        skipped ? `${skipped} had no number` : '',
      ].filter(Boolean);
      handleAlert({ text: bits.join(' · '), type: added ? 'success' : 'warning' });
      setDncOpen(false);
      setPicked(new Map());
      refresh();
    },
  });

  /* The prototype's six filters. All, do-not-call and blocked read the
     person's own record across the list; the four campaign states read
     each person's campaigns, for the people on this page. */
  const stateMissing = campaignState.isError;
  const filters: Array<{ value: PeopleFilter | CampaignFilter; label: string; count?: number; campaign?: boolean }> = [
    { value: 'all', label: 'All', count: all.data ?? undefined },
    { value: 'callable', label: 'Callable', campaign: true },
    { value: 'callback', label: 'Callback booked', campaign: true },
    { value: 'used', label: 'Attempts used up', campaign: true },
    { value: 'hours', label: 'Outside hours', campaign: true },
    { value: 'DNC', label: 'Do-not-call', count: dnc.data ?? undefined },
    { value: 'BLOCK', label: 'Blocked', count: blocked.data ?? undefined },
  ];

  const from = total ? (page - 1) * PAGE + 1 : 0;
  const to = Math.min(total, page * PAGE);
  const cols = withList ? 10 : 9;

  return (
    <>
      <div className="cx-toolbar">
        <SearchBox value={search} onChange={setSearch} placeholder="Search name, number or email" />
        <div className="cx-seg" role="group" aria-label="Show">
          {filters.map((f) => (
            <button
              key={f.label}
              type="button"
              aria-pressed={f.campaign ? stateFilter === f.value : !stateFilter && filter === f.value}
              disabled={Boolean(f.campaign) && stateMissing}
              title={
                f.campaign
                  ? stateMissing
                    ? serverRefusal(campaignState.error, '', TEAM_LEADS_UPDATE)
                    : 'Among the people on this page, by their campaigns'
                  : undefined
              }
              onClick={() => {
                if (f.campaign) {
                  setStateFilter((cur) => (cur === f.value ? null : (f.value as CampaignFilter)));
                  return;
                }
                setStateFilter(null);
                setFilter(f.value as PeopleFilter);
              }}
            >
              {f.label}
              {f.count != null ? <span className="n">{f.count}</span> : null}
            </button>
          ))}
        </div>
      </div>

      {sel ? (
        <div className="cx-bulk">
          <b>{sel} selected</b>
          <Btn small icon={ListPlus} reason={gates.move} onClick={() => setMoveOpen(true)}>
            {groupId ? 'Move to list' : 'Add to a list'}
          </Btn>
          <Btn small reason={gates.reset} onClick={() => setLeadAction('assign')}>
            Assign to an agent
          </Btn>
          <Btn small reason={gates.reset} onClick={() => setLeadAction('reset')}>
            Reset attempts
          </Btn>
          <Btn small tone="danger" reason={gates.dnc} onClick={() => setDncOpen(true)}>
            Add to do-not-call
          </Btn>
          <Btn small className="cx-lead-push" onClick={() => setPicked(new Map())}>
            Clear
          </Btn>
        </div>
      ) : null}

      <Card
        foot={
          <>
            <span>
              {total
                ? `Showing ${fmtNum(from)}–${fmtNum(to)} of ${fmtNum(total)}`
                : isLoading
                  ? 'Loading people…'
                  : 'No people to show'}
              {' · '}attempts, last outcome and owner are kept per campaign and not shown here yet
            </span>
            <span className="grow" />
            <Btn small icon={ChevronLeft} disabled={page <= 1 || isFetching} onClick={() => setPage((p) => p - 1)} aria-label="Previous page">
              Previous
            </Btn>
            <Btn small disabled={to >= total || isFetching} onClick={() => setPage((p) => p + 1)} aria-label="Next page">
              Next
              <ChevronRight className="cx-i" aria-hidden="true" />
            </Btn>
          </>
        }
      >
        <div className="cx-tblwrap">
          <table className="cx-tbl cx-lead-ppl">
            <thead>
              <tr>
                <th style={{ width: 34 }}>
                  <input type="checkbox" aria-label="Select everyone on this page" checked={allOnPage} onChange={toggleAll} />
                </th>
                <th>Person</th>
                <th>Number</th>
                <th>Their time</th>
                {withList ? <th>List</th> : null}
                <th title="On their campaigns">Attempts</th>
                <th title="On their campaigns">Last outcome</th>
                <th title="On their campaigns">Owner</th>
                <th>Now</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {isError ? (
                <tr>
                  <td className="empty" colSpan={cols}>
                    The people could not be loaded. Try again in a moment.
                  </td>
                </tr>
              ) : !rows.length ? (
                <tr>
                  <td className="empty" colSpan={cols}>
                    {isLoading ? (
                      'Loading people…'
                    ) : (
                      <Empty
                        icon={Users}
                        title={debounced || filter !== 'all' ? 'Nobody matches' : 'Nobody here yet'}
                        text={debounced || filter !== 'all' ? 'Try another search or filter.' : emptyText}
                      />
                    )}
                  </td>
                </tr>
              ) : (
                rows.map((p) => {
                  const id = String(p?._id);
                  const nums = personNumbers(p);
                  const main = nums[0]?.number || '';
                  const time = theirTime(main);
                  const st = personState(p);
                  const company = personCompany(p);
                  const lists = personLists(p);
                  return (
                    <tr key={id} className="click" onClick={() => onOpenPerson(p)}>
                      <td onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          aria-label={`Select ${personName(p) || showNumber(main)}`}
                          checked={picked.has(id)}
                          onChange={() => toggle(p)}
                        />
                      </td>
                      <td className="cx-cname">
                        <b>{personName(p) || 'No name'}</b>
                        <span>{company || p?.contact?.email || 'No company'}</span>
                      </td>
                      <td className="cx-lead-mono">
                        {main ? showNumber(main) : 'No number'}
                        {nums.length > 1 ? (
                          <>
                            {' '}
                            <Tag title={nums.slice(1).map((n) => `${n.label}: ${showNumber(n.number)}`).join('\n')}>
                              +{nums.length - 1}
                            </Tag>
                          </>
                        ) : null}
                      </td>
                      <td className="cx-lead-mono" title={time ? '' : 'The number does not settle their time zone.'}>
                        {time || <span className="cx-lead-quiet">Not known</span>}
                      </td>
                      {withList ? (
                        <td className="cx-lead-small">
                          {lists.length ? (
                            <>
                              {lists[0].name}
                              {lists.length > 1 ? (
                                <span className="cx-lead-quiet" title={lists.map((l) => l.name).join('\n')}>
                                  {' '}
                                  +{lists.length - 1}
                                </span>
                              ) : null}
                            </>
                          ) : (
                            <span className="cx-lead-quiet">In no list</span>
                          )}
                        </td>
                      ) : null}
                      {(() => {
                        const sum = summaryOf(id);
                        const quiet = (text: string) => <span className="cx-lead-quiet">{text}</span>;
                        const none = campaignState.isLoading ? 'Reading…' : stateMissing ? 'Not shown yet' : 'On no campaign';
                        return (
                          <>
                            <td className="cx-lead-small" title={sum.campaignNames}>
                              {sum.attempts || quiet(none)}
                            </td>
                            <td className="cx-lead-small">{sum.lastOutcome || quiet(sum.campaigns ? 'Not called yet' : none)}</td>
                            <td className="cx-lead-small">{sum.owner || quiet(sum.campaigns ? 'Anyone' : none)}</td>
                          </>
                        );
                      })()}
                      <td>
                        <Tag tone={st.tone} title={st.title}>
                          {st.label}
                        </Tag>
                      </td>
                      <td>
                        <div className="cx-acts">
                          <IconAction
                            icon={Activity}
                            label="All activity"
                            onClick={() => navigate(`/contact-activity?contactId=${id}&isLeadList=true`)}
                          />
                          <IconAction icon={PencilLine} label="Edit" reason={gates.edit} onClick={() => onEdit(p)} />
                          <IconAction icon={Trash2} label="Delete" reason={gates.del} onClick={() => onDelete(p)} />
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

      <LeadCampaignActions
        action={leadAction}
        people={Array.from(picked.values())}
        onClose={() => setLeadAction(null)}
        onDone={() => setPicked(new Map())}
      />

      <MoveModal
        open={moveOpen}
        onClose={() => setMoveOpen(false)}
        people={Array.from(picked.values())}
        fromId={groupId}
        fromName={groupName}
        onDone={() => {
          setMoveOpen(false);
          setPicked(new Map());
        }}
      />

      <Modal
        open={dncOpen}
        onClose={() => setDncOpen(false)}
        title="Add to do-not-call"
        width={480}
        foot={
          <>
            <Btn onClick={() => setDncOpen(false)}>Cancel</Btn>
            <Btn tone="danger" disabled={dncPending} onClick={() => runDnc()}>
              {dncPending ? 'Adding…' : `Add ${sel} to do-not-call`}
            </Btn>
          </>
        }
      >
        <p className="cx-lead-p">
          Each person's main number goes on the company's do-not-call list, and no campaign will dial it. Their extra
          numbers are not added.
        </p>
        <p className="cx-lead-p cx-lead-quiet">
          A number already on the list is refused by the server and counted separately.
        </p>
      </Modal>
    </>
  );
};

/* Move (inside a list) or add (from All people) the selected people to
   another lead list. Adding uses the list update the list editor uses; a
   move then takes them out of the list they came from. */
const MoveModal = ({
  open,
  onClose,
  people,
  fromId,
  fromName,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  people: any[];
  fromId?: string;
  fromName?: string;
  onDone: () => void;
}) => {
  const queryClient = useQueryClient();
  const { data: lists = [] } = useGetGroupList({ type: 'LEAD', generatedBy: null });
  const [target, setTarget] = useState<any>(null);
  useEffect(() => {
    if (!open) setTarget(null);
  }, [open]);
  const options = useMemo(
    /* A smart list fills itself from its rule; people cannot be put in one by hand. */
    () =>
      (lists as any[]).filter(
        (g) => String(g?._id) !== String(fromId || '') && g?.generatedBy !== 'SYSTEM' && !isSmartList(g),
      ),
    [lists, fromId],
  );
  const ids = people.map((p) => String(p?._id)).filter(Boolean);

  const { mutate, isPending } = useMutation({
    mutationFn: async () => {
      await updateLeadGroup({
        groupId: String(target?._id),
        groupName: String(target?.groupName || target?.name || ''),
        type: 'LEAD',
        leadIds: ids,
      });
      if (fromId) {
        try {
          await updateLeadGroup({
            groupId: fromId,
            groupName: String(fromName || ''),
            type: 'LEAD',
            idsToBeRemoved: ids,
          });
        } catch {
          return { removed: false };
        }
      }
      return { removed: Boolean(fromId) };
    },
    onSuccess: ({ removed }) => {
      const name = target?.groupName || target?.name || 'the list';
      handleAlert({
        text: fromId
          ? removed
            ? `${ids.length} moved to ${name}.`
            : `${ids.length} added to ${name}, but they could not be taken out of this list.`
          : `${ids.length} added to ${name}.`,
        type: fromId && !removed ? 'warning' : 'success',
      });
      queryClient.invalidateQueries({ queryKey: ['getGroupContactsById'] });
      queryClient.invalidateQueries({ queryKey: ['getGroupListQuery'] });
      onDone();
    },
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={fromId ? `Move ${ids.length} to another list` : `Add ${ids.length} to a list`}
      icon={ListPlus}
      width={520}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn tone="primary" disabled={!target || isPending || !ids.length} onClick={() => mutate()}>
            {isPending ? 'Saving…' : fromId ? 'Move' : 'Add'}
          </Btn>
        </>
      }
    >
      {fromId ? (
        <p className="cx-lead-p cx-lead-quiet">
          They go into the list you pick and come out of {fromName || 'this list'}. Their record, notes and history stay
          with them.
        </p>
      ) : (
        <p className="cx-lead-p cx-lead-quiet">They stay in the lists they are already in.</p>
      )}
      {options.length ? (
        options.map((g) => (
          <button
            type="button"
            key={String(g?._id)}
            className={`cx-prow${String(target?._id) === String(g?._id) ? ' on' : ''}`}
            onClick={() => setTarget(g)}
          >
            <div>
              <b>{g?.groupName || g?.name || 'Unnamed list'}</b>
              <span>{fmtNum(g?.leadCount ?? 0)} people</span>
            </div>
          </button>
        ))
      ) : (
        <Empty title="No other list" text="Make another list first, then move people into it." />
      )}
    </Modal>
  );
};

export default PeopleTable;
