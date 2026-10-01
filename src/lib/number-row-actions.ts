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
 * endpoint, and the endpoints were read (default-api `routers/didRoute.js` and
 * the handlers behind it) for what they do to a fax row:
 *
 *   Edit label      PATCH /api/did/:uuid            writes `did_name`, scoped
 *                                                   to the company. Safe.
 *   Release         DELETE /api/did/delete-did/:n   gives the number back.
 *
 *   NOT offered:
 *   Assign / Swap   POST /api/did/assign-did/:uuid  also writes call handling
 *                   to the person's extension, sets the number's type to "F"
 *                   (included with the plan - the renewal job never bills it)
 *                   and can make it the person's outgoing caller ID. Wrong for
 *                   a fax line three ways, and one of them is the bill.
 *   Remove assignment  POST /api/did/remove-assign-did  is harmless in itself -
 *                   it clears the owner and nothing else - but it leaves a fax
 *                   line nobody can use, and the only way to give it to anyone
 *                   afterwards is the assign above. A door that only opens one
 *                   way is not offered.
 *   Set / Update / Remove forwarding, Make main number: a fax line takes no
 *                   calls and cannot be a caller ID.
 *
 * So a fax line cannot be moved to another person from this screen yet. That
 * needs a server call that changes whose line it is and nothing else; when one
 * exists, it is added here and `canAssignToPerson` stops refusing fax.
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
  | 'release';

/** `plan_features.virtual_numbers.action`, as the platform reports it. */
export interface NumberRowPermissions {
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

export interface ReleaseConfirmation {
  /** True when the number must be freed up first; the dialog then cannot be confirmed. */
  blocked: boolean;
  text: string;
}

/**
 * What the Release dialog says, and whether it can be confirmed.
 *
 * A voice number has to be unassigned and unrouted first, and is then kept for
 * 30 days - both said as they always were.
 *
 * A fax line is different on both counts. It is released as it stands, because
 * it is always somebody's (the line is the licence) and there is no safe way to
 * take it off them first. And the dialog promises no way back: the number goes
 * to the carrier, which is free to issue it to somebody else. Whoever is about
 * to lose their fax line is named, since the person pressing the button is
 * rarely the person who uses it.
 */
export const releaseConfirmation = (did: any): ReleaseConfirmation => {
  if (isFaxLine(did)) {
    const number = clean(did?.did_number) || 'this fax number';
    const name = holderName(did);
    const loses = name
      ? `${name} will no longer be able to send or receive faxes on it.`
      : isAssigned(did)
        ? 'The person it is assigned to will no longer be able to send or receive faxes on it.'
        : 'Nobody is assigned to it at the moment.';
    return {
      blocked: false,
      text: `Release ${number}? This gives the fax number back to the carrier. It cannot be undone: once released the number cannot be recovered, and the carrier may issue it to somebody else. ${loses}`,
    };
  }

  const blocked = Boolean(holderOf(did)) || Boolean(did?.forward_call_actions);
  return {
    blocked,
    text: blocked
      ? ' You must remove the assignment or forwarding before releasing this number.'
      : 'Release this number? It stops taking calls now and is kept for 30 days, during which you can bring it back from the Released tab. After that it goes back to the carrier and may be issued to somebody else, so you cannot get it back. To stop it taking calls but keep the number, use Remove forwarding instead.',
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
 */
export const releaseFailure = (did: any, serverMessage?: unknown): string => {
  const detail = clean(serverMessage);
  if (isFaxLine(did)) {
    const number = clean(did?.did_number) || 'The fax number';
    return `${number} was NOT released. It has not been given back to the carrier and is still on your account.${detail ? ` (${detail})` : ''}`;
  }
  return (
    detail ||
    'The number could not be released with the carrier. It has NOT been given back - please try again.'
  );
};
