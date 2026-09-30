/* Which list did the server just save?
 *
 * Making a lead list is two steps: save the list, then put the people in it.
 * The second step needs the new list's id, and the screens read it straight
 * out of the answer to the first. They looked in two places:
 *
 *     response.data.data.result._id   // never sent
 *     response.data.data._id          // never sent
 *
 * but contact-api answers (ContactRepository.upsertContactGroup, verified on
 * production 16 Sep 2026):
 *
 *     { success: true,
 *       data: { message: "Lead group added successfully.",
 *               created: true,
 *               group: { _id, groupName, type, ... } } }
 *
 * The id is under `group`, so nothing was found and the dialog said "The list
 * was saved but the server did not say which one it is, so the people could
 * not be added to it." The list really was saved - only the people were lost.
 *
 * Reading one fixed path is what made this brittle, so this walks the shapes
 * the two group endpoints have used, newest first, and every one of them is
 * covered by a test. An axios response and a bare body are both accepted.
 */

export type SavedContactGroup = { id: string; name: string };

const idOf = (value: any): string => {
  if (!value || typeof value !== 'object') return '';
  for (const key of ['_id', 'id', 'uuid', 'groupId', 'group_id']) {
    const raw = (value as any)[key];
    /* A Mongo id can arrive as a string or as { $oid: "..." }. */
    const text = typeof raw === 'object' && raw ? raw.$oid : raw;
    if (typeof text === 'string' && text.trim()) return text.trim();
    if (typeof text === 'number') return String(text);
  }
  return '';
};

const nameOf = (value: any): string => {
  if (!value || typeof value !== 'object') return '';
  for (const key of ['groupName', 'name', 'group_name']) {
    const raw = (value as any)[key];
    if (typeof raw === 'string' && raw.trim()) return raw.trim();
  }
  return '';
};

/** Every object the id could reasonably live in, most likely first. */
const candidates = (response: any): any[] => {
  /* Callers pass the axios response; a couple pass the body already. */
  const body = response?.data ?? response;
  const payload = body?.data;
  return [
    payload?.result?.group,
    payload?.group,
    payload?.result,
    payload,
    body?.result?.group,
    body?.group,
    body?.result,
    body,
  ];
};

/** The saved list's id, or '' when the answer truly does not name one. */
export const readSavedContactGroupId = (response: any): string => {
  for (const candidate of candidates(response)) {
    const id = idOf(candidate);
    if (id) return id;
  }
  return '';
};

/** The saved list's id and name; the name falls back to what was typed. */
export const readSavedContactGroup = (response: any, fallbackName = ''): SavedContactGroup => {
  for (const candidate of candidates(response)) {
    const id = idOf(candidate);
    if (id) return { id, name: nameOf(candidate) || fallbackName };
  }
  return { id: '', name: fallbackName };
};
