/* A screen must not SEND a locked value, not merely refuse to draw one.
 *
 * -----------------------------------------------------------------------------
 * WHY THE SCREEN GUARD EXISTS BESIDE THE SERVER ONE
 *
 * The server is the authority: `CompanyPolicyLock` refuses a locked change with
 * 403 and a `locked_fields` list, and the C5 patch extends it to the two columns
 * the person's own screens write. This is the second half, and it is not
 * belt-and-braces.
 *
 * `POST /api/update-user-setting` REPLACES the named column outright
 * (AuthController.updateUserSetting: `User.update({ [key]: value })`), and the
 * personal screens build that whole column from their form. So a form control
 * that is greyed out still contributes its hydrated value to the body, and any
 * control the screen does not know is governed contributes whatever the person
 * typed. With a locked field the server would then refuse the ENTIRE save — a
 * person who changed their ring order would be told their opening hours are
 * locked and lose the ring order too.
 *
 * So the screen sends the STORED value for every locked location and its own for
 * everything else. Nothing locked can change, nothing unlocked is lost, and the
 * save succeeds. The server refusal stays as the authority for anything that
 * reaches the endpoint another way.
 *
 * -----------------------------------------------------------------------------
 * RESTORE, NEVER DELETE.
 *
 * A locked location is set back to exactly what is stored, including "stored
 * nothing" — which removes the key rather than writing null, because a null
 * where the record had no key at all is a change, and the server compares
 * material values. This is what makes a lock safe: it freezes, it does not
 * erase. Unlocking gives the person their own setting back because nobody ever
 * overwrote it.
 *
 * PURE. See tests/locked-field-guard-test.cjs.
 */

/** One place on the person's record a locked feature can be written from. */
export interface LockedLocation {
  /** The feature that is locked, for the refusal message. */
  key: string;
  /** Dotted path inside the column being saved. '' means the whole column. */
  path: string;
}

const isPlainObject = (value: unknown): value is Record<string, any> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/** Parses a column that may arrive as encoded text, as several of them do. */
export const asRecord = (value: unknown): Record<string, any> | null => {
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return isPlainObject(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
  return isPlainObject(value) ? value : null;
};

/* `undefined`, not `null`, the moment the walk runs out of record. The two are
   different instructions to `setPath` below — absent means "delete the key",
   null means "write null" — and a failed read handing back `null` would write a
   null into a record that simply had no such key. */
const readPath = (source: any, path: string): any =>
  path === ''
    ? source
    : path.split('.').reduce((value, key) => (value == null ? undefined : value[key]), source);

/* Clones only the nodes along the path. `undefined` removes the leaf instead of
   writing it, so "the record had no such key" round-trips as itself. */
const setPath = (source: any, path: string, value: any): any => {
  const [head, ...rest] = path.split('.');
  const base: any = isPlainObject(source) ? { ...source } : {};
  if (rest.length) {
    base[head] = setPath(source?.[head], rest.join('.'), value);
    return base;
  }
  if (value === undefined) delete base[head];
  else base[head] = value;
  return base;
};

/* `__proto__` and friends would let a path walk out of the record it is meant
   to be inside. Every path here comes from the feature table, but a guard that
   is only safe because of where its input happens to come from is one refactor
   from being unsafe. */
const UNSAFE_SEGMENTS = ['__proto__', 'prototype', 'constructor'];
const pathIsSafe = (path: string): boolean =>
  path === '' || path.split('.').every((part) => part !== '' && !UNSAFE_SEGMENTS.includes(part));

export interface GuardResult {
  /** The value to send for this column. */
  value: unknown;
  /** The features whose values were put back because they are locked. */
  restored: string[];
}

/**
 * The column to send, with every locked location taken from the stored record.
 *
 * `stored` is the person's current column as the screen loaded it; `outgoing`
 * is what the form built. A locked location whose path is unsafe is skipped and
 * reported, never applied.
 */
export const guardLockedFields = (
  stored: unknown,
  outgoing: unknown,
  locked: LockedLocation[],
): GuardResult => {
  const storedRecord = asRecord(stored);
  const restored: string[] = [];

  /* The whole column is locked: send back exactly what is stored. */
  const wholeColumn = (locked || []).find((entry) => entry.path === '' && pathIsSafe(entry.path));
  if (wholeColumn) {
    return { value: storedRecord ?? {}, restored: [wholeColumn.key] };
  }

  let next = asRecord(outgoing);
  if (next === null) return { value: outgoing, restored };

  (locked || []).forEach((entry) => {
    if (!entry || !pathIsSafe(entry.path)) return;
    const storedValue = readPath(storedRecord, entry.path);
    const outgoingValue = readPath(next, entry.path);
    /* Nothing stored and nothing outgoing is not a change, so it is not a
       restore either — reporting it would put a field in the "put back" list
       that nobody touched. */
    if (storedValue === undefined && outgoingValue === undefined) return;
    next = setPath(next, entry.path, storedValue);
    if (!restored.includes(entry.key)) restored.push(entry.key);
  });

  return { value: next, restored };
};

/**
 * What to tell a person whose edit was held back, or null when none was.
 *
 * Only ever shown after they pressed Save on a screen that also draws the lock,
 * so it is a confirmation rather than a surprise. It names the rest of the save
 * going through, because "some settings were not changed" on its own reads as
 * "nothing was saved".
 */
export const describeRestored = (restored: string[], nouns: Record<string, string> = {}): string | null => {
  if (!restored || restored.length === 0) return null;
  const names = restored.map((key) => nouns[key] || key.replace(/_/g, ' '));
  const list =
    names.length === 1
      ? names[0]
      : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return `Everything else was saved. ${list} is set by your company or office, so it was left as it is.`;
};
