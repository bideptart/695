export type ConferenceSessionLike = {
  id: string;
  conferenceData?: {
    conference_id?: unknown;
  } | null;
};

/**
 * Keep one browser leg as the representative for each conference while
 * preserving every independent live leg. A conference and a separate call
 * can coexist; collapsing the whole stage because one leg has conference data
 * makes the other call impossible to manage.
 */
export const groupLiveSessions = <T extends ConferenceSessionLike>(sessions: T[]) => {
  const conferenceById = new Map<string, T>();
  const independentSessions: T[] = [];

  sessions.forEach((session) => {
    if (!session?.conferenceData) {
      independentSessions.push(session);
      return;
    }
    const conferenceId = String(session.conferenceData.conference_id || '').trim();
    const key = conferenceId || `session:${session.id}`;
    if (!conferenceById.has(key)) conferenceById.set(key, session);
  });

  return {
    conferenceSessions: Array.from(conferenceById.values()),
    independentSessions,
  };
};
