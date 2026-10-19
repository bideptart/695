/* The prototype's personDrawer: one person, their numbers, what we know,
   what happened on their calls, and a note for whoever calls next.

   History is the lead's campaign activity (the same API the old activity
   drawer listed); the note box is the app's existing notes widget, which
   saves through the contact note API. */
import LeadCampaignActions, { type LeadAction } from './lead-campaign-actions';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, CalendarClock, Phone, RotateCcw, ShieldBan } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import NotesWidget from '@/components/notes';
import { getContactCampaignActivty, getScriptAnswers } from '@/services/api';
import { answersToRows } from '@/lib/script-inputs';
import '@/pages/auto-dialer/call-scripts/answers.css';
import { useGetExtensions } from '@/hooks/common';
import { handleAlert, SecondsTohhmmss } from '@/lib/utils';
import { REACH_WORDS, reachOf } from '@/lib/campaign-reach';
import { Btn, Drawer, KV, Modal, Tag, initials } from '@/pages/auto-dialer/shared/cx';
import {
  consentWords,
  fmtWhen,
  personCompany,
  personLists,
  personName,
  personNumbers,
  personState,
  showNumber,
  theirTime,
  theirZone,
} from './lead-people';
import { addPeopleToDnc } from './people-table';

const EXT_PARAMS = { page: 1, limit: 999999, filters: [], search: '', displayType: 'dropdown' as const };

const outcomeOf = (row: any): string => {
  const agent = String(row?.disposition?.disposition ?? '').replace(/_/g, ' ').trim();
  if (agent) return agent[0].toUpperCase() + agent.slice(1).toLowerCase();
  const sys = row?.systemDisposition ?? row?.status;
  if (!sys) return 'Called';
  const reach = reachOf({ status: sys, billsec: row?.billSec, isVoicemail: row?.isVoicemail });
  return reach === 'unclear'
    ? String(sys).replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase())
    : REACH_WORDS[reach].short;
};

const PersonDrawer = ({
  person,
  listName,
  onClose,
  dncReason,
  resetReason,
  bookReason,
}: {
  person: any | null;
  /** The list it was opened from, for the header. */
  listName?: string;
  onClose: () => void;
  dncReason: string;
  resetReason: string;
  bookReason: string;
}) => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [confirmDnc, setConfirmDnc] = useState(false);
  const [leadAction, setLeadAction] = useState<LeadAction | null>(null);
  const id = String(person?._id ?? '');
  const open = Boolean(person);

  const { data: extensions = [] } = useGetExtensions(EXT_PARAMS);
  const history = useQuery({
    queryKey: ['leadContactActivityLists', 'cx-person', id],
    /* Quiet on failure: the drawer says so in its History section. On 10 Oct
       2026 the server's contact service had no campaign-activity route, so
       this request is refused every time - a red toast on every opening of
       the drawer would only repeat that. */
    queryFn: () =>
      getContactCampaignActivty({ page: 1, limit: 20, contact_id: id }, { hideToastOnError: true }),
    select: (r: any) => (r?.data?.data?.result?.rows || []) as any[],
    enabled: open && !!id,
    refetchOnWindowFocus: false,
    retry: false,
  });

  /* What agents answered on campaign scripts for this person, call by call:
     the calls saved against this contact or any of their numbers. Read back
     by campaign-api's call-script/answers; a server without that route
     answers 404, which the section says in words. */
  const answerPhones = personNumbers(person)
    .map((n) => n.number)
    .slice(0, 20);
  const scriptAnswers = useQuery({
    queryKey: ['scriptAnswers', 'person', id, answerPhones.join(',')],
    queryFn: () =>
      getScriptAnswers({
        ...(/^[0-9a-fA-F]{24}$/.test(id) ? { contactIds: [id] } : {}),
        ...(answerPhones.length ? { contactPhones: answerPhones } : {}),
        max_rows: 50,
      }),
    select: (r: any) => (r?.data?.data?.result?.rows || []) as any[],
    enabled: open && (/^[0-9a-fA-F]{24}$/.test(id) || answerPhones.length > 0),
    refetchOnWindowFocus: false,
    retry: false,
  });

  const { mutate: addDnc, isPending: dncPending } = useMutation({
    mutationFn: () => addPeopleToDnc([person]),
    onSuccess: ({ added }) => {
      if (added) handleAlert({ text: 'Added to do-not-call. No campaign will dial this number.', type: 'success' });
      setConfirmDnc(false);
      queryClient.invalidateQueries({ queryKey: ['getGroupContactsById'] });
      /* The drawer holds the row as it was; close it so the fresh row is
         what they see next. */
      if (added) onClose();
    },
  });

  const agentOf = (h: any): string => {
    const direct = String(h?.agentName ?? h?.userName ?? '').trim();
    if (direct) return direct;
    const uid = h?.agentUuid ?? h?.user_uuid ?? h?.userUuid ?? h?.agent_uuid;
    const ext = uid ? (extensions as any[]).find((e) => e?.uuid === uid) : null;
    return ext ? `${ext?.first_name || ''} ${ext?.last_name || ''}`.trim() : '';
  };

  if (!person) return null;

  const name = personName(person) || 'No name';
  const company = personCompany(person);
  const lists = personLists(person);
  const nums = personNumbers(person);
  const main = nums[0]?.number || '';
  const st = personState(person);
  const time = theirTime(main);
  const zone = theirZone(main);
  const isDnc = st.label === 'Do-not-call';
  const lastBy = (() => {
    const ids = Array.isArray(person?.meta?.updatedBy) ? person.meta.updatedBy.filter(Boolean) : [];
    const last = ids[ids.length - 1];
    const ext = (extensions as any[]).find((e) => e?.uuid === last);
    return ext ? `${ext?.first_name || ''} ${ext?.last_name || ''}`.trim() : '';
  })();
  const sub = [company || '', listName || lists.map((l) => l.name).join(', ')].filter(Boolean).join(' · ');

  const callReason = isDnc ? 'This person is on do-not-call.' : !main ? 'There is no number to call.' : '';

  return (
    <>
      <Drawer
        open={open}
        onClose={onClose}
        label={name}
        title={name}
        lead={<div className="cx-lead-bigav">{initials(name === 'No name' ? showNumber(main) : name)}</div>}
        sub={sub || 'In no list'}
        headExtra={
          <span className="cx-lead-headtag">
            <Tag tone={st.tone} title={st.title}>
              {st.label}
            </Tag>
          </span>
        }
        foot={
          <>
            <Btn icon={ShieldBan} tone="danger" reason={dncReason || (isDnc ? 'Already on do-not-call.' : '')} onClick={() => setConfirmDnc(true)}>
              Add to do-not-call
            </Btn>
            <Btn icon={RotateCcw} reason={resetReason} onClick={() => setLeadAction('reset')}>
              Reset attempts
            </Btn>
            <Btn icon={CalendarClock} reason={bookReason} onClick={() => setLeadAction('callback')}>
              Book callback
            </Btn>
            <Btn icon={Phone} tone="good" reason={callReason || resetReason} onClick={() => setLeadAction('callnow')}>
              Call now
            </Btn>
          </>
        }
      >
        <div className="cx-lead-pgrid">
          <div>
            <p className="cx-ruleh" style={{ marginTop: 0 }}>
              Numbers
            </p>
            {nums.length ? (
              nums.map((n, i) => (
                <KV
                  key={n.number}
                  tight
                  k={`${i + 1}. ${n.label}`}
                  v={
                    <span className="cx-lead-mono">
                      {showNumber(n.number)}
                      {i === 0 && isDnc ? (
                        <>
                          {' '}
                          <Tag tone="bad">Blocked</Tag>
                        </>
                      ) : null}
                    </span>
                  }
                />
              ))
            ) : (
              <p className="cx-lead-p cx-lead-quiet">No number on this person.</p>
            )}

            <p className="cx-ruleh">Details</p>
            <KV tight k="Their time" v={time ? `${zone} · ${time}` : 'Not known from the number'} />
            <KV tight k="Email" v={person?.contact?.email || 'Not recorded'} />
            <KV tight k="Company" v={company || 'Not recorded'} />
            <KV tight k="Consent" v={consentWords(person)} />
            <KV tight k="Lists" v={lists.length ? lists.map((l) => l.name).join(', ') : 'In no list'} />
            <KV tight k="Added" v={fmtWhen(person?.createdAt, true) || 'Not recorded'} />
            <KV
              tight
              k="Last changed"
              v={[fmtWhen(person?.updatedAt, true), lastBy ? `by ${lastBy}` : ''].filter(Boolean).join(' ') || 'Not recorded'}
            />
            <KV tight k="Attempts" v={<span className="cx-lead-quiet">Not recorded yet</span>} />
            <KV tight k="Owner" v={<span className="cx-lead-quiet">Not recorded yet</span>} />
          </div>

          <div>
            <p className="cx-ruleh" style={{ marginTop: 0 }}>
              History
            </p>
            {history.isLoading ? (
              <p className="cx-lead-p cx-lead-quiet">Loading…</p>
            ) : history.isError ? (
              <p className="cx-lead-p cx-lead-quiet">
                Their call history isn&rsquo;t available yet — the server does not return it.
              </p>
            ) : (
              <div className="cx-tl">
                {(history.data || []).map((h: any, i: number) => {
                  const talk = Number(h?.billSec) || 0;
                  return (
                    <div className="cx-tli" key={h?._id || h?.sipcallID || i}>
                      <b>
                        Called — {outcomeOf(h).replace(/^./, (c) => c.toLowerCase())}
                        {talk > 0 ? ` · talked ${SecondsTohhmmss(talk)}` : ''}
                      </b>
                      <span>
                        {[fmtWhen(h?.callEndTime || h?.createdAt, true), h?.campaignDetail?.campaignName, agentOf(h)].filter(Boolean).join(' · ') ||
                          'Time not recorded'}
                      </span>
                    </div>
                  );
                })}
                <div className="cx-tli">
                  <b>Added to the leads</b>
                  <span>
                    {[fmtWhen(person?.createdAt, true), person?.meta?.createdByName].filter(Boolean).join(' · ') || 'Time not recorded'}
                  </span>
                </div>
              </div>
            )}
            {!history.isLoading && !history.isError && !(history.data || []).length ? (
              <p className="cx-lead-p cx-lead-quiet">No campaign has called them yet.</p>
            ) : null}
            <Btn small icon={Activity} onClick={() => navigate(`/contact-activity?contactId=${id}&isLeadList=true`)}>
              All activity, recordings and notes
            </Btn>

            <p className="cx-ruleh">Script answers</p>
            {scriptAnswers.isLoading ? (
              <p className="cx-lead-p cx-lead-quiet">Loading…</p>
            ) : scriptAnswers.isError ? (
              <p className="cx-lead-p cx-lead-quiet">
                {Number((scriptAnswers.error as any)?.response?.status) === 404
                  ? 'Saved with each call, but not readable here yet: the campaign service is missing its call-script/answers route (server update apply-script-answers-report.sh).'
                  : 'Their script answers could not be read just now.'}
              </p>
            ) : (scriptAnswers.data || []).length ? (
              <div className="sa-lead">
                {(scriptAnswers.data || []).map((call: any) => {
                  const rowsOf = answersToRows(call?.answers);
                  return (
                    <div className="sa-lead-call" key={call?.id}>
                      <b>{call?.service?.name || 'Campaign call'}</b>
                      <span>
                        {[fmtWhen(call?.at, true), call?.agent?.name, call?.outcome].filter(Boolean).join(' · ') ||
                          'Time not recorded'}
                      </span>
                      <dl className="sa-ans">
                        {rowsOf.map((row) => (
                          <div key={row.key}>
                            <dt>{row.label}</dt>
                            <dd>{row.text}</dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="cx-lead-p cx-lead-quiet">No script answers saved for them yet.</p>
            )}

            <p className="cx-ruleh">Note</p>
            <div className="cx-lead-notes">
              <NotesWidget
                key={id}
                contactId={id}
                extraPayload={{ contactPhone: main }}
                customClass="cx-lead-notes-box"
              />
            </div>
          </div>
        </div>
      </Drawer>
      <LeadCampaignActions
        action={leadAction}
        people={person ? [person] : []}
        onClose={() => setLeadAction(null)}
        onDone={() => {
          /* Call now opens the dialler; the drawer steps aside for it. */
          if (leadAction === 'callnow') onClose();
        }}
      />

      <Modal
        open={confirmDnc}
        onClose={() => setConfirmDnc(false)}
        title="Add to do-not-call"
        width={460}
        foot={
          <>
            <Btn onClick={() => setConfirmDnc(false)}>Cancel</Btn>
            <Btn tone="danger" disabled={dncPending} onClick={() => addDnc()}>
              {dncPending ? 'Adding…' : 'Add to do-not-call'}
            </Btn>
          </>
        }
      >
        <p className="cx-lead-p">
          {showNumber(main)} goes on the company's do-not-call list. No campaign will dial it.
          {nums.length > 1 ? ' Their other numbers are not added.' : ''}
        </p>
      </Modal>
    </>
  );
};

export default PersonDrawer;
