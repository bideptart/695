/* Saving a call's script answers through a server that may not take them.
 *
 * The wrap-up save (campaign-api notes-disposition/save, and the queue's own
 * route) is checked by Joi with no unknown keys allowed. The build of
 * campaign-api on 695 (Oct 2026) does not list `script_answers` or `scriptId`,
 * so a save that carries either is refused whole with 422 '"scriptId" is not
 * allowed' - the label is lost along with the answers. Until the server is
 * updated (server/services-104/apply-script-answers.sh) the save:
 *
 *   1. sends the answers as before, quietly;
 *   2. if the server names either key as not allowed, sends again without
 *      both, and puts the answers into a note on the call instead - a
 *      note is a field the server does accept, kept on the call and on the
 *      lead ("Script answers - Renewal interest: Yes; ...");
 *   3. remembers the refusal for the rest of the page's life, so the next
 *      save goes straight to (2).
 *
 * Any other error is reported and thrown exactly as before. Once the server
 * takes the keys, step 1 succeeds and nothing else changes. */

import { answersToRows, type ScriptInputNode } from '@/lib/script-inputs';

export const OPTIONAL_SCRIPT_KEYS = ['script_answers', 'scriptId'] as const;

/* Keys this page has seen the server refuse. Reset by a reload. */
const refused = new Set<string>();
export const forgetRefusedKeys = (): void => refused.clear();
export const refusedKeys = (): string[] => [...refused];

/* The keys a Joi 422 names as not allowed. */
export const notAllowedKeys = (error: any): string[] => {
  if (Number(error?.response?.status) !== 422) return [];
  const message = String(error?.response?.data?.error?.message || error?.response?.data?.message || '');
  return [...message.matchAll(/"([A-Za-z_][\w.]*)" is not allowed/g)].map((m) => m[1]);
};

export const errorText = (error: any): string =>
  String(
    error?.response?.data?.message ||
      error?.response?.data?.error?.message ||
      (error?.response?.status ? `Something went wrong (${error.response.status}). Please retry in a moment.` : '') ||
      error?.message ||
      'The outcome could not be saved.',
  );

/* The answers as one note: "Script answers - Question: answer; ...". */
export const answersNoteText = (answers: unknown, inputs: ScriptInputNode[] = []): string => {
  const rows = answersToRows(answers, inputs);
  if (!rows.length) return '';
  return `Script answers — ${rows.map((row) => `${row.label}: ${row.text}`).join('; ')}`.slice(0, 2000);
};

type Body = Record<string, any>;

/**
 * Send `payload`; if the server refuses the optional script keys, send it
 * again without them and with `note` (when given) carrying the answers.
 * `send(body, quiet)` must not toast on its own when `quiet` is true.
 */
export const saveWithScriptAnswers = async <T,>(
  send: (body: Body, quiet: boolean) => Promise<T>,
  payload: Body,
  note: Body | null,
  report: (message: string) => void,
): Promise<T> => {
  const hadAnswers = Boolean(payload.script_answers);
  const optional = new Set<string>(OPTIONAL_SCRIPT_KEYS.filter((k) => k in payload));
  const shape = (): Body => {
    const body: Body = { ...payload };
    refused.forEach((k) => {
      if (optional.has(k)) delete body[k];
    });
    if (hadAnswers && note && !('script_answers' in body) && !('note' in payload) && !refused.has('note')) {
      body.note = note;
      optional.add('note');
    }
    return body;
  };
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const body = shape();
    const quiet = [...optional].some((k) => k in body);
    try {
      return await send(body, quiet);
    } catch (error) {
      const named = notAllowedKeys(error).filter((k) => optional.has(k) && k in body);
      if (!named.length) {
        if (quiet && Number((error as any)?.response?.status) !== 401) report(errorText(error));
        throw error;
      }
      named.forEach((k) => refused.add(k));
      /* The two keys arrive together in the server update, so a server that
         refuses one refuses the other: drop both now, saving a round trip
         (Joi names only the first unknown key). */
      if (named.some((k) => (OPTIONAL_SCRIPT_KEYS as readonly string[]).includes(k))) {
        OPTIONAL_SCRIPT_KEYS.forEach((k) => refused.add(k));
      }
    }
  }
  return send(shape(), false);
};
