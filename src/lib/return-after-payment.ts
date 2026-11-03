/* Coming back to what you were doing after adding credits or a card.

   Adding credits (or a card) happens on the Billing › Credit & payment page, away
   from the dialog that needed it. Before leaving, the dialog leaves a note here
   (what it was, and what was typed). When the payment succeeds the page marks the
   note finished and sends the person back; the screen they left finds the note and
   puts them where they were. A note that is never finished (they only looked, or
   walked away) is ignored and dropped after half an hour, so it can never open a
   dialog out of the blue.

   Kept in sessionStorage: it belongs to this tab and goes when the tab does. */

const KEY = 'mcm:resume-after-payment';
const TTL_MS = 30 * 60 * 1000;

export type ResumeKind = 'licensing-dialog' | 'add-people';

export interface Resume {
  kind: ResumeKind;
  /* The screen to go back to. */
  path: string;
  /* What to put back: the dialog and its inputs, or the Add people draft. */
  payload: unknown;
  at: number;
  done?: boolean;
}

const read = (): Resume | null => {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const r = JSON.parse(raw) as Resume;
    if (!r || typeof r.at !== 'number' || Date.now() - r.at > TTL_MS) {
      sessionStorage.removeItem(KEY);
      return null;
    }
    return r;
  } catch {
    return null;
  }
};

export const rememberResume = (r: Omit<Resume, 'at' | 'done'>): void => {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ ...r, at: Date.now() }));
  } catch {
    /* storage is a convenience; without it the person starts again */
  }
};

/* The payment went through: mark the note finished and say where to go back to. */
export const finishResume = (): string | null => {
  const r = read();
  if (!r) return null;
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ ...r, done: true }));
  } catch {
    return null;
  }
  return r.path;
};

/* The screen that was left asks for its note. Only a finished one of its own kind is handed over, once. */
export const takeResume = (kind: ResumeKind): Resume | null => {
  const r = read();
  if (!r || !r.done || r.kind !== kind) return null;
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
  return r;
};

export const hasPendingResume = (kind: ResumeKind): boolean => {
  const r = read();
  return !!r && r.kind === kind;
};
