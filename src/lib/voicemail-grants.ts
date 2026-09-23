/* Configuring a mailbox and listening to it are two grants, not one.
 *
 * -----------------------------------------------------------------------------
 * WHY THIS IS A SEPARATE FILE AND A SEPARATE KEY
 *
 * §6.1, rule 2: "The person who sets a department's greeting should not
 * automatically hear that department's messages." §6.3, placement rule 4 says
 * the same thing as a general law, and the specification calls it "the single
 * most common over-grant in this whole area".
 *
 * The platform already holds the matching pair for recordings —
 * `reports.action.call_recording_listen` gates playback while configuring
 * recording is a different key entirely (`contact-center-roles.ts:2089`). These
 * two keys are that pair, for voicemail, in the same shape.
 *
 * -----------------------------------------------------------------------------
 * THIS FILE BUILDS NO DECISION LAYER AND NO ROUTE WIRING
 *
 * The decision layer and its pair test are on
 * origin/security/c1-c2-c3-role-scope-20260921, and the route wiring is being
 * built on origin/security/c2-recordings-wiring-20260921. C10 CONSUMES the keys
 * by name and does nothing else: it decides which controls a screen shows, and
 * feature-detects whether the server half is there yet.
 *
 * -----------------------------------------------------------------------------
 * THE KEY-SHAPE TRAP, WRITTEN OUT ONCE MORE
 *
 * A role-tree lookup splits on dots, so a key's own dots become underscores
 * first: `voicemail.action.mailbox_listen`, never `voicemail.action.mailbox.
 * listen`. Written the other way it returns NULL for every role and reads as a
 * clean "nobody has it". This has caught this project before —
 * `contact-center-roles.ts:1504` records the same trap for the workday keys and
 * `account_setting.access`.
 *
 * PURE. No React, no network. See tests/voicemail-grants-test.cjs.
 */

/** The two keys, in the shape every other permission key on this platform uses. */
export const VOICEMAIL_KEYS = ['voicemail.mailbox.configure', 'voicemail.mailbox.listen'] as const;
export type VoicemailKey = (typeof VOICEMAIL_KEYS)[number];

export const VOICEMAIL_CONFIGURE_KEY: VoicemailKey = 'voicemail.mailbox.configure';
export const VOICEMAIL_LISTEN_KEY: VoicemailKey = 'voicemail.mailbox.listen';

/** Plain sentences: the Roles screen shows these beside the tick boxes. */
export const VOICEMAIL_SENTENCES: Record<VoicemailKey, string> = {
  'voicemail.mailbox.configure':
    'May set up a shared mailbox — its greeting, whether it is on, and who may listen',
  'voicemail.mailbox.listen': 'May play back the messages left in a shared mailbox',
};

/** The role-tree path for one key. The dots inside the key become underscores. */
export const voicemailTreePath = (key: VoicemailKey): string =>
  `voicemail.action.${key.replace(/^voicemail\./, '').replace(/\./g, '_')}`;

/**
 * The defaults, per role column.
 *
 * Nobody gets LISTEN by holding an admin role. That is the whole point: a
 * listening grant is given per mailbox, to named people, by whoever administers
 * that object. The account owner is the one exception and holds it because they
 * hold everything.
 */
export type VoicemailColumn = 'AGENT' | 'SUPERVISOR' | 'CONTACT-CENTER-ADMIN' | 'ADMIN' | 'OWNER';

export const VOICEMAIL_KEY_DEFAULTS: Record<VoicemailKey, Record<VoicemailColumn, boolean>> = {
  'voicemail.mailbox.configure': {
    AGENT: false,
    SUPERVISOR: false,
    'CONTACT-CENTER-ADMIN': true,
    ADMIN: true,
    OWNER: true,
  },
  'voicemail.mailbox.listen': {
    AGENT: false,
    SUPERVISOR: false,
    'CONTACT-CENTER-ADMIN': false,
    ADMIN: false,
    OWNER: true,
  },
};

export const voicemailColumnForRole = (role: unknown): VoicemailColumn => {
  const key = String(role ?? '').trim().toUpperCase().replace(/[\s_]+/g, '-');
  if (key === 'SUPER-ADMIN' || key === 'OWNER') return 'OWNER';
  if (key === 'ADMIN' || key === 'MANAGER' || key === 'SUB-ADMIN') return 'ADMIN';
  if (key === 'CONTACT-CENTER-ADMIN') return 'CONTACT-CENTER-ADMIN';
  if (key === 'SUPERVISOR') return 'SUPERVISOR';
  return 'AGENT';
};

/* ---- Deciding, for one person at one mailbox ---------------------------- */

export interface VoicemailGrantInput {
  /** The viewer's role string. The role STRING is still the real gate here. */
  role?: unknown;
  /** The viewer's uuid, matched against the mailbox's listener list. */
  viewerUuid?: string | null;
  /** Explicit ticks from the company's own role tree. These win over the column. */
  granted?: Partial<Record<VoicemailKey, boolean>>;
  /** The mailbox's own listener list — the per-mailbox half of the grant. */
  listeners?: string[];
  /** True for a person's own mailbox. Nobody needs a grant to hear themselves. */
  isOwnMailbox?: boolean;
}

const fromColumn = (key: VoicemailKey, role: unknown): boolean =>
  VOICEMAIL_KEY_DEFAULTS[key][voicemailColumnForRole(role)] === true;

/** Whether this person may change how the mailbox is set up. */
export const mayConfigureMailbox = (input: VoicemailGrantInput): boolean => {
  if (input.isOwnMailbox) return true;
  const explicit = input.granted?.[VOICEMAIL_CONFIGURE_KEY];
  if (typeof explicit === 'boolean') return explicit;
  return fromColumn(VOICEMAIL_CONFIGURE_KEY, input.role);
};

/**
 * Whether this person may play the messages.
 *
 * TWO THINGS, BOTH REQUIRED, for anything but a person's own mailbox: the role
 * or tree must carry the listen key, AND this mailbox must name them. Either
 * one alone is the over-grant the specification warns about — a key with no list
 * lets a contact-centre admin hear every department's messages, and a list with
 * no key lets anybody who is named hear them whatever their role says.
 */
export const mayListenToMailbox = (input: VoicemailGrantInput): boolean => {
  if (input.isOwnMailbox) return true;

  const explicit = input.granted?.[VOICEMAIL_LISTEN_KEY];
  const hasKey = typeof explicit === 'boolean' ? explicit : fromColumn(VOICEMAIL_LISTEN_KEY, input.role);
  if (!hasKey) return false;

  /* The account owner holds the key by the column and needs no list. */
  if (voicemailColumnForRole(input.role) === 'OWNER' && explicit === undefined) return true;

  const viewer = String(input.viewerUuid ?? '').trim();
  if (!viewer) return false;
  return (Array.isArray(input.listeners) ? input.listeners : []).some(
    (uuid) => String(uuid ?? '').trim() === viewer,
  );
};

/** Why a person cannot listen, in words they can act on. */
export const describeListenRefusal = (input: VoicemailGrantInput): string => {
  if (mayListenToMailbox(input)) return '';
  const hasKey =
    input.granted?.[VOICEMAIL_LISTEN_KEY] ?? fromColumn(VOICEMAIL_LISTEN_KEY, input.role);
  return hasKey
    ? 'You are not on the list of people who may listen to this mailbox. Whoever looks after it can add you.'
    : 'Setting up a mailbox and listening to it are two different permissions. You have the first one.';
};

/* ---- Is the server half there yet? -------------------------------------- */

/**
 * Feature detection, so a screen never offers a control the server will ignore.
 *
 * The listen grant is enforced on the server by the route wiring on
 * origin/security/c2-recordings-wiring-20260921 plus the C10 package in
 * `backend-patches/c10-voicemail-levels/`. NEITHER IS DEPLOYED. Until a
 * deployment answers with the capability, every listen control renders read-only
 * and says why — the browser deciding on its own is a suggestion, not a gate.
 */
export const VOICEMAIL_GRANT_CAPABILITY = 'voicemail_listen_grant';

export const serverEnforcesListenGrant = (capabilities: unknown): boolean =>
  Array.isArray(capabilities) &&
  capabilities.some((name) => String(name ?? '').trim() === VOICEMAIL_GRANT_CAPABILITY);

/** The sentence an unenforced control carries. Never removed with the fix. */
export const LISTEN_GRANT_PENDING_NOTE =
  'Available after the next release. Who may listen can be recorded here now, and the server starts refusing on it when this is installed.';
