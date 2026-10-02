/* What can be done to a number from its row in the numbers table, and what the
 * row says about a fax line.
 *
 * WHY THIS IS OUT OF THE TABLE. The rules below used to live inside the Action
 * cell as six arrays built in the render. They were right for the number that
 * cell was written for - a voice number that rings somebody - and nothing made
 * anyone ask what they meant for a number that does not take calls. The first
 * fax line on the live site showed what they meant: a "Not routed" warning, a
 * dash where its destination should be, "None" for its features, and no
 * actions at all, because the only actions a fax row was ever given were the
 * assignment ones and the label editor, and each was gated on something a fax
 * line does not have.
 *
 * Out here the question "which actions, for which row" is a function of the
 * row and the permissions, and it has a test (tests/number-row-actions-test.cjs).
 *
 * WHAT A FAX LINE IS OFFERED, AND WHY NOT MORE. Each action is a call to an
 * endpoint, and the endpoints were read (default-api `routers/didRoute.js`,
 * `routers/faxRoute.js` and the handlers behind them) for what they do to a
 * fax row:
 *
 *   Edit label      PATCH /api/did/:uuid            writes `did_name`, scoped
 *                                                   to the company. Safe.
 *   Reassign /      POST /api/fax/reassign-line     changes whose line it is
 *   Assign                                          and nothing else. A null
 *                                                   person unassigns it.
 *   Release         DELETE /api/did/delete-did/:n   takes the line out of
 *                                                   service and keeps the
 *                                                   number for a time, during
 *                                                   which it can be brought
 *                                                   back (the server says how
 *                                                   long).
 *
 *   NOT offered:
 *   Assign / Swap   POST /api/did/assign-did/:uuid  is for a call number. It
 *                   writes call handling to the person's extension, marks the
 *                   number as included with the plan and can make it the
 *                   person's outgoing caller ID. The server now refuses it for
 *                   a fax line outright; nothing in the portal may call it for
 *                   one.
 *   Remove assignment  POST /api/did/remove-assign-did  is the call number's
 *                   way of taking a number off somebody. A fax line is
 *                   unassigned through Reassign, by choosing nobody.
 *   Set / Update / Remove forwarding, Make main number: a fax line takes no
 *                   calls and cannot be a caller ID.
 *
 * No React and no I/O.
 */

import { canAssignToPerson, canEditLabel, isFaxLine } from './number-labels';

export type NumberRowAction =
  | 'swap-number'
  | 'remove-assignment'
  | 'set-forwarding'
  | 'assign-number'
  | 'update-forwarding'
  | 'remove-forwarding'
  | 'edit-label'
  | 'make-main'
  | 'reassign-fax-line'
  | 'assign-fax-line'
  | 'release';

/** `plan_features.virtual_numbers.action`, as the platform reports it. */
export interface NumberRowPermissions {
  buy?: unknown;
  assign_number?: unknown;
  set_forwarding?: unknown;
  update_forwarding?: unknown;
  remove_forwarding?: unknown;
  release?: unknown;
}

const clean = (value: unknown): string => String(value ?? '').trim();

/** The person a number is assigned to, as the list endpoint joins them on. */
const holderOf = (did: any) => did?.User || did?.user || null;

/** Their name, or '' when the number is not assigned (or the join came back empty). */
export const holderName = (did: any): string => {
  const person = holderOf(did);
  return [clean(person?.first_name), clean(person?.last_name)].filter(Boolean).join(' ');
};

/** Whether somebody holds this number, by the join or by the column under it. */
export const isAssigned = (did: any): boolean =>
  Boolean(holderOf(did)) || Boolean(clean(did?.user_uuid));

/**
 * Whether this number's name can be changed, and why not if not.
 *
 * A fax line is named in its own column (PATCH /api/did/:uuid), which needs
 * nothing but the row to exist. Every other number keeps the older rule in
 * `canEditLabel`, which also guards the fallback that writes the label into the
 * call-handling record - a fallback a fax line must never take, because it
 * would put a call-handling record on a number that takes no calls.
 */
export const canRename = (did: any): { ok: true } | { ok: false; reason: string } => {
  if (isFaxLine(did)) {
    return did?.uuid ? { ok: true } : { ok: false, reason: 'This number has no record to save against.' };
  }
  return canEditLabel(did);
};

/* Whether this person may change whose fax line it is. The server asks for
   both the buy and the assign permission on `reassign-line`, and needs the
   row's own id to name the line. */
const mayMoveFaxLine = (did: any, may: NumberRowPermissions): boolean =>
  Boolean(may.buy) && Boolean(may.assign_number) && Boolean(clean(did?.uuid));

/**
 * The actions this row offers, in the order they are drawn.
 *
 * For a voice number this is the table's long-standing behaviour, moved here
 * unchanged: the same conditions, the same order.
 */
export const numberRowActions = (
  did: any,
  permissions: NumberRowPermissions | null | undefined,
  context: { isMainNumber?: boolean } = {},
): NumberRowAction[] => {
  const may = permissions || {};

  if (isFaxLine(did)) {
    return [
      ...(mayMoveFaxLine(did, may) ? ([isAssigned(did) ? 'reassign-fax-line' : 'assign-fax-line'] as const) : []),
      ...(may.update_forwarding && canRename(did).ok ? (['edit-label'] as const) : []),
      ...(may.release ? (['release'] as const) : []),
    ];
  }

  const assigned = Boolean(holderOf(did));
  const hasCallHandling = Boolean(did?.forward_call_actions);
  const actions: NumberRowAction[] = [];

  /* Swap: the person keeps a number throughout (audit row 1.2). */
  if (assigned && may.assign_number) actions.push('swap-number', 'remove-assignment');

  /* A number goes to one place. The inline link in the Assigned-to column
     already refused a number that routes somewhere; this action did not, and it
     is the door through which two live numbers ended up owned by a person while
     ringing a queue. Same rule, both doors. */
  const canAssign = !assigned && Boolean(may.assign_number) && canAssignToPerson(did).ok;

  if (!hasCallHandling && !assigned) {
    if (may.set_forwarding) actions.push('set-forwarding');
    if (canAssign) actions.push('assign-number');
  }

  if (!assigned && hasCallHandling) {
    if (may.update_forwarding) actions.push('update-forwarding');
    if (may.remove_forwarding) actions.push('remove-forwarding');
  }

  /* Offered wherever a label can actually be kept, assigned or not. The
     permission is the forwarding one because that is the guard on the write. */
  if (canRename(did).ok && may.update_forwarding) actions.push('edit-label');

  /* Only a voice number can be the main number, and only an admin who may set
     forwarding may choose it; the current main number shows a badge instead. */
  if (!context.isMainNumber && may.set_forwarding) actions.push('make-main');

  if (may.release) actions.push('release');

  return actions;
};

/**
 * What the "Forwarded to" cell says for a fax line.
 *
 * It used to say "--", which reads as "nothing happens to this number". What
 * happens is that its faxes arrive in one person's Inbox, and that is the thing
 * an admin looking at the row wants to know - above all when it is nobody's.
 */
export const faxLineDestination = (did: any): { text: string; assigned: boolean } => {
  const name = holderName(did);
  if (name) return { text: `Faxes go to ${name}'s Inbox`, assigned: true };
  /* Held by somebody whose name did not come with the row. */
  if (isAssigned(did)) return { text: "Faxes go to its owner's Inbox", assigned: true };
  return { text: 'Not assigned to anyone, so its faxes reach no Inbox', assigned: false };
};

/* How long a released number can be brought back for, as the server says it
   (`cooling_off_days` on `GET /api/did/pending-release`). Null when it has not
   said: the sentences below are then written without a figure - a number of
   days is not kept in the portal to fall back on. */
export const coolingOffDaysOf = (answer: unknown): number | null => {
  const a = answer as any;
  const raw = a?.data?.data?.result?.cooling_off_days ?? a?.data?.result?.cooling_off_days ?? a?.result?.cooling_off_days ?? a?.cooling_off_days;
  if (raw === null || raw === undefined || raw === '') return null;
  const days = Number(raw);
  return Number.isFinite(days) && days > 0 ? Math.floor(days) : null;
};

const daysWords = (days: number) => `${days} ${days === 1 ? 'day' : 'days'}`;

/* "For 30 days ... After 30 days ..." - or the same two sentences with no
   figure in them. */
const bringBackWindow = (coolingOffDays: number | null | undefined) =>
  typeof coolingOffDays === 'number' && coolingOffDays > 0
    ? { during: `For ${daysWords(coolingOffDays)}`, after: `After ${daysWords(coolingOffDays)}` }
    : { during: 'For a limited time', after: 'After that' };

/**
 * What the Release dialog says.
 *
 * Releasing any number - a call number or a fax line - does the same thing on
 * the server (docs/FAX-ROUND-3.md, A2): it is taken out of service at once and
 * kept for a number of days, during which it can be brought back from the
 * Released tab. So the dialog says what stops, and what can and cannot be done
 * afterwards.
 *
 * It does not say on what date the carrier gets the number back, and it does
 * not say that bringing it back will work: the server checks with the carrier
 * first, and refuses when the number is gone or has been given out again.
 *
 * A call number used to have to be unassigned and unrouted before it could be
 * released. The server takes it off whoever has it and clears its call
 * handling itself now, so nothing blocks the dialog; it says that this is what
 * will happen instead.
 *
 * A fax line says two things more, as it always has. Whoever holds the line
 * loses it at once - they are named, since the person releasing is rarely the
 * person faxing. And the licence the line was using is spare again, which is
 * not the same as no longer paid for: it is billed until it is removed on the
 * Add-ons page.
 *
 * `coolingOffDays` is the server's figure; without it the sentences carry no
 * number of days.
 */
export const releaseConfirmation = (did: any, coolingOffDays?: number | null): string => {
  const window = bringBackWindow(coolingOffDays);

  if (isFaxLine(did)) {
    const number = clean(did?.did_number) || 'this fax number';
    const name = holderName(did);
    const loses = name
      ? `${name} loses this fax line at once and can no longer send or receive faxes on it.`
      : isAssigned(did)
        ? 'The person it is assigned to loses this fax line at once and can no longer send or receive faxes on it.'
        : 'Nobody is assigned to it at the moment.';
    return (
      `Release ${number}? ${loses} ` +
      `${window.during} it can be brought back from Numbers \u203a Released \u2014 unassigned. ` +
      `${window.after} it cannot be brought back. ` +
      'Its fax licence becomes spare, and is still billed until you remove it on the Add-ons page.'
    );
  }

  const number = clean(did?.did_number) || 'this number';
  return (
    `Release ${number}? It stops working straight away: it is taken off whoever has it, loses its call handling and is nobody\u2019s caller ID. ` +
    `${window.during} it can be brought back from Numbers \u203a Released \u2014 unassigned and with no call handling. ` +
    `${window.after} it cannot be brought back.`
  );
};

/** What is said once a release has happened, when the server sent no sentence of its own. */
export const RELEASED_TEXT = 'Number released. It can be brought back from Numbers \u203a Released for a limited time.';

/* ---- the Released tab ------------------------------------------------------- */

/** The sentence over the numbers that can still be brought back. */
export const pendingReleaseIntro = (coolingOffDays: number | null | undefined): string => {
  const window = bringBackWindow(coolingOffDays);
  return typeof coolingOffDays === 'number' && coolingOffDays > 0
    ? `A released number can be brought back for ${daysWords(coolingOffDays)}. It comes back unassigned, with no call handling. ${window.after} it cannot be brought back.`
    : 'A released number can be brought back for a limited time - each row says how long it has left. It comes back unassigned, with no call handling. After that it cannot be brought back.';
};

/* How long a row has left, from the server's `days_left`. A row without one
   says so; it is not given a number of days from here. */
export const daysLeftText = (daysLeft: unknown): string => {
  if (daysLeft === null || daysLeft === undefined || daysLeft === '') return 'Not said';
  const days = Number(daysLeft);
  if (!Number.isFinite(days)) return 'Not said';
  if (days <= 0) return 'Less than a day';
  return `${daysWords(Math.floor(days))} left`;
};

/**
 * What to say when a number could not be brought back, and whether the list
 * should be read again.
 *
 * The server's sentence is given as it came - it says which of four things
 * happened: the number is not there (404), the carrier no longer has it or it
 * has been given out again (409), or the carrier could not be asked just now
 * (503, when nothing was changed and trying again is right). After a 404 or a
 * 409 the row on screen is no longer true, so the list is read again.
 */
export const undoReleaseFailure = (error: unknown): { text: string; refetch: boolean } => {
  const response = (error as any)?.response;
  const status = Number(response?.status);
  const said = clean(response?.data?.message ?? response?.data?.error?.message);
  return {
    text: said || 'The number could not be brought back. Nothing was changed.',
    refetch: status === 404 || status === 409,
  };
};

/**
 * What to say when a release did not happen.
 *
 * The one thing the reader must come away with is that the number is still
 * theirs and still billed - a failed release that reads like a success leaves
 * a company paying for a number it believes it gave up. The server's own
 * message is added when there is one, after ours rather than instead of it:
 * a carrier error on its own ("HTTP 404") tells an admin nothing.
 *
 * A 404 is the other way round: the server is saying the number is not on the
 * account at all, so "still on your account" would contradict it. Its
 * sentence is given as it came. So is a 403: the server checks that the person
 * may release numbers, and says so in its own words when they may not.
 */
export const releaseFailure = (did: any, serverMessage?: unknown, status?: number): string => {
  const detail = clean(serverMessage);
  if (status === 404) return `${detail || 'That number is not on this account.'} Nothing was released.`;
  if (status === 403) return `${detail || 'You do not have permission to release numbers.'} Nothing was released.`;
  if (isFaxLine(did)) {
    const number = clean(did?.did_number) || 'The fax number';
    return `${number} was NOT released. It is still on your account, and nothing about it has changed.${detail ? ` (${detail})` : ''}`;
  }
  return (
    detail ||
    'The number could not be released with the carrier. It has NOT been given back - please try again.'
  );
};

/* ---- whose fax line it is ------------------------------------------------- */

/** The choice that takes a fax line off whoever has it. */
export const FAX_LINE_NOBODY = '__nobody__';

/**
 * The body of `POST /api/fax/reassign-line`.
 *
 * `assign_to_user_uuid` is always sent. The server takes a line off somebody
 * only for an explicit null and refuses a body without the field, so that a
 * slip on this side can never unassign a line by leaving something out.
 */
export const reassignFaxLineBody = (
  did: any,
  choice: string,
): { uuid: string; assign_to_user_uuid: string | null } => ({
  uuid: clean(did?.uuid),
  assign_to_user_uuid: choice === FAX_LINE_NOBODY ? null : clean(choice),
});

/** What the reassign dialog says before anything is changed. */
export const reassignFaxLineIntro = (did: any): string => {
  const number = clean(did?.did_number) || 'This fax line';
  const name = holderName(did);
  const now = name
    ? `${number} is ${name}'s fax line.`
    : isAssigned(did)
      ? `${number} is somebody's fax line.`
      : `${number} is not assigned to anyone, so its faxes reach no Inbox.`;
  return (
    `${now} This changes who it belongs to and nothing else: the number, its label and its licence stay as they are. ` +
    'From then on its faxes arrive in the new person\'s Inbox, and only they can send from it.'
  );
};

/** What is said once the line has changed hands. */
export const reassignedFaxLineText = (did: any, personName: string | null): string => {
  const number = clean(did?.did_number) || 'The fax line';
  return personName
    ? `${number} is now ${personName}'s fax line.`
    : `${number} is no longer assigned to anyone. Its faxes reach no Inbox until it is given to somebody.`;
};
