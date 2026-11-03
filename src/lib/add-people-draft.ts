/* Add people, kept for later.

   What was typed and chosen (the people, their plans, how they sign in) is saved in
   this browser when the person presses "Save draft", and offered again the next time
   Add people opens, until it is used or thrown away. Never a password: those are
   blanked, so whoever resumes types them again. Kept for two weeks, then dropped. */

export interface AddPeopleDraft {
  form: unknown;
  step: number;
  planPicks: string[];
  payWith: 'credits' | 'card';
  typeOfPassword: string;
  /* Which flow the step number belongs to: Licensing has five steps, the original four. */
  licensed?: boolean;
}

export interface SavedDraft {
  savedAt: number;
  draft: AddPeopleDraft;
}

const TTL_MS = 14 * 24 * 60 * 60 * 1000;
const keyFor = (userId: string): string => `mcm:add-people-draft:${userId || 'me'}`;

export const loadDraft = (userId: string): SavedDraft | null => {
  try {
    const raw = localStorage.getItem(keyFor(userId));
    if (!raw) return null;
    const d = JSON.parse(raw) as SavedDraft;
    if (!d || typeof d.savedAt !== 'number' || Date.now() - d.savedAt > TTL_MS || !d.draft) {
      localStorage.removeItem(keyFor(userId));
      return null;
    }
    return d;
  } catch {
    return null;
  }
};

export const saveDraft = (userId: string, draft: AddPeopleDraft): boolean => {
  try {
    localStorage.setItem(keyFor(userId), JSON.stringify({ savedAt: Date.now(), draft } satisfies SavedDraft));
    return true;
  } catch {
    return false;
  }
};

export const clearDraft = (userId: string): void => {
  try {
    localStorage.removeItem(keyFor(userId));
  } catch {
    /* nothing to clear */
  }
};

/* How many people a draft holds, for the "Continue" line. */
export const draftPeople = (d: SavedDraft): number => {
  const users = (d.draft.form as { users?: unknown[] } | undefined)?.users;
  return Array.isArray(users) ? users.filter((u) => u && typeof u === 'object' && ((u as Record<string, unknown>).first_name || (u as Record<string, unknown>).email)).length : 0;
};
