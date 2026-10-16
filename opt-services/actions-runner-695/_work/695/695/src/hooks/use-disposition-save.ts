import type { DialpadSession } from '@/context/dialpad-context';
import { isServerDialed } from '@/lib/campaign-dial-mode';
import { hasAnyAnswer, validateScriptAnswers, type ScriptAnswerProblem } from '@/lib/script-inputs';
import { answersNoteText, saveWithScriptAnswers } from '@/lib/script-answers-save';
import { callbackRequirement } from '@/lib/campaign-callback';
import {
  sipContactField,
  automaticAvailabilityRefresh,
  type DutyForRefresh,
} from '@/lib/ring-contact-payload';
import { AGENT_DUTY_QUERY_KEY } from '@/hooks/use-agent-duty';
import {
  campaignLeadOfSession,
  leadRowFromLiveCalls,
  sessionPartyNumber,
} from '@/components/dialpad/campaign-lead-identity';
import { useDialpad } from '@/hooks/use-dialpad';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { useUser } from '@/hooks/use-user';
import {
  addDispositionInLeadContatc,
  addDispositionInLeadContatcQuietly,
  makeCallQueueAvailable,
  queueDisposition,
  queueDispositionQuietly,
} from '@/services/api';
import { handleAlert } from '@/lib/utils';
import { QueryClientContext } from '@tanstack/react-query';
import { useCallback, useContext, useMemo, useState } from 'react';

/**
 * Saving a call's label (disposition) and moving the agent on.
 *
 * This used to live inside the Dispositions tab's Save button, which meant
 * the only way a label could be saved was by that button while that tab was
 * open. The campaign wrap-up timer needs the same save when it runs out with
 * a label ticked and nothing pressed (live test, 9 Sep: both predictive calls
 * ended with the tick lost), and the timer lives on the ended screen, a
 * different component. So the save is a hook both can call; the tab keeps
 * its list and its button, the ended screen gets the auto-save.
 *
 * What a save does is unchanged: a queue call posts the queue disposition and
 * puts the agent back to Available; a campaign call posts the lead
 * disposition, clears the ended session and asks for the next contact
 * (server-dialled: back to Available and wait; browser-dialled: the campaign
 * card fetches the next lead).
 */

export type DispositionItem = {
  _id?: string;
  disposition?: {
    name?: string;
    /** Two-level outcomes: the _id of the disposition this one sits under, or empty. */
    parent?: string | null;
  } | null;
};

const getHeaderFirstValue = (
  headers: DialpadSession['headers'] | undefined,
  headerName: string,
): string => {
  if (!headers) return '';
  const normalizedHeaderName = headerName.trim().toLowerCase();
  const matchingHeaderEntry = Object.entries(headers).find(
    ([name]) => name.trim().toLowerCase() === normalizedHeaderName,
  );
  if (!matchingHeaderEntry) return '';
  const [, values] = matchingHeaderEntry;
  if (!Array.isArray(values) || values.length === 0) return '';
  return String(values[0] || '').trim();
};

/** The labels this call may be given: the campaign's on a campaign leg, else the queue's. */
export const sessionDispositions = (session: DialpadSession | null): DispositionItem[] => {
  const queueId = String(session?.queueMetaData?.id || '').trim();
  const campaignId = String(session?.campaignMetaData?.id || '').trim();
  const forwardTypeFromHeader = getHeaderFirstValue(session?.headers, 'x-forwardtype')
    .trim()
    .toUpperCase();
  const shouldForceCampaignFromHeader =
    Boolean(queueId && campaignId) && forwardTypeFromHeader === 'CAMPAIGN';

  const queueDispositionList = session?.queueMetaData?.response?.agentDisposition;
  const campaignDispositionList = session?.campaignMetaData?.response?.agentDisposition;

  if (shouldForceCampaignFromHeader && Array.isArray(campaignDispositionList))
    return campaignDispositionList;
  if (Array.isArray(queueDispositionList)) return queueDispositionList;
  if (Array.isArray(campaignDispositionList)) return campaignDispositionList;
  return [];
};

/** The label the agent has ticked on this call but not yet saved, if any. */
export const tickedDisposition = (session: DialpadSession | null): DispositionItem | null => {
  const id = String(session?.dispositionId || '').trim();
  if (!id || session?.dispositionSaved) return null;
  return sessionDispositions(session).find((item) => String(item?._id || '') === id) || null;
};

const wrapupDurationSeconds = (session: DialpadSession | null): number => {
  const queueWrapupTime = Number(session?.queueMetaData?.response?.settings?.wrapup_time ?? 0);
  const campaignWrapupTime = Number(
    session?.campaignMetaData?.response?.dialerSetting?.wrapup_time ?? 0,
  );
  const wrapupTime = queueWrapupTime > 0 ? queueWrapupTime : campaignWrapupTime;
  if (!Number.isFinite(wrapupTime) || wrapupTime <= 0) return 0;
  return Math.floor(wrapupTime);
};

/** Seconds of wrap-up left at `now`, recorded with the label as wrap_time_sec. */
export const wrapupSecondsLeft = (
  session: DialpadSession | null,
  nowTimestampMs: number = Date.now(),
): number => {
  const total = wrapupDurationSeconds(session);
  if (total <= 0) return 0;
  const reference = session?.endedAt || session?.connectedAt || session?.startedAt || 0;
  if (!reference) return total;
  const elapsed = Math.max(0, Math.floor((Math.max(nowTimestampMs, reference) - reference) / 1000));
  return Math.max(0, total - elapsed);
};

/* The post-call availability refresh, once per call.

   campaign-api requires `status` on POST /api/call-queue/agent/status
   (13 Oct 2026: every refresh sent without it was refused 422 "Status is
   required", shown to the agent as a toast on Done), so the body is built by
   `automaticAvailabilityRefresh`, which sends the status that leaves the
   person's duty where it is.

   The same call's refresh can be asked for by the Done press (the save
   hook) and, a moment later, by the wrap-up clock or a second mounted
   wrap-up (nginx, 13 Oct: two refusals one second apart at 10:45:53-54 and
   two at once at 10:12:08). One request per call is enough: a key is
   remembered for a short while and a second ask inside it posts nothing. A
   request that fails forgets its key, so a retry is still possible. */
const AVAILABILITY_REFRESH_WINDOW_MS = 15_000;
const availabilityRefreshedAt = new Map<string, number>();

export const refreshAvailabilityOnce = async (
  key: string,
  body: Record<string, unknown>,
): Promise<unknown> => {
  const now = Date.now();
  const last = availabilityRefreshedAt.get(key);
  if (key && last && now - last < AVAILABILITY_REFRESH_WINDOW_MS) return null;
  if (key) availabilityRefreshedAt.set(key, now);
  try {
    return await makeCallQueueAvailable(body);
  } catch (error) {
    if (key) availabilityRefreshedAt.delete(key);
    throw error;
  }
};

/** Test hook: forget every remembered refresh. */
export const resetAvailabilityRefreshes = () => availabilityRefreshedAt.clear();

/* This person's own duty row, as the header chip last read it, without
   adding a request or a subscription of its own. `null` when it has not been
   read (the refresh then sends "Available", as every join does). */
export const myDutyFromCache = (queryClient: any, userUuid: string): DutyForRefresh => {
  if (!queryClient || !userUuid) return null;
  try {
    const cached: any = queryClient.getQueryData(AGENT_DUTY_QUERY_KEY);
    const rows: any[] = cached?.data?.data?.rows || [];
    return rows.find((row) => String(row?.user_uuid || '') === userUuid) || null;
  } catch {
    return null;
  }
};

/* Sessions a save is running for right now, across every mounted caller, so
   the ended screen's auto-save and a Save press in the same second cannot
   post the label twice. */
const savingSessions = new Set<string>();
/* Sessions whose label has been recorded, with the label, so the same label
   for the same call is never posted twice. Bounded: only the latest few. */
const savedDispositions = new Map<string, string>();
const SAVED_DISPOSITIONS_KEPT = 50;
const rememberSaved = () => {
  while (savedDispositions.size > SAVED_DISPOSITIONS_KEPT) {
    const oldest = savedDispositions.keys().next().value;
    if (oldest === undefined) break;
    savedDispositions.delete(oldest);
  }
};

export const useDispositionSave = () => {
  const {
    clearSession,
    setCampaignContactCards,
    openDialpad,
    isDialpadOpen,
    setActiveCampaign,
    patchSession,
    sipContact,
    activeCampaign,
    joinedCampaignId,
  } = useDialpad();
  const { socketEventsManager, liveCalls } = useSocketEvents();
  const { user } = useUser();
  /* Read, never required: a screen rendered without the provider still saves. */
  const queryClient = useContext(QueryClientContext);
  const userDetailsPayload = useMemo(
    () => ({
      first_name: String(user?.user_info?.first_name || user?.first_name || '').trim(),
      last_name: String(user?.user_info?.last_name || user?.last_name || '').trim(),
      email: String(user?.user_info?.email || user?.email || '').trim(),
      extension: String(user?.user_info?.extension || '').trim(),
      user_uuid: String(user?.uuid || '').trim(),
      company_uuid: String(user?.company_info?.uuid || user?.company_uuid || '').trim(),
      domain: String(user?.sip_credentials?.domain || user?.user_info?.domain || '').trim(),
      role: String(user?.role || user?.user_info?.role || '').trim(),
      caller_id: String(user?.user_info?.caller_id || user?.caller_id || '').trim(),
    }),
    [user],
  );
  const currentUserUuid = user?.uuid || '';
  const currentCompanyUuid = user?.company_info?.uuid || '';
  const [isSaving, setIsSaving] = useState(false);
  /* Script questions still unanswered (or answered badly) when the save was
     asked for. The label cannot be saved over a required question left blank. */
  const [answerProblems, setAnswerProblems] = useState<ScriptAnswerProblem[]>([]);
  /* Set when the outcome the agent picked promises the customer another call
     and no time has been booked for it. On 11 Sep two leads were labelled
     "Call Back Later" with no date: the label saved, no callback was created,
     and the dialer simply retried them two minutes later. */
  const [callbackProblem, setCallbackProblem] = useState<string>('');

  /**
   * Save `disposition` on `session`. Resolves true when the label was
   * recorded (the session is cleared and the next contact asked for), false
   * when nothing was saved: no label, a script problem (reported through
   * `answerProblems`), an outcome that promises a callback with no time
   * booked (reported through `callbackProblem`), a session that is neither
   * queue nor campaign, or a
   * request that failed.
   */
  const save = useCallback(
    async (session: DialpadSession | null, disposition: DispositionItem | null): Promise<boolean> => {
      if (!session || !disposition) return false;
      const sessionId = String(session.id || '').trim();
      if (!sessionId || savingSessions.has(sessionId)) return false;

      const queueId = String(session.queueMetaData?.id || '').trim();
      const forwardTypeFromHeader = getHeaderFirstValue(session.headers, 'x-forwardtype')
        .trim()
        .toUpperCase();
      /* A call the dialler delivers comes through the campaign's own QUEUE
         (X-ForwardType: CAMPAIGN, X-ForwardValue: the campaign's queue), so
         it always has queue metadata. When the campaign was not also attached
         to the session, it was saved as a queue call: on 13 Oct (ext 7242,
         10:46:42) the outcome went to the campaign's queue with no
         campaignNumberId and never reached the lead. A campaign leg is a
         campaign call: the campaign is taken from the session, the call's
         headers or live row, or - for a CAMPAIGN leg naming none - the
         campaign this tab has joined (the only campaign that can ring it). */
      /* Said by the switch or the dialer, not merely attached metadata: a queue
         call that also carries campaign metadata keeps the queue path. */
      const isCampaignLegCall =
        forwardTypeFromHeader === 'CAMPAIGN' ||
        Boolean(getHeaderFirstValue(session.headers, 'x-campaignuuid')) ||
        String(session.liveCallData?.forward_type || '').toUpperCase() === 'CAMPAIGN';
      const leadLiveRow = isCampaignLegCall
        ? leadRowFromLiveCalls(liveCalls, {
            campaignId: String(session.campaignMetaData?.id || joinedCampaignId || ''),
            sipContact,
            extension: String(user?.user_info?.extension || ''),
          })
        : null;
      const campaignLead = campaignLeadOfSession(session, leadLiveRow);
      const campaignId = String(
        session.campaignMetaData?.id ||
          getHeaderFirstValue(session.headers, 'x-campaignuuid') ||
          session.liveCallData?.campaign_uuid ||
          leadLiveRow?.campaign_uuid ||
          (forwardTypeFromHeader === 'CAMPAIGN' ? joinedCampaignId : '') ||
          '',
      ).trim();
      const isCampaignCallSession = Boolean(campaignId) && (isCampaignLegCall || !queueId);
      const isQueueCallSession = !isCampaignCallSession && Boolean(queueId);
      if (!isQueueCallSession && !isCampaignCallSession) return false;

      /* The same label for the same call is recorded once. A second press
         after a save that went through (the availability refresh used to fail
         with 422 and hold the screen, so the agent pressed Done again: two
         saves 15 s apart, 13 Oct) moves on without posting it again. */
      const dispositionKey = String(disposition?._id || disposition?.disposition?.name || '');
      if (dispositionKey && savedDispositions.get(sessionId) === dispositionKey) {
        clearSession(sessionId);
        return true;
      }

      /* What the agent filled into the script, cleaned against the questions
         it asked. A required question left blank stops the save here, with the
         question named, rather than saving a label over a half-done script. */
      const scriptCheck = validateScriptAnswers(
        Array.isArray(session.scriptInputs) ? session.scriptInputs : [],
        session.scriptAnswers || {},
      );
      setAnswerProblems(scriptCheck.problems);
      if (scriptCheck.problems.length) return false;

      /* An outcome that promises another call needs the time of that call.
         Without it campaign-api never writes CALLBACK_SCHEDULED and the lead
         is a plain retry - which is exactly what the label said it was not. */
      const callbackCheck = callbackRequirement({
        dispositionName: disposition.disposition?.name,
        callbackAt: session.callbackScheduledAt,
      });
      setCallbackProblem(callbackCheck.satisfied ? '' : callbackCheck.message);
      if (!callbackCheck.satisfied) return false;
      const scriptAnswers = hasAnyAnswer(scriptCheck.answers) ? scriptCheck.answers : null;
      /* Which script was open, so the answers report can find this call. Sent
         only when it is a real id; the server ignores anything else. */
      const openScriptId = String(session.scriptId || '').trim();
      const scriptRef = /^[0-9a-fA-F]{24}$/.test(openScriptId) ? { scriptId: openScriptId } : {};

      /* If the server refuses `script_answers` (see script-answers-save.ts),
         the answers go on the call as a note instead. The note route checks
         every field below as a non-empty string, so it is offered only when
         all of them are there. */
      const answerNoteText = scriptAnswers
        ? answersNoteText(scriptAnswers, Array.isArray(session.scriptInputs) ? session.scriptInputs : [])
        : '';
      const noteAuthor = `${user?.user_info?.first_name || ''} ${user?.user_info?.last_name || ''}`.trim();
      const noteExtension = String(user?.user_info?.extension || '').trim();
      const noteUser = String(user?.uuid || '').trim();
      const answersNote =
        answerNoteText && noteAuthor && noteExtension && noteUser
          ? {
              note: answerNoteText,
              name: noteAuthor,
              extension: noteExtension,
              user_uuid: noteUser,
              createdAt: new Date().toISOString(),
            }
          : null;
      const reportSaveError = (text: string) => handleAlert({ text, type: 'error' });

      const currentWrapupSnapshot = wrapupSecondsLeft(session);
      const dispositionName = disposition.disposition?.name || '';
      const userName =
        `${user?.user_info?.first_name || ''} ${user?.user_info?.last_name || ''}`.trim();
      /* The customer's number - on a call the dialler put through, the
         session's remote party is the campaign's own number, so the lead's is
         read off the call (campaign-lead-identity.ts). */
      const contactPhone = sessionPartyNumber(session, leadLiveRow);

      savingSessions.add(sessionId);
      setIsSaving(true);
      try {
        let shouldClearAllSessions = true;

        if (isQueueCallSession) {
          const queuePayload = {
            disposition: {
              disposition: dispositionName,
              name: userName,
              extension: user?.user_info?.extension || '',
              uuid: user?.uuid || '',
              createdAt: new Date().toISOString(),
              _id: queueId,
            },
            contactName: '',
            contactPhone,
            sipCallId:
              getHeaderFirstValue(session.headers, 'x-cid') ||
              getHeaderFirstValue(session.headers, 'call-id') ||
              session.liveCallData?.sip_call_id ||
              session.id ||
              '',
            source: 'QUEUE',
            serviceDetail: {
              name: session.queueMetaData?.response?.name || '',
              type: 'QUEUE',
              uuid: queueId,
            },
            wrap_time_sec: currentWrapupSnapshot,
            queueUuid: queueId,
            ...(scriptAnswers ? { script_answers: scriptAnswers } : {}),
            ...scriptRef,
          };

          await saveWithScriptAnswers(
            (body, quiet) => (quiet ? queueDispositionQuietly(body) : queueDisposition(body)),
            queuePayload,
            answersNote,
            reportSaveError,
          );
          /* Labelled: wrap-up modes that let a labelled call be left early now can. */
          patchSession(sessionId, { dispositionSaved: true });
          if (dispositionKey) {
            savedDispositions.set(sessionId, dispositionKey);
            rememberSaved();
          }
          /* The label is recorded; a refused availability refresh must not
             report the save as failed and hold the screen for a second save. */
          try {
            await refreshAvailabilityOnce(`queue:${sessionId}:${queueId}`, {
              queue_uuid: queueId,
              ...automaticAvailabilityRefresh(myDutyFromCache(queryClient, String(user?.uuid || ''))),
            });
          } catch (error) {
            console.error('Queue availability refresh after the label failed', error);
          }
          console.log('Queue disposition saved', queuePayload);
        } else if (isCampaignCallSession) {
          const campaignNumberId = campaignLead.leadId;
          const contactId = campaignLead.contactId;
          const campaignName =
            session.campaignMetaData?.response?.name ||
            session.liveCallData?.campaign_name ||
            (campaignId === String(activeCampaign?._id || '') ? activeCampaign?.name : '') ||
            '';
          const campaignType =
            session.campaignMetaData?.response?.dialMethod ||
            session.liveCallData?.campaign_type ||
            getHeaderFirstValue(session.headers, 'x-campaigntype') ||
            (campaignId === String(activeCampaign?._id || '') ? activeCampaign?.dialMethod : '') ||
            'CAMPAIGN';
          const contactName =
            campaignLead.name ||
            session.liveCallData?.contact_name ||
            `${session.contactInfo?.name?.first || ''} ${session.contactInfo?.name?.last || ''}`.trim() ||
            session.remoteName ||
            '';
          const campaignPayload = {
            disposition: {
              disposition: dispositionName,
              name: userName,
              extension: user?.user_info?.extension || '',
              uuid: user?.uuid || '',
              createdAt: new Date().toISOString(),
              _id: String(disposition?._id || '').trim(),
            },
            contactId,
            contactName,
            contactPhone,
            sipCallId:
              session.liveCallData?.sip_call_id ||
              getHeaderFirstValue(session.headers, 'x-cid') ||
              getHeaderFirstValue(session.headers, 'call-id') ||
              session.id ||
              '',
            source: 'LEAD',
            serviceDetail: {
              name: campaignName,
              type: campaignType,
              uuid: campaignId,
            },
            wrap_time_sec: currentWrapupSnapshot,
            campaignNumberId,
            /* Saved with the call and merged onto the lead (campaign-api). */
            ...(scriptAnswers ? { script_answers: scriptAnswers } : {}),
            ...scriptRef,
          };

          await saveWithScriptAnswers(
            (body, quiet) => (quiet ? addDispositionInLeadContatcQuietly(body) : addDispositionInLeadContatc(body)),
            campaignPayload,
            answersNote,
            reportSaveError,
          );
          console.log('Campaign disposition saved', campaignPayload);
          patchSession(sessionId, { dispositionSaved: true });
          if (dispositionKey) {
            savedDispositions.set(sessionId, dispositionKey);
            rememberSaved();
          }

          const campaignDialMethod = String(campaignType || '')
            .trim()
            .toUpperCase();
          const isPredictiveCampaign = isServerDialed(campaignDialMethod);
          const shouldFetchNextContact =
            (campaignDialMethod === 'PROGRESSIVE' ||
              campaignDialMethod === 'PREVIEW' ||
              isPredictiveCampaign) &&
            !!socketEventsManager &&
            !!campaignId &&
            !!currentUserUuid &&
            !!currentCompanyUuid;

          if (shouldFetchNextContact) {
            try {
              clearSession(sessionId);
              if (isPredictiveCampaign) {
                socketEventsManager.emit(
                  'campaign-system-events',
                  {
                    body: {
                      campaignId,
                      queue:
                        session.liveCallData?.queue ||
                        session.campaignMetaData?.response?.queue ||
                        '',
                      user_uuid: currentUserUuid,
                      userDetail: userDetailsPayload,
                    },
                  },
                  (res: any) => {
                    const firstLevel = Array.isArray(res) ? res[0] : null;
                    const eventPayload = Array.isArray(firstLevel) ? firstLevel[0] : firstLevel;
                    const campaignStatusFromEvent = String(eventPayload?.campaignStatus || '')
                      .trim()
                      .toUpperCase();
                    if (['COMPLETED', 'COMPLETE', 'PAUSE'].includes(campaignStatusFromEvent)) {
                      setCampaignContactCards([]);
                      setActiveCampaign((prev: any) => ({
                        ...(prev || {}),
                        manualStatus: campaignStatusFromEvent,
                      }));
                      return;
                    }
                    console.log('campaign-system-events response:', res);
                  },
                );

                const availabilityResponse = await refreshAvailabilityOnce(
                  `campaign:${sessionId}:${campaignId}`,
                  {
                    campaign_uuid: campaignId,
                    ...automaticAvailabilityRefresh(
                      myDutyFromCache(queryClient, String(user?.uuid || '')),
                    ),
                    ...sipContactField(sipContact),
                  },
                );
                console.log('makeCallQueueAvailable response:', availabilityResponse);

                if (!isDialpadOpen) {
                  openDialpad('maxi');
                }
              } else {
                setCampaignContactCards([]);
                setActiveCampaign((prev: any) => {
                  const currentStatus = String(
                    prev?.manualStatus || prev?.campaignStatus || '',
                  ).toUpperCase();
                  if (['COMPLETED', 'COMPLETE', 'PAUSE'].includes(currentStatus)) return prev;

                  return {
                    ...(prev || {}),
                    manualStatus: 'PROCESSING',
                    nextContactDelayMs: undefined,
                    deferredNextAction: null,
                  };
                });
                if (!isDialpadOpen) {
                  openDialpad('maxi');
                }
              }
              shouldClearAllSessions = false;
            } catch (error) {
              console.error('Failed to fetch campaign contacts after disposition save', error);
            }
          }
        }

        if (shouldClearAllSessions) {
          clearSession(sessionId);
        }
        return true;
      } catch (error) {
        console.error('Failed to save disposition', error);
        return false;
      } finally {
        savingSessions.delete(sessionId);
        setIsSaving(false);
      }
    },
    [
      clearSession,
      currentCompanyUuid,
      currentUserUuid,
      isDialpadOpen,
      openDialpad,
      patchSession,
      queryClient,
      activeCampaign,
      joinedCampaignId,
      liveCalls,
      setActiveCampaign,
      setCampaignContactCards,
      sipContact,
      socketEventsManager,
      user,
      userDetailsPayload,
    ],
  );

  return { save, isSaving, answerProblems, callbackProblem };
};
