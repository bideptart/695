/* C10 follow-on — a contact centre's OWN voicemail retention, read from MongoDB.
 *
 * Installed at `dist/services/queueMailboxRetention.js`. A new file. It is
 * applied AFTER `c10-voicemail-levels`, never instead of it, and it changes
 * nothing about call recordings.
 *
 * -----------------------------------------------------------------------------
 * THE GAP THIS CLOSES, IN C10's OWN WORDS
 *
 * `voicemailRetentionRules.js` (C10) says of its `loadCompanyRules`:
 *
 *     "Groups: the tenant's own ring_groups. A contact centre's queue lives in
 *      MongoDB and is not read here; its mailbox therefore resolves at the
 *      office or company level until that reader is added."
 *
 * This is that reader. The `queues` collection (`models/QueueModel.js` on 181,
 * `mongoose.model("queues", ...)`) carries `company_uuid`, `extension`,
 * `site_uuid` and a `settings` object of the same shape `ring_groups.settings`
 * has, so a queue's rule sits at `settings.voicemail.retention` and its hold at
 * `settings.voicemail.legal_hold`.
 *
 * -----------------------------------------------------------------------------
 * FAIL SAFE, AND WHAT "SAFE" MEANS HERE
 *
 * Mongo is a SECOND database, reachable independently of the tenant's MySQL. It
 * can be down while everything else is up. C10 already holds the whole company
 * when its own queries fail; holding a whole company because a contact centre
 * could not be read would stop the sweep doing work it can safely do. So the
 * answer is narrower and stricter at the same time:
 *
 *   - a mailbox that IS a known person or a known ring group resolves normally.
 *     Mongo has nothing to say about it.
 *   - any OTHER mailbox might be a queue, and while Mongo is unreadable nobody
 *     can say whose it is. It is treated as carrying the LONGER of the office
 *     and company retention, and it is NOT PURGED THIS RUN. The reason is
 *     logged, per mailbox, with the level that decided.
 *
 * Never purge on uncertainty. A message deleted because a database was briefly
 * down cannot be brought back, and the run that skipped it happens again in
 * twenty-four hours.
 *
 * -----------------------------------------------------------------------------
 * DRY RUN STAYS HONEST. `RETENTION_SWEEP_MODE` on 181 is `dry-run` (.env:107,
 * read 21 Sep 2026), so this job deletes nothing today. Everything below reports
 * what WOULD be purged and what would be kept and why, per mailbox, naming the
 * level that decided — company, office, queue, person, hold or fallback.
 *
 * -----------------------------------------------------------------------------
 * PURE HALF AND LOADING HALF ARE SEPARATE, the way C10 splits. Only
 * `loadQueueRules` touches a database. `c10` is passed in rather than required,
 * so this file can be driven without default-api's dist on the path.
 */

/** One retention rule, in C10's spelling. */
export interface RetentionRule {
  mode: 'immediate' | 'days' | 'indefinite';
  days: number | null;
}

export interface QueueRow {
  extension?: unknown;
  site_uuid?: unknown;
  settings?: unknown;
}

export interface QueueEntry {
  site_uuid: string | null;
  retention: RetentionRule | null;
  hold: { scope: 'mailbox'; mailbox: string; reason: string | null } | null;
}

export interface QueueLoad {
  queues: Record<string, QueueEntry>;
  /** Null when Mongo answered. A sentence when it did not. */
  unreadable: string | null;
}

/** The half of C10's module this one calls. Passed in, never required. */
export interface C10Rules {
  readRetentionNode: (raw: unknown) => RetentionRule | null;
  asObject: (value: unknown) => Record<string, unknown>;
  levelsForMailbox: (snapshot: unknown, extension: unknown) => Record<string, unknown>;
  holdForMailbox: (snapshot: unknown, extension: unknown) => unknown;
  shouldPurge: (message: unknown, levels: unknown, hold: unknown, now?: Date) => {
    purge: boolean;
    reason: string;
    rule: RetentionRule;
    source: string;
  };
  describeRule: (rule: RetentionRule | null) => string;
  selectionCutoff: (snapshot: unknown, now?: Date) => Date | null;
}

const text = (value: unknown): string => String(value === null || value === undefined ? '' : value).trim();

const KEEP: RetentionRule = { mode: 'indefinite', days: null };

/**
 * Which of two rules keeps a message LONGER.
 *
 * indefinite beats any number of days, more days beats fewer, and anything
 * beats immediate. A missing rule is "this level says nothing", which loses to
 * a level that does say something — but two missing rules mean nobody set a
 * limit, and that is `indefinite`, not `immediate`.
 */
export const longerOf = (a: RetentionRule | null, b: RetentionRule | null): RetentionRule => {
  if (!a && !b) return KEEP;
  if (!a) return b as RetentionRule;
  if (!b) return a;
  if (a.mode === 'indefinite' || b.mode === 'indefinite') return KEEP;
  if (a.mode === 'immediate') return b;
  if (b.mode === 'immediate') return a;
  return (a.days ?? 0) >= (b.days ?? 0) ? a : b;
};

/** The office that covers this extension, out of a C10 snapshot. */
const officeOf = (snapshot: any, siteUuid: unknown): { retention: RetentionRule | null; locked: boolean } | null => {
  const office = ((snapshot && snapshot.offices) || {})[text(siteUuid)];
  return office ? { retention: office.retention || null, locked: office.locked === true } : null;
};

/** Whether this extension is one C10 can already resolve without Mongo. */
export const knownToC10 = (snapshot: any, extension: unknown): boolean => {
  const ext = text(extension);
  if (!ext) return false;
  return Boolean(((snapshot && snapshot.people) || {})[ext] || ((snapshot && snapshot.groups) || {})[ext]);
};

/**
 * Fold a Mongo read into a C10 snapshot.
 *
 * Queue holds join `mailboxHolds`, where C10's own `holdForMailbox` already
 * looks — so a queue's legal hold beats its retention by the same path a
 * person's does, rather than by a second rule that could drift from it.
 */
export const mergeQueues = (snapshot: any, load: QueueLoad): any => {
  const merged = snapshot || {};
  merged.queues = load.queues || {};
  merged.queuesUnreadable = load.unreadable || null;
  merged.mailboxHolds = merged.mailboxHolds || {};
  Object.keys(merged.queues).forEach((ext) => {
    const hold = merged.queues[ext].hold;
    if (hold && !merged.mailboxHolds[ext]) merged.mailboxHolds[ext] = hold;
  });
  return merged;
};

/**
 * The levels for one mailbox, with the contact centre added.
 *
 * A queue sits where a department sits — below the office, above nothing — so
 * it is folded in as C10's `group` level. That keeps ONE precedence order
 * rather than inventing a second one: company, office, department or contact
 * centre, person, with a company or office LOCK stopping everything below it.
 */
export const levelsForMailbox = (snapshot: any, extension: unknown, c10: C10Rules): Record<string, unknown> => {
  const levels: any = c10.levelsForMailbox(snapshot, extension);
  const ext = text(extension);
  if (!ext || knownToC10(snapshot, ext)) return levels;

  const queue = ((snapshot && snapshot.queues) || {})[ext];
  if (!queue) return levels;

  levels.group = queue.retention || null;
  const office = officeOf(snapshot, queue.site_uuid);
  if (office) {
    levels.office = office.retention;
    levels.officeLocked = office.locked;
  }
  return levels;
};

/**
 * The rule a mailbox falls back to when nobody can say whose it is.
 *
 * EVERY office is considered, not the mailbox's own, because the mailbox's own
 * office is exactly what cannot be known: C10 finds an office THROUGH the
 * person or the group, and an unresolvable extension has neither. So the answer
 * is the longest retention any office in this company has set, against the
 * company's. Deliberately the most generous reading available — the cost of
 * keeping a message one night too long is nothing, and the cost of the other
 * mistake cannot be undone.
 */
export const fallbackRule = (snapshot: any, extension: unknown, c10: C10Rules): RetentionRule => {
  const levels: any = c10.levelsForMailbox(snapshot, extension);
  const offices = (snapshot && snapshot.offices) || {};
  let longest: RetentionRule | null = levels.office || null;
  Object.keys(offices).forEach((key) => {
    longest = longerOf(longest, offices[key].retention || null);
  });
  return longerOf(longest, levels.company || null);
};

/**
 * Whether this one message may be purged, with the contact centre consulted.
 *
 * Delegates to C10 for everything it can already answer, and takes over in the
 * one case C10 says it cannot: a mailbox that is neither a person nor a ring
 * group. Returns C10's own shape plus `skipped`, so the caller's reporting does
 * not have to learn anything new.
 */
export const shouldPurge = (
  message: any,
  snapshot: any,
  c10: C10Rules,
  now?: Date,
): { purge: boolean; reason: string; rule: RetentionRule; source: string; skipped?: boolean } => {
  const ext = text(message && message.vm_target_extension);
  const hold = c10.holdForMailbox(snapshot, ext);

  /* A hold beats everything, including the uncertainty below it. Asked first so
     a held mailbox reports "legal hold" rather than "rules unreadable". */
  if (hold) return c10.shouldPurge(message, levelsForMailbox(snapshot, ext, c10), hold, now);

  const unreadable = snapshot && snapshot.queuesUnreadable;
  if (unreadable && ext && !knownToC10(snapshot, ext)) {
    /* THE FAIL-SAFE. This might be a contact centre and nobody can say. Kept at
       the LONGER of office and company, and not purged this run. */
    const rule = fallbackRule(snapshot, ext, c10);
    return {
      purge: false,
      reason: `contact centre rules unreadable (${unreadable}); kept at the longer of office and company (${c10.describeRule(rule)}) and skipped this run`,
      rule,
      source: 'queue-fallback',
      skipped: true,
    };
  }

  const verdict = c10.shouldPurge(message, levelsForMailbox(snapshot, ext, c10), null, now);
  /* C10 calls the level below the office "group". When the value came from the
     Mongo read, say so, because "group" and "contact centre" are different
     things to the person reading the report. */
  if (verdict.source === 'group' && ((snapshot && snapshot.queues) || {})[ext] && !knownToC10(snapshot, ext)) {
    return { ...verdict, source: 'contact_centre' };
  }
  return verdict;
};

/**
 * The selection cutoff, with queue rules included.
 *
 * C10 selects on the SHORTEST retention anybody set, because a level that keeps
 * less than the company would never reach the batch otherwise. A contact centre
 * that keeps LESS than everybody else is exactly that case, so its rule has to
 * be in the comparison. A contact centre that keeps MORE cannot widen the
 * selection, and does not need to: its messages are judged when they arrive.
 *
 * When Mongo is unreadable the cutoff is left as C10 computed it. Widening it
 * would drag in rows that are then all skipped, and narrowing it could miss a
 * person's message that has nothing to do with the contact centre.
 */
export const selectionCutoff = (snapshot: any, c10: C10Rules, now?: Date): Date | null => {
  const base = c10.selectionCutoff(snapshot, now);
  const queues = (snapshot && snapshot.queues) || {};
  const rules: RetentionRule[] = Object.keys(queues)
    .map((ext) => queues[ext].retention)
    .filter(Boolean) as RetentionRule[];
  if (!rules.length) return base;

  const at = now || new Date();
  if (rules.some((rule) => rule.mode === 'immediate')) return at;
  const days = rules.filter((rule) => rule.mode === 'days').map((rule) => rule.days as number);
  if (!days.length) return base;
  const queueCutoff = new Date(at.getTime() - Math.min.apply(null, days) * 86400 * 1000);
  if (!base) return queueCutoff;
  /* Rows are selected with `start_stamp < cutoff`, so a LATER cutoff selects
     MORE. The shortest retention gives the latest cutoff, which is why C10 uses
     Math.min on days — and why the two cutoffs are combined by taking the later
     one, not the earlier. */
  return queueCutoff.getTime() > base.getTime() ? queueCutoff : base;
};

/* -------------------------------------------------------------------------
 * The loading half. The ONLY thing here that touches a database.
 * ------------------------------------------------------------------------- */

/**
 * One company's contact centres, read once per sweep.
 *
 * `Queue` is the mongoose model (`models/QueueModel.js`). Everything is wrapped:
 * a read that fails for ANY reason returns `unreadable` with the reason in it,
 * and the caller then keeps rather than guesses. An EMPTY result is not a
 * failure — a company with no contact centres is an ordinary company.
 */
export const loadQueueRules = async (
  company: { uuid?: string },
  Queue: { find: (filter: unknown, projection?: unknown) => { lean: () => Promise<QueueRow[]> } },
  c10: C10Rules,
): Promise<QueueLoad> => {
  const load: QueueLoad = { queues: {}, unreadable: null };
  try {
    const rows = await Queue.find(
      { company_uuid: company && company.uuid },
      { extension: 1, site_uuid: 1, settings: 1 },
    ).lean();

    (rows || []).forEach((row) => {
      const ext = text(row.extension);
      if (!ext) return;
      const voicemail = c10.asObject(c10.asObject(row.settings).voicemail);
      const hold = c10.asObject(voicemail.legal_hold);
      load.queues[ext] = {
        site_uuid: text(row.site_uuid) || null,
        retention: c10.readRetentionNode(voicemail.retention),
        hold:
          hold.active === true
            ? { scope: 'mailbox', mailbox: ext, reason: text(hold.reason) || 'contact centre legal hold' }
            : null,
      };
    });
  } catch (error: any) {
    load.queues = {};
    load.unreadable = text(error && error.message) || 'MongoDB could not be read';
  }
  return load;
};
