type WrapupSession = {
  id: string;
  status?: unknown;
  hasAnswered?: boolean;
  startedAt?: number;
  endedAt?: number;
  conferenceData?: any | null;
};

/**
 * SIP and conference events do not arrive atomically. During a merge or warm
 * transfer the browser leg can end shortly before the replacement conference
 * leg is attached. Treating that transport gap as a completed conversation
 * flashes After Call Work over a call that is still running.
 */
export const FINAL_DISCONNECT_SETTLE_MS = 1200;

const terminal = (session: WrapupSession) =>
  ['ended', 'failed'].includes(String(session.status || '').toLowerCase());
const conferenceId = (session: WrapupSession) => String(
  session.conferenceData?.conference_id ||
  session.conferenceData?.conferenceId ||
  session.conferenceData?.confID ||
  session.conferenceData?.confId ||
  '',
).trim().toLowerCase();

/**
 * Return the ended sessions that require after-call work now.
 *
 * A merge terminates the original browser SIP dialog while the conference is
 * still running. That dialog is a transport detail, not a finished customer
 * conversation. Once the conference ends, its most recently ended browser leg
 * represents the one conversation and receives one wrap-up screen.
 */
export const selectWrapupSessionIds = (sessions: WrapupSession[]): string[] => {
  const answeredEnded = sessions.filter((session) => terminal(session) && session.hasAnswered);
  const ordinary = answeredEnded.filter((session) => !conferenceId(session));
  const conferenceIds = new Set(answeredEnded.map(conferenceId).filter(Boolean));
  const selected = [...ordinary];

  conferenceIds.forEach((id) => {
    const conferenceSessions = sessions.filter((session) => conferenceId(session) === id);
    if (conferenceSessions.some((session) => !terminal(session))) return;
    const finalSession = conferenceSessions
      .filter((session) => terminal(session) && session.hasAnswered)
      .sort((left, right) =>
        (right.endedAt || right.startedAt || 0) - (left.endedAt || left.startedAt || 0),
      )[0];
    if (finalSession) selected.push(finalSession);
  });

  return selected
    .sort((left, right) =>
      (left.endedAt || left.startedAt || 0) - (right.endedAt || right.startedAt || 0),
    )
    .map((session) => session.id);
};

/**
 * Return how long the console must wait before it may enter wrap-up.
 *
 * `null` means the conversation is still live (including held, ringing,
 * transferring and conference legs), or there is no answered call to finish.
 * A short settle period lets a replacement leg arrive after merge/transfer.
 */
export const wrapupSettleDelay = (
  sessions: WrapupSession[],
  now = Date.now(),
  settleMs = FINAL_DISCONNECT_SETTLE_MS,
): number | null => {
  if (sessions.some((session) => !terminal(session))) return null;

  const eligibleIds = new Set(selectWrapupSessionIds(sessions));
  if (!eligibleIds.size) return null;

  const latestEnd = sessions.reduce((latest, session) => {
    if (!eligibleIds.has(session.id)) return latest;
    return Math.max(latest, Number(session.endedAt || session.startedAt || 0));
  }, 0);

  return Math.max(0, settleMs - Math.max(0, now - latestEnd));
};
