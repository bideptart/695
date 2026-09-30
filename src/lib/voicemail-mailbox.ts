/* Every callable thing can hold a mailbox — and what one needs before it works.
 *
 * -----------------------------------------------------------------------------
 * THE RULE, FROM §6.1
 *
 * "Every single thing in that model that can receive a call must be able to have
 * a mailbox — a person, a department, a contact centre, an office's main line,
 * and a number pointed at none of them. If voicemail only exists on people, then
 * a department that nobody answers drops the call, and the customer hears
 * nothing."
 *
 * The shared voicemail dialog is already wired into the queue, department, IVR
 * and number editors, so this is a check and a gap-fill, not a rebuild. What it
 * fills is the three things a GROUP mailbox needs and a person's mailbox gets
 * for free.
 *
 * -----------------------------------------------------------------------------
 * 1. AN EXTENSION, OR NOTHING CAN FIND IT. Measured on 181, 21 September 2026:
 *
 *    voicemail_inbox.py:38-43  UNREAD_SQL keys on `vm_target_extension`, and
 *                              lines 54-57 return [] for an empty extension —
 *                              *97 reports "no new messages".
 *    mwi.py:206-211            SWEEP_SQL excludes rows whose
 *                              `vm_target_extension` is NULL or '', so no lamp
 *                              lights and the message is invisible.
 *    mwi.py:44-52              `mailbox_account` returns "" when either half of
 *                              sip:<ext>@<domain> is missing.
 *
 *    So a mailbox with no extension is not a quiet mailbox. It is a hole: the
 *    message is deposited, stored, and can never be listed, counted or played.
 *    `mailboxReadiness` refuses that state rather than letting a screen offer it.
 *
 * 2. ITS OWN GREETING, COPIED AND NOT LINKED. `greeting_file_for`
 *    (dialplan_service.py:3629-3647 on 181) takes an EXTENSION and picks the
 *    company block when the company has locked the slot, otherwise that
 *    extension's own `users.greetings`. A department has no row in `users`, so
 *    today a group mailbox's greeting resolves to the stock prompt or a person's
 *    — which is exactly what C10's test 3 control forbids. The switch half of
 *    that is in `backend-patches/c10-voicemail-levels/`.
 *
 * 3. MWI AND NOTIFICATION TO THE PEOPLE WHO HOLD THE LISTEN GRANT — not to
 *    everybody who can configure it. See `voicemail-grants.ts`.
 *
 * -----------------------------------------------------------------------------
 * THE EXTENSION-POOL SEAM
 *
 * C12 owns the extension namespace (`src/lib/extension-pool.ts` on
 * origin/build/c12-structure-setups-20260921). That file is NOT copied here —
 * a second copy of a namespace check is how two offices end up both believing
 * 201 is free. `AllocateExtension` below is the seam its `nextFreeExtension`
 * fits behind unchanged, and `allocateFromPool` is the adapter the caller
 * supplies. When the two lanes meet, the adapter is one import and this file
 * does not change.
 *
 * PURE. No React, no network. See tests/group-mailbox-test.cjs.
 */

/** Everything that can receive a call, and so can hold a mailbox. */
export const MAILBOX_OWNER_KINDS = [
  'person',
  'department',
  'contact_centre',
  'office_main_line',
  'number',
] as const;
export type MailboxOwnerKind = (typeof MAILBOX_OWNER_KINDS)[number];

/** The four that are not a person. These are the ones that need the gap-fill. */
export const GROUP_MAILBOX_KINDS: MailboxOwnerKind[] = [
  'department',
  'contact_centre',
  'office_main_line',
  'number',
];

export const OWNER_NOUN: Record<MailboxOwnerKind, string> = {
  person: 'this person',
  department: 'this department',
  contact_centre: 'this contact centre',
  office_main_line: "this office's main line",
  number: 'this number',
};

export interface MailboxGreeting {
  /** The stored audio file name, or null when nothing is recorded. */
  file: string | null;
  /** Where the recording came from when it was put here. */
  copiedFrom: 'company' | 'office' | 'recorded' | null;
  /** True when this mailbox plays the company or office default because it has
      nothing of its own. A group mailbox in this state fails C10's test 3. */
  usingDefault: boolean;
}

export interface Mailbox {
  kind: MailboxOwnerKind;
  /** The owning object's uuid. */
  ownerUuid: string;
  /** What an administrator sees it called. */
  name: string;
  /** Whether a mailbox exists on this object at all. §6.1: no inheritance. */
  enabled: boolean;
  /** The extension messages are filed under. Nothing works without one. */
  extension: string | null;
  greeting: MailboxGreeting;
  /** The people who may LISTEN, by uuid. Configuring is a different grant. */
  listeners: string[];
}

/* ---- Is this mailbox actually going to work? ---------------------------- */

export type MailboxProblem =
  | 'no_extension'
  | 'greeting_is_a_default'
  | 'no_listener';

export interface MailboxReadiness {
  ready: boolean;
  problems: MailboxProblem[];
  /** One sentence per problem, in the order above, for the screen. */
  messages: string[];
}

const PROBLEM_WORDS: Record<MailboxProblem, string> = {
  no_extension:
    'This mailbox has no extension, so messages left here cannot be listed, counted or played back. Give it one before turning it on.',
  greeting_is_a_default:
    'This mailbox plays the company greeting. Record its own so callers hear who they have reached.',
  no_listener: 'Nobody has been given permission to listen to this mailbox yet.',
};

/**
 * What is still missing before this mailbox works. A person's mailbox is held to
 * the extension rule only — they already have a greeting slot and hear their own
 * messages by being themselves.
 */
export const mailboxReadiness = (mailbox: Mailbox): MailboxReadiness => {
  const problems: MailboxProblem[] = [];
  if (!mailbox.enabled) return { ready: true, problems, messages: [] };

  if (!String(mailbox.extension ?? '').trim()) problems.push('no_extension');

  if (mailbox.kind !== 'person') {
    if (mailbox.greeting.usingDefault || !mailbox.greeting.file) {
      problems.push('greeting_is_a_default');
    }
    if (!mailbox.listeners.length) problems.push('no_listener');
  }

  return {
    ready: problems.length === 0,
    problems,
    messages: problems.map((problem) => PROBLEM_WORDS[problem]),
  };
};

/* ---- The greeting, copied and not linked -------------------------------- */

/**
 * Give a new group mailbox its own greeting from the company or office default.
 *
 * COPIED, NOT LINKED, per §6.1. A link would mean changing the company greeting
 * silently changed every department's, which is the opposite of what an admin
 * who recorded a company greeting once expects. `copiedFrom` records where it
 * came from so a screen can offer "use the company one again" as a deliberate
 * act rather than making it happen by itself.
 */
export const copyDefaultGreeting = (
  defaults: { office?: string | null; company?: string | null },
): MailboxGreeting => {
  const office = String(defaults.office ?? '').trim();
  if (office) return { file: office, copiedFrom: 'office', usingDefault: false };
  const company = String(defaults.company ?? '').trim();
  if (company) return { file: company, copiedFrom: 'company', usingDefault: false };
  return { file: null, copiedFrom: null, usingDefault: true };
};

/** A greeting the owner recorded themselves. Nothing above it is consulted again. */
export const recordedGreeting = (file: string): MailboxGreeting => ({
  file: String(file ?? '').trim() || null,
  copiedFrom: 'recorded',
  usingDefault: false,
});

/**
 * Which greeting a caller hears at this mailbox, and where it came from.
 *
 * This is the browser's statement of what the patched switch must do. The
 * unpatched switch on 181 answers the LAST branch for every group mailbox,
 * because `greeting_file_for` has no notion of a department — that is the defect
 * C10's test 3 measures.
 */
export const greetingInForce = (
  mailbox: Mailbox,
  defaults: { office?: string | null; company?: string | null },
): { file: string | null; source: 'mailbox' | 'office' | 'company' | 'stock' } => {
  const own = String(mailbox.greeting.file ?? '').trim();
  if (own && !mailbox.greeting.usingDefault) return { file: own, source: 'mailbox' };
  const office = String(defaults.office ?? '').trim();
  if (office) return { file: office, source: 'office' };
  const company = String(defaults.company ?? '').trim();
  if (company) return { file: company, source: 'company' };
  return { file: null, source: 'stock' };
};

/* ---- The extension-pool seam -------------------------------------------- */

/**
 * Hand a group mailbox an extension out of the office's slice of the pool.
 *
 * The signature is C12's `nextFreeExtension` narrowed to what a mailbox needs,
 * so the adapter is a one-line call and never a reimplementation. A null answer
 * means the pool is exhausted or not configured, and the caller must say so
 * rather than inventing a number.
 */
export type AllocateExtension = (input: {
  siteUuid: string | null;
  /** Everything already holding an extension in this company. */
  holders: { extension: string }[];
}) => string | null;

export interface AllocateMailboxExtensionResult {
  extension: string | null;
  /** Empty when it worked; one plain sentence when it did not. */
  message: string;
}

/**
 * The adapter. `allocate` is C12's pool when the two lanes have met, and null
 * until then — in which case this says so instead of guessing.
 */
export const allocateMailboxExtension = (
  input: { siteUuid: string | null; holders: { extension: string }[] },
  allocate: AllocateExtension | null,
): AllocateMailboxExtensionResult => {
  if (!allocate) {
    return {
      extension: null,
      message:
        'Extensions are not yet handed out automatically. Type one that is not already in use.',
    };
  }
  const next = allocate(input);
  return next
    ? { extension: next, message: '' }
    : {
        extension: null,
        message:
          'There is no free extension left in this office. Ask an administrator to widen the range.',
      };
};
