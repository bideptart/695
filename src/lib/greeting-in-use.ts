/* What breaks if you delete this recording.
 *
 * -----------------------------------------------------------------------------
 * THE GAP
 *
 * Deleting a greeting asks nothing and checks nothing. Read on 104.194.8.181 on
 * 20 September 2026:
 *
 *   tenant-api  dist/repositories/IvrFilesRepository.js  `deleteGreeting`
 *     finds the row, runs `libraryDeleteDecision` — which answers "is this
 *     YOURS, and is it not a platform default" — and then destroys it. There is
 *     no query against ivrs, queues, company settings or anybody's settings.
 *     Ownership is the only question asked.
 *
 *   src/pages/greetings/greetings-content/index.tsx  `handleDeleteGreeting`
 *     deletes the row, then the audio file, and reports success.
 *
 * So the one question an admin is actually asking — "is anything using this?" —
 * is asked by neither end.
 *
 * THIS IS ALREADY HAPPENING. Scanning every tenant on 181 for IVR menu options
 * of type GREETING or PROMPT and joining them to that tenant's own library:
 * 16 references across 13 tenants, and **one is already dangling**. IVR "akash"
 * in tenant `mcm_1787814329776` sends key 1 to `f873dd6c-d676-425d-9309-
 * ec6501e6ad88.mp3`, which is not among that tenant's 31 library rows. A caller
 * who reaches that menu meets a recording that no longer exists. Nothing in the
 * product says so, on any screen, to anybody.
 *
 * -----------------------------------------------------------------------------
 * THE SHAPE OF THE ANSWER
 *
 * Modelled on src/lib/removal-impact.ts, which already does this for removing a
 * person, and for the same reason: every finding has to answer "and then what
 * happens to a caller". A list of references is not an answer to that. An admin
 * deciding whether to delete "old welcome message" needs to know that the main
 * menu plays it, not that three rows mention it.
 *
 * One deliberate difference from removal-impact: nothing here is a STOP. A
 * greeting in use should be hard to delete by accident and possible to delete
 * on purpose — an admin replacing a recording often deletes the old one
 * immediately afterwards, and refusing them outright would be wrong. The
 * severity that matters is whether a real caller hears silence.
 *
 * NO I/O, NO REACT. See tests/greeting-in-use-test.cjs.
 */

/** How a reference matters to somebody on a call. */
export type GreetingUseSeverity =
  /* A caller reaches this and hears nothing where a recording should be. */
  | 'caller-hears-nothing'
  /* Something is configured to use it, but no caller path reaches it today. */
  | 'configured-unused'
  /* A platform default. Deleting it affects every company that fell back to it. */
  | 'platform-default';

export interface GreetingUse {
  /** What is using it, named as the admin sees it: "Main menu", "Support queue". */
  where: string;
  /** The kind of thing, for grouping: 'IVR menu', 'Call queue', 'Company', 'Person'. */
  kind: string;
  severity: GreetingUseSeverity;
  /** What a caller experiences if it goes. Always about the caller, never the row. */
  consequence: string;
}

export interface GreetingLike {
  uuid?: string;
  name?: string;
  /** The stored file name. This, not the uuid, is what every consumer references. */
  filename?: string;
  type?: string;
  /** 1 / true for a platform default recording. */
  is_default?: boolean | number | string;
}

export interface IvrOptionLike {
  key?: string | number;
  type?: string;
  label?: string;
  value?: string;
}

export interface IvrLike {
  uuid?: string;
  name?: string;
  ivr_option?: IvrOptionLike[] | null;
  /** The four per-menu sounds, each a bare file name. */
  greeting_short?: string | null;
  invalid_sound?: string | null;
  no_input_sound?: string | null;
  exit_sound?: string | null;
}

export interface QueueLike {
  uuid?: string;
  name?: string;
  /** Slot name -> file name, e.g. { welcome: 'x.mp3', on_hold_music: 'y.mp3' }. */
  greetings?: Record<string, unknown> | null;
}

export interface GreetingScanInput {
  greeting: GreetingLike;
  ivrs?: IvrLike[];
  queues?: QueueLike[];
  /**
   * The company greetings blob — the `greetings` section of company settings,
   * whose slots are ring_tone, voicemail, on_hold_music and welcome_greeting,
   * each `{ label, value, enabled, ... }`.
   */
  companyGreetings?: Record<string, any> | null;
  /** People who have chosen this recording for one of their own slots. */
  people?: { uuid?: string; name?: string; greetings?: Record<string, unknown> | null }[];
}

const text = (value: unknown): string => `${value ?? ''}`.trim();

const isDefault = (greeting: GreetingLike): boolean => {
  const flag = greeting?.is_default;
  return flag === true || flag === 1 || text(flag) === '1' || text(flag).toLowerCase() === 'true';
};

/** Slot names as an admin sees them, so a finding reads as a sentence. */
const SLOT_LABEL: Record<string, string> = {
  ring_tone: 'ring tone',
  voicemail: 'voicemail greeting',
  on_hold_music: 'hold music',
  welcome_greeting: 'welcome greeting',
  welcome: 'welcome greeting',
  greeting: 'greeting',
  hold: 'hold music',
};

const slotLabel = (slot: string): string => SLOT_LABEL[slot] || slot.replace(/_/g, ' ');

/**
 * A slot's stored file name, from either shape in the data: a bare string, or
 * the `{ label, value, enabled }` object the company greetings blob uses. An
 * object whose `enabled` is explicitly false is still a reference — it is
 * configured, and switching it back on after the file is gone is the trap.
 */
const slotFile = (slot: unknown): string => {
  if (typeof slot === 'string') return slot.trim();
  if (slot && typeof slot === 'object') return text((slot as any).value);
  return '';
};

const slotEnabled = (slot: unknown): boolean => {
  if (typeof slot === 'string') return slot.trim() !== '';
  if (slot && typeof slot === 'object') {
    const enabled = (slot as any).enabled;
    return enabled === undefined ? true : Boolean(enabled);
  }
  return false;
};

/**
 * Everywhere this recording is used, and what a caller meets if it goes.
 *
 * Matching is on FILE NAME, not uuid, because that is what every consumer
 * stores. An IVR option holds `"df72ec25-….mp3"`; nothing anywhere holds the
 * library row's uuid. Matching on uuid would return zero findings for every
 * greeting on the platform and look like a clean bill of health.
 */
export const greetingUses = ({
  greeting,
  ivrs,
  queues,
  companyGreetings,
  people,
}: GreetingScanInput): GreetingUse[] => {
  const file = text(greeting?.filename);
  const uses: GreetingUse[] = [];

  if (!file) return uses;

  if (isDefault(greeting)) {
    uses.push({
      where: text(greeting?.name) || 'This recording',
      kind: 'Platform default',
      severity: 'platform-default',
      consequence:
        'This is one of the recordings every company falls back to. Removing it affects companies that never chose one of their own.',
    });
  }

  (ivrs || []).forEach((ivr) => {
    const ivrName = text(ivr?.name) || 'an unnamed menu';

    (ivr?.ivr_option || []).forEach((option) => {
      if (text(option?.value) !== file) return;
      const key = text(option?.key);
      const label = text(option?.label);
      uses.push({
        where: ivrName,
        kind: 'IVR menu',
        severity: 'caller-hears-nothing',
        consequence: key
          ? `A caller who presses ${key}${label ? ` for "${label}"` : ''} on "${ivrName}" hears nothing where this recording should play.`
          : `A caller reaching "${ivrName}" hears nothing where this recording should play.`,
      });
    });

    (
      [
        ['greeting_short', 'the short greeting'],
        ['invalid_sound', 'the "that was not a valid option" message'],
        ['no_input_sound', 'the "we did not hear anything" message'],
        ['exit_sound', 'the closing message'],
      ] as const
    ).forEach(([field, description]) => {
      if (text((ivr as any)?.[field]) !== file) return;
      uses.push({
        where: ivrName,
        kind: 'IVR menu',
        severity: 'caller-hears-nothing',
        consequence: `"${ivrName}" plays this as ${description}. Callers hear silence there instead.`,
      });
    });
  });

  (queues || []).forEach((queue) => {
    const queueName = text(queue?.name) || 'an unnamed queue';
    Object.entries(queue?.greetings || {}).forEach(([slot, value]) => {
      if (slotFile(value) !== file) return;
      uses.push({
        where: queueName,
        kind: 'Call queue',
        severity: slotEnabled(value) ? 'caller-hears-nothing' : 'configured-unused',
        consequence: slotEnabled(value)
          ? `Callers waiting in "${queueName}" hear this as the ${slotLabel(slot)}. They would hear silence.`
          : `"${queueName}" has this set as its ${slotLabel(slot)} but is not playing it. Switching it back on would play nothing.`,
      });
    });
  });

  Object.entries(companyGreetings || {}).forEach(([slot, value]) => {
    if (slotFile(value) !== file) return;
    uses.push({
      where: 'Your company',
      kind: 'Company',
      severity: slotEnabled(value) ? 'caller-hears-nothing' : 'configured-unused',
      consequence: slotEnabled(value)
        ? `This is your company's ${slotLabel(slot)}, so it plays to callers across the whole company.`
        : `Your company has this set as its ${slotLabel(slot)} but is not playing it. Switching it back on would play nothing.`,
    });
  });

  (people || []).forEach((person) => {
    const personName = text(person?.name) || 'somebody';
    Object.entries(person?.greetings || {}).forEach(([slot, value]) => {
      if (slotFile(value) !== file) return;
      uses.push({
        where: personName,
        kind: 'Person',
        severity: slotEnabled(value) ? 'caller-hears-nothing' : 'configured-unused',
        consequence: slotEnabled(value)
          ? `${personName} uses this as their ${slotLabel(slot)}. Their callers would hear silence.`
          : `${personName} has this set as their ${slotLabel(slot)} but is not playing it.`,
      });
    });
  });

  return uses;
};

/* ---- The decision ------------------------------------------------------- */

export interface GreetingDeleteAdvice {
  /** Whether anything at all references it. */
  inUse: boolean;
  /** Whether a real caller would meet silence. */
  breaksACall: boolean;
  uses: GreetingUse[];
  /** The heading for the confirmation. Says the consequence, not "Are you sure?". */
  title: string;
  /**
   * The body. Never "this action cannot be undone" — true of almost everything
   * and it teaches people to click through. It says what stops working.
   */
  body: string;
  /** What the confirm button should say. */
  confirmLabel: string;
  /**
   * Whether the confirmation should require more than one click. True only when
   * a caller would meet silence, so the friction lands where it is earned.
   */
  requireExplicitConfirm: boolean;
}

/**
 * What to put in front of somebody about to delete a recording.
 *
 * Deletion is never refused. An admin replacing a recording deletes the old one
 * a moment later and is right to; a product that forbids it gets worked around
 * by leaving dead rows in the library forever. What it must not do is let the
 * deletion look free when a menu depends on it.
 */
export const greetingDeleteAdvice = (input: GreetingScanInput): GreetingDeleteAdvice => {
  const uses = greetingUses(input);
  const name = text(input?.greeting?.name) || 'this recording';
  const breaking = uses.filter((use) => use.severity === 'caller-hears-nothing');
  const isPlatformDefault = uses.some((use) => use.severity === 'platform-default');

  if (uses.length === 0) {
    return {
      inUse: false,
      breaksACall: false,
      uses,
      title: `Delete "${name}"?`,
      body: 'Nothing is using this recording, so deleting it changes no call.',
      confirmLabel: 'Delete recording',
      requireExplicitConfirm: false,
    };
  }

  if (breaking.length === 0) {
    /* The consequences are listed rather than summarised. "It is chosen in
       three places" tells an admin nothing they can act on; the sentence that
       names the screen and says what switching it back on would do is the
       whole value of having looked. */
    const detail = uses.map((use) => `• ${use.consequence}`).join('\n');
    return {
      inUse: true,
      breaksACall: false,
      uses,
      title: `"${name}" is set up in ${uses.length} ${uses.length === 1 ? 'place' : 'places'}`,
      body: isPlatformDefault
        ? `Nothing is playing this to callers right now.\n\n${detail}`
        : `Nothing is playing this to callers right now, but deleting it leaves these settings pointing at a recording that no longer exists:\n\n${detail}`,
      confirmLabel: 'Delete anyway',
      requireExplicitConfirm: false,
    };
  }

  return {
    inUse: true,
    breaksACall: true,
    uses,
    title: `Callers will hear silence if you delete "${name}"`,
    body: `${breaking.length} ${breaking.length === 1 ? 'thing plays' : 'things play'} this recording to real callers:\n\n${breaking
      .map((use) => `• ${use.consequence}`)
      .join('\n')}\n\nChange ${breaking.length === 1 ? 'it' : 'them'} to another recording first, or delete this and accept the silence until you do.`,
    confirmLabel: 'Delete and leave those silent',
    requireExplicitConfirm: true,
  };
};

/* ---- Finding the ones already broken ------------------------------------ */

export interface DanglingReference {
  where: string;
  kind: string;
  filename: string;
  consequence: string;
}

/**
 * References that already point at nothing.
 *
 * The inverse of the check above, and the reason it is worth having: the
 * safeguard stops NEW breakage, and this finds the breakage that happened while
 * there was none. One such reference exists on the platform today.
 *
 * `library` is every file name the tenant has. A reference to a name not in it
 * is dangling. An empty library returns no findings rather than declaring every
 * reference broken — an unloaded list must never read as a wiped one.
 */
export const danglingGreetingReferences = (
  library: GreetingLike[],
  scope: Omit<GreetingScanInput, 'greeting'>,
): DanglingReference[] => {
  const known = new Set(
    (library || []).map((row) => text(row?.filename)).filter((name) => name !== ''),
  );
  if (known.size === 0) return [];

  const findings: DanglingReference[] = [];
  const seen = new Set<string>();

  const consider = (filename: string, where: string, kind: string, consequence: string) => {
    const name = text(filename);
    if (!name || known.has(name)) return;
    const key = `${kind}|${where}|${name}`;
    if (seen.has(key)) return;
    seen.add(key);
    findings.push({ where, kind, filename: name, consequence });
  };

  (scope?.ivrs || []).forEach((ivr) => {
    const ivrName = text(ivr?.name) || 'an unnamed menu';
    (ivr?.ivr_option || []).forEach((option) => {
      const key = text(option?.key);
      consider(
        text(option?.value),
        ivrName,
        'IVR menu',
        `A caller who presses ${key || 'an option'} on "${ivrName}" hears nothing: the recording it points at is not in your library.`,
      );
    });
    (['greeting_short', 'invalid_sound', 'no_input_sound', 'exit_sound'] as const).forEach(
      (field) => {
        consider(
          text((ivr as any)?.[field]),
          ivrName,
          'IVR menu',
          `"${ivrName}" points at a recording that is not in your library.`,
        );
      },
    );
  });

  (scope?.queues || []).forEach((queue) => {
    const queueName = text(queue?.name) || 'an unnamed queue';
    Object.entries(queue?.greetings || {}).forEach(([slot, value]) => {
      consider(
        slotFile(value),
        queueName,
        'Call queue',
        `"${queueName}" points at a ${slotLabel(slot)} that is not in your library.`,
      );
    });
  });

  Object.entries(scope?.companyGreetings || {}).forEach(([slot, value]) => {
    consider(
      slotFile(value),
      'Your company',
      'Company',
      `Your company's ${slotLabel(slot)} points at a recording that is not in your library.`,
    );
  });

  return findings;
};
