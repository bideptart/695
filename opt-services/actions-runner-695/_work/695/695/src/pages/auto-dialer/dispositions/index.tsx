/* Campaign › Setup › Outcomes (the dispositions list), in the shape of the
 * owner's campaigns-role prototype (`scrOutcomes`).
 *
 * "Agent outcomes" are the AGENT rows of the same dispositions list the table
 * showed, with what each one does read from its own `outcome` block - the
 * same fields the New / Edit dialog saves. Columns the data does not hold
 * (counts as success, right person reached, note required, stop calling this
 * number) are left out rather than drawn empty.
 *
 * "Set by the system" describes what the dialler records on its own. Its
 * wording follows the campaign settings that drive it (Campaign › Settings ›
 * Wait by outcome, attempts, the default wait) and quotes the defaults a new
 * campaign starts from, read from the campaign form's own constants. The
 * SYSTEM rows of the dispositions list sit under it, read-only, as before. */
import { useMemo, useState, type CSSProperties } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Cog, Pencil, Plus, Tag as TagIcon, Trash2 } from 'lucide-react';
import { handleAlert } from '@/lib/utils';
import { deleteReposition, getDispositions } from '@/services/api';
import { useCompanyFeatures } from '@/hooks/rbac';
import { useCampaignAccess } from '@/hooks/use-campaign-access';
import AlertConfirm from '@/components/custom/alert-confirm';
import { PREVIW_INITIALS, RETRY_OUTCOMES } from '../campaign/add-edit-campaign/consts';
import { Btn, Card, CxPage, Denied, IconAction, PageHead, Tag, ViewOnly } from '../shared/cx';
import DispositionModal from './add-edit-dispositions';
import '../campaign-admin-polish.css';
import './outcomes.css';

const UNIT_WORD: Record<string, [string, string]> = {
  min: ['minute', 'minutes'],
  hr: ['hour', 'hours'],
  day: ['day', 'days'],
};
/* The server returns MIN/HOUR/DAY once it keeps the rules
   (MCM_CAMPAIGN_RULES_V1); the editor writes min/hr/day. Both read here. */
const unitKey = (unit: unknown): string =>
  ({ MIN: 'min', HOUR: 'hr', DAY: 'day' } as Record<string, string>)[String(unit || '').toUpperCase()] ||
  String(unit || 'hr');
const periodWords = (period: unknown, unit: unknown): string => {
  const n = Math.floor(Number(period));
  if (!Number.isFinite(n) || n <= 0) return '';
  const [one, many] = UNIT_WORD[unitKey(unit)] || UNIT_WORD.hr;
  return `${n} ${n === 1 ? one : many}`;
};

const COUNTS_AS: Record<string, { text: string; tone: string }> = {
  SUCCESS: { text: 'Success', tone: 'ok' },
  FAILURE: { text: 'Failure', tone: 'bad' },
  NEUTRAL: { text: 'Neutral', tone: '' },
};

const Yn = ({ on, label }: { on: boolean; label: string }) =>
  on ? (
    <span className="cx-out-yes" aria-label={`${label}: yes`} title="Yes">
      <Check aria-hidden="true" />
    </span>
  ) : (
    <span className="cx-out-no" aria-label={`${label}: no`} title="No">
      —
    </span>
  );

/* What a new campaign starts from (the campaign form's own defaults). */
const D = PREVIW_INITIALS.dialerSetting as any;
const DEFAULT_ATTEMPTS = Number(D?.max_attempt_per_record) || 1;
const DEFAULT_WAIT = `${D?.default_retry_period ?? ''} ${String(D?.default_retry_period_type?.label || '').toLowerCase()}`.trim();
const RETRY_LABEL = (value: string) => RETRY_OUTCOMES.find((o) => o.value === value)?.label || value;

/* The results the dialler records itself. Each line says what drives it -
   nothing here is a figure the screen invented. */
const SYSTEM_RESULTS: Array<{ name: string; what: string; attempts: string; tone?: 'ok' }> = [
  {
    name: RETRY_LABEL('BUSY'),
    what: "Tried again by the campaign's rules: its wait for Busy, else its wait between attempts, else its default wait.",
    attempts: "Uses one of the campaign's attempts",
  },
  {
    name: RETRY_LABEL('NO_ANSWER'),
    what: "Tried again by the campaign's rules: its wait for No answer, else its wait between attempts, else its default wait.",
    attempts: "Uses one of the campaign's attempts",
  },
  {
    name: RETRY_LABEL('MACHINE'),
    what: "Only on a campaign that listens for machines. Tried again by its wait for Answering machine, else its wait between attempts, else its default wait.",
    attempts: "Uses one of the campaign's attempts",
  },
  {
    name: 'Abandoned (no agent free)',
    what: "Counts against the campaign's abandon cap, which slows its pacing. Tried again by its wait for Abandoned, else its wait between attempts, else its default wait.",
    attempts: "Uses one of the campaign's attempts",
  },
  {
    name: 'Invalid number',
    what: 'Recorded on the call.',
    attempts: "Follows the campaign's attempts",
  },
  {
    name: 'Blocked by do-not-call',
    what: 'Not dialled — the number is on a do-not-call list.',
    attempts: 'Not dialled',
    tone: 'ok',
  },
  {
    name: 'Outside calling hours',
    what: "Held until the person's calling hours open.",
    attempts: 'Not dialled until then',
    tone: 'ok',
  },
];

const DispositionsList = () => {
  const access = useCampaignAccess();
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState<any>(null);
  const queryClient = useQueryClient();
  const { features } = useCompanyFeatures();
  /* The per-action boxes the old buttons checked; the role tier on top. */
  const dispositionAccess = features?.plan_features?.campaign?.action;
  const [modalState, setModalState] = useState<{ isModalOpen: boolean; selectedCampaign: any }>({
    isModalOpen: false,
    selectedCampaign: null,
  });

  const canView = access.can('outView');
  const canEdit = access.can('outEdit');

  /* The same list route the table read, in one call. Its key starts with the
     table's old key, so the dialog's own refresh still reaches it. */
  const { data: listData, isLoading } = useQuery({
    queryKey: ['getDispositionsList', 'cx-outcomes'],
    enabled: canView,
    queryFn: () =>
      getDispositions({ page: 1, limit: 200, filters: [], search: '', sort: { key: 'createdAt', desc: true } }),
  });
  const rows: any[] = useMemo(() => listData?.data?.data?.result?.rows || [], [listData]);
  const total = Number(listData?.data?.data?.result?.total) || rows.length;
  const agentRows = rows.filter((r) => r?.dispositionType !== 'SYSTEM');
  const systemRows = rows.filter((r) => r?.dispositionType === 'SYSTEM');
  const nameById = useMemo(() => {
    const map = new Map<string, string>();
    rows.forEach((r) => map.set(String(r?._id), String(r?.disposition?.name || '')));
    return map;
  }, [rows]);
  const hasParents = agentRows.some((r) => r?.disposition?.parent);

  const { mutate: mutateDeleteDisposition, isPending: isPendingDeleteCampaign } = useMutation({
    mutationFn: deleteReposition,
    onSuccess: (data) => {
      if (data?.data?.success) {
        handleAlert({
          text: data?.data?.message || 'Outcome deleted.',
          type: 'success',
        });
        setShowDeleteConfirmation(null);
        queryClient.invalidateQueries({ queryKey: ['getDispositionsList'] });
      }
    },
  });

  if (!canView) {
    return (
      <CxPage className="cx-out-page">
        <Denied
          title="Outcomes are chosen on your call screen"
          text="At the end of each campaign call you pick what happened; the list below each choice says what it will do."
        />
      </CxPage>
    );
  }

  const editReason = access.why('outEdit');
  const addReason = access.why('outEdit') || (dispositionAccess?.add ? '' : 'Your role does not allow adding outcomes.');

  const callAgain = (o: any) => {
    const retry = periodWords(o?.retryAfter?.period, o?.retryAfter?.unit);
    if (o?.endsLead) return { text: 'Not again', sub: 'Finished with this person' };
    if (o?.schedulesCallback)
      return { text: 'At the callback time the agent books', sub: retry ? `Retry also set: after ${retry}` : '' };
    if (retry) return { text: `After ${retry}`, sub: '' };
    return { text: "By the campaign's retry rules", sub: '' };
  };

  return (
    <CxPage className="cx-out-page">
      <PageHead
        title="Outcomes"
        desc="What agents pick when a call ends."
        info="What an agent picks at the end of a call — and what each one does to the person, the number and the reports. One choice, clear consequences."
        actions={
          <Btn
            icon={Plus}
            tone="primary"
            reason={addReason}
            onClick={() => setModalState({ isModalOpen: true, selectedCampaign: null })}
          >
            New outcome
          </Btn>
        }
      />
      {!canEdit ? (
        <ViewOnly>Agents pick these at the end of a call; only owners and supervisors change them.</ViewOnly>
      ) : null}

      <Card
        title="Agent outcomes"
        icon={TagIcon}
        right={
          isLoading
            ? 'Loading…'
            : `${agentRows.length} ${agentRows.length === 1 ? 'outcome' : 'outcomes'}`
        }
      >
        <div className="cx-tblwrap">
          <table className="cx-tbl cx-out-tbl">
            <thead>
              <tr>
                <th>Outcome</th>
                {hasParents ? <th>Belongs to</th> : null}
                {/* Short one-line labels; the full meaning is in the title. */}
                <th>Counts as</th>
                <th className="cx-out-yn" title="Stop calling the person">
                  Stop person
                </th>
                <th className="cx-out-yn" title="Stop calling this number">
                  Stop number
                </th>
                <th className="cx-out-yn" title="Right person reached">
                  Right person
                </th>
                <th>Call again</th>
                <th className="cx-out-yn" title="Add the number to do-not-call">
                  Do-not-call
                </th>
                <th className="cx-out-yn" title="The agent must write a note">
                  Note
                </th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td className="empty" colSpan={hasParents ? 10 : 9}>
                    Loading outcomes…
                  </td>
                </tr>
              ) : !agentRows.length ? (
                <tr>
                  <td className="empty" colSpan={hasParents ? 10 : 9}>
                    No outcomes yet. Press <b>New outcome</b> to add the first one agents can pick.
                  </td>
                </tr>
              ) : (
                agentRows.map((row) => {
                  const o = row?.outcome || {};
                  const again = callAgain(o);
                  const parent = row?.disposition?.parent ? nameById.get(String(row.disposition.parent)) : '';
                  return (
                    <tr key={row?._id}>
                      <td className="cx-out-name">
                        <b style={{ '--dispo': row?.disposition?.colorCode || undefined } as CSSProperties}>
                          {row?.disposition?.name || 'Unnamed outcome'}
                        </b>
                        {row?.disposition?.description ? (
                          <span className="cx-health">{row.disposition.description}</span>
                        ) : null}
                      </td>
                      {hasParents ? (
                        <td className="cx-out-small">{parent || (row?.disposition?.parent ? 'A removed outcome' : 'Top level')}</td>
                      ) : null}
                      <td>
                        <Tag tone={(COUNTS_AS[String(o?.countsAs || '').toUpperCase()] || COUNTS_AS.NEUTRAL).tone as any}>
                          {(COUNTS_AS[String(o?.countsAs || '').toUpperCase()] || COUNTS_AS.NEUTRAL).text}
                        </Tag>
                      </td>
                      <td className="cx-out-yn">
                        <Yn on={Boolean(o?.endsLead)} label="Stop calling the person" />
                      </td>
                      <td className="cx-out-yn">
                        <Yn on={Boolean(o?.stopNumber || o?.endsLead)} label="Stop calling this number" />
                      </td>
                      <td className="cx-out-yn">
                        <Yn on={Boolean(o?.rightParty)} label="Right person reached" />
                      </td>
                      <td className="cx-out-small">
                        {again.text}
                        {again.sub ? <span className="cx-health">{again.sub}</span> : null}
                      </td>
                      <td className="cx-out-yn">
                        <Yn on={Boolean(o?.addsToDnc)} label="Add to do-not-call" />
                      </td>
                      <td className="cx-out-yn">
                        <Yn on={Boolean(o?.noteRequired)} label="Note required" />
                      </td>
                      <td>
                        <div className="cx-acts">
                          <IconAction
                            icon={Pencil}
                            label={`Edit ${row?.disposition?.name || 'outcome'}`}
                            reason={editReason}
                            onClick={() => setModalState({ isModalOpen: true, selectedCampaign: row })}
                          />
                          <IconAction
                            icon={Trash2}
                            label={`Delete ${row?.disposition?.name || 'outcome'}`}
                            reason={editReason}
                            onClick={() => setShowDeleteConfirmation(row)}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <div className="cx-foot">
          <span>
            Picking an outcome does what its row says. The rules are kept by the campaign service once its
            update is installed; until then an outcome is saved by name only.
          </span>
          {total > rows.length ? <span>The first {rows.length} of {total} outcomes are shown.</span> : null}
        </div>
      </Card>

      <Card
        className="cx-gap"
        title="Set by the system"
        icon={Cog}
        right="When no person answers, the dialler records the outcome itself"
      >
        <div className="cx-tblwrap">
          <table className="cx-tbl cx-out-tbl">
            <thead>
              <tr>
                <th>Result</th>
                <th>What happens</th>
                <th>Attempts</th>
              </tr>
            </thead>
            <tbody>
              {SYSTEM_RESULTS.map((r) => (
                <tr key={r.name}>
                  <td>
                    <b>{r.name}</b>
                  </td>
                  <td className="cx-out-what">{r.what}</td>
                  <td>
                    <Tag tone={r.tone}>{r.attempts}</Tag>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="cx-foot cx-out-foot">
          <span>
            Each campaign sets these in its Settings › Wait by outcome. A new campaign starts with{' '}
            <b>
              {DEFAULT_ATTEMPTS} {DEFAULT_ATTEMPTS === 1 ? 'attempt' : 'attempts'} per person
            </b>
            {DEFAULT_WAIT ? (
              <>
                {' '}
                and a default wait of <b>{DEFAULT_WAIT}</b>
              </>
            ) : null}
            , with no wait set for any single result.
          </span>
        </div>
        {systemRows.length ? (
          <div className="cx-card-b cx-out-sysnames">
            <p className="cx-ruleh" style={{ marginTop: 0 }}>
              Recorded on calls under these names · set by the system, can't be changed
            </p>
            <ul>
              {systemRows.map((row) => (
                <li key={row?._id}>
                  <b>{row?.disposition?.name || 'Unnamed'}</b>
                  {row?.disposition?.description ? <span>{row.disposition.description}</span> : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </Card>

      {modalState?.isModalOpen && (
        <DispositionModal
          modalState={modalState?.isModalOpen}
          setModalState={() => setModalState({ isModalOpen: false, selectedCampaign: null })}
          editdata={modalState?.selectedCampaign}
        />
      )}

      {!!showDeleteConfirmation && (
        <AlertConfirm
          {...{
            className: 'mcm-campaign-admin-dialog',
            headerText: 'Delete this outcome?',
            descriptionTextComp: (
              <div className="text-md">
                “{showDeleteConfirmation?.disposition?.name || 'This outcome'}” will no longer be offered to agents.
              </div>
            ),
            apiLoading: isPendingDeleteCampaign,
            onConfirm: () => {
              mutateDeleteDisposition({ uuid: showDeleteConfirmation?._id });
            },
            open: !!showDeleteConfirmation,
            setOpen: () => {
              setShowDeleteConfirmation(null);
            },
          }}
        />
      )}
    </CxPage>
  );
};

export default DispositionsList;
