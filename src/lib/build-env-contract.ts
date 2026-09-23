/* What the frontend build must be given before its output may be deployed.
 *
 * -----------------------------------------------------------------------------
 * THE DEFECT THIS EXISTS TO MAKE LOUD
 *
 * `vite.config.ts` loads the app's environment from a directory outside the
 * repository. On 134.119.214.215 that directory is `drwx------ root root`.
 * Measured on that host, 20 September 2026, as uid 1001 (`ucaas`), calling
 * Vite 6.4.3's own `loadEnv('production', dir, 'VITE_')`:
 *
 *   SUBJECT  /etc/mycountrymobile-web          -> 0 variables, and NO error
 *   CONTROL  a readable dir holding two VITE_ vars -> 2 variables
 *
 * The control matters: the subject returning nothing is not `loadEnv` being
 * broken or the prefix being wrong. `loadEnv` swallows the EACCES and returns
 * `{}`. The build then succeeds, `import.meta.env.VITE_API_BASE_URL` is the
 * empty string, every request the app makes goes to a relative path, and the
 * portal answers 405 to all of them. A plausible-looking bundle, silently wrong.
 *
 * The permission fault is for a server administrator to fix, and it will come
 * back in some other form on some other host. THIS module is the part that
 * survives that: the build states what it must have, and stops when it does not
 * have it. It is worth more than the permission fix, because it catches every
 * future variant — a renamed variable, a half-copied env file, a new host set up
 * from memory, a developer building without the file at all.
 *
 * -----------------------------------------------------------------------------
 * IT NEVER PRINTS A VALUE
 *
 * Every report below names variables and says whether they resolved. No value is
 * ever included, not even a truncated one, and not even for a variable that only
 * holds a public origin. The env directory mixes public origins with real
 * secrets, this repository is public, and build logs get pasted into tickets.
 * The one thing a build guard must not do is become the leak.
 *
 * (That is not hypothetical here. `getEnv()` in src/lib/utils.ts carries its own
 * scar: it used to spread the entire env object into the bundle, which put a
 * WhatsApp token nothing read in front of every visitor. Found 5 Sep 2026.)
 *
 * -----------------------------------------------------------------------------
 * No React, no I/O, no `process`. Readability is probed by a function the caller
 * passes in, so this file can be tested without a filesystem and cannot itself
 * open anything. See tests/build-env-contract-test.cjs.
 */

/* ---- What the app actually reads ---------------------------------------- */

/**
 * Loss of this one variable breaks every screen in the product.
 *
 * Counted in the source on the branch this was written against: 57 reads of
 * `import.meta.env.VITE_API_BASE_URL` / `getEnv().VITE_API_BASE_URL`, against a
 * control that separated genuine reads from the seven `INVITE_*` constants a
 * naive `VITE_[A-Z_]+` grep also matches (`INVITE_RESEND`, `INVITE_PENDING`,
 * `INVITE_ACCEPT`, `INVITE_MEMBER`, `INVITE_INSPECT`, `INVITE_TTL_HOURS`,
 * `INVITE_MIN_PASSWORD_LENGTH`). Without that control the list below would have
 * carried seven variables that do not exist.
 */
export const REQUIRED_BUILD_VARS = ['VITE_API_BASE_URL'] as const;

/**
 * The other origins this app talks to.
 *
 * Each one missing breaks a feature rather than the product, so by default their
 * absence is ANNOUNCED and the build continues — a server that has never been
 * given AI or whiteboard settings should still be able to build its portal. Set
 * `strict` to promote them to failures, which is what a deployment pipeline
 * should do.
 */
export const ANNOUNCED_BUILD_VARS = [
  'VITE_AI_SOCKET_URL',
  'VITE_AI_URL',
  'VITE_AGENTIC_API_URL',
  'VITE_NOTIFICATION_SOCKET_URL',
  'VITE_TEMPLATE_BASE_URL',
  'VITE_WHITEBOARD_BASE_URL',
] as const;

export type RequiredBuildVar = (typeof REQUIRED_BUILD_VARS)[number];
export type AnnouncedBuildVar = (typeof ANNOUNCED_BUILD_VARS)[number];

/* ---- Judging one value --------------------------------------------------- */

/**
 * Text that is present in the file but means "nobody filled this in".
 *
 * An unreplaced placeholder is worse than an empty value, because an empty value
 * at least looks wrong in a diff. These are matched on the WHOLE trimmed value,
 * lower-cased — never as a substring, because a real origin may legitimately
 * contain the word `none` (`none.mycountrymobile.com` would be a silly hostname
 * but it is not this guard's business to forbid it).
 */
const PLACEHOLDER_VALUES = [
  '',
  'undefined',
  'null',
  'none',
  'todo',
  'changeme',
  'change_me',
  'xxx',
  'x',
  '-',
  'tbd',
  'replace_me',
  'your_api_url_here',
];

export type VarVerdict =
  /** Present and usable. */
  | { state: 'ok' }
  /** Absent from the environment altogether. */
  | { state: 'missing' }
  /** Present but empty, or whitespace only. */
  | { state: 'empty' }
  /** Present but obviously a placeholder nobody replaced. */
  | { state: 'placeholder' }
  /** Present but not a URL, on a variable whose name says it is one. */
  | { state: 'not_a_url' };

/**
 * Whether a name ends in something that promises a URL.
 *
 * Used only to decide whether to apply the URL check, so a future
 * `VITE_SOMETHING_TIMEOUT` is not rejected for failing to parse.
 */
const namesAUrl = (name: string): boolean =>
  /_(URL|URI|ORIGIN|ENDPOINT|BASE_URL)$/.test(name);

/**
 * `new URL` accepts a great deal, so this checks the two things that actually
 * go wrong: no scheme at all (`api2.mycountrymobile.com`, which the browser
 * would resolve against the portal's own origin and quietly 405), and a scheme
 * that is not http(s) or ws(s).
 */
const looksLikeUrl = (value: string): boolean => {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  if (!['http:', 'https:', 'ws:', 'wss:'].includes(parsed.protocol)) return false;
  return !!parsed.hostname;
};

export const judgeBuildVar = (name: string, value: unknown): VarVerdict => {
  if (value === undefined || value === null) return { state: 'missing' };

  const text = String(value);
  if (!text.trim()) return { state: 'empty' };
  if (PLACEHOLDER_VALUES.includes(text.trim().toLowerCase())) return { state: 'placeholder' };
  if (namesAUrl(name) && !looksLikeUrl(text.trim())) return { state: 'not_a_url' };

  return { state: 'ok' };
};

/* ---- Judging the whole environment --------------------------------------- */

export interface BuildEnvProblem {
  name: string;
  state: Exclude<VarVerdict['state'], 'ok'>;
  /** True when this problem alone must stop the build. */
  fatal: boolean;
}

export interface BuildEnvReport {
  /** True when the build may proceed. */
  ok: boolean;
  /**
   * True when NOT ONE prefixed variable resolved. This is the 215 fault — an
   * unreadable or wrong env directory — and it is reported separately because
   * "0 of 19" needs a different sentence from "one of them is blank".
   */
  environmentEmpty: boolean;
  /** How many `VITE_`-prefixed variables resolved at all. Names, never values. */
  resolvedCount: number;
  problems: BuildEnvProblem[];
  /** The whole message, ready to throw or print. Empty string when ok. */
  message: string;
}

export interface BuildEnvCheckInput {
  /** The loaded environment. Vite hands this over as `config.env`. */
  env: Record<string, unknown> | null | undefined;
  /** The directory it was loaded from, quoted in the message. Never read here. */
  envDir?: string;
  /** Promote the announced variables to failures. */
  strict?: boolean;
  /** Override the required list. For tests, and for a future second entrypoint. */
  required?: readonly string[];
  /** Override the announced list. */
  announced?: readonly string[];
}

const STATE_WORDS: Record<Exclude<VarVerdict['state'], 'ok'>, string> = {
  missing: 'not set at all',
  empty: 'set but empty',
  placeholder: 'still holds an unreplaced placeholder',
  not_a_url: 'is not a usable http(s)/ws(s) URL',
};

/**
 * The empty-environment sentence.
 *
 * Separated out because it is the one a person will actually meet, and because
 * it has to say what to do. It names the directory — a path, not its contents —
 * and the identity the build is running as is left to the caller to append,
 * since this module may not touch `process`.
 */
export const emptyEnvironmentMessage = (envDir?: string): string =>
  [
    'BUILD STOPPED: the build environment is completely empty.',
    '',
    `Not one VITE_ variable resolved${envDir ? ` from ${envDir}` : ''}.`,
    'That is not a missing setting, it is a missing FILE — the env directory was',
    'not readable by the user running this build, or is not where the config says.',
    '',
    'Vite does not raise an error for this. It returns nothing and carries on, so',
    'the build would have succeeded and produced a bundle with no API origin in',
    'it. Every API call from that bundle answers 405. That build must not ship.',
    '',
    'Check, as the user running the build:  ls -l <env dir>',
    'If it is readable and still empty, the variables are in a file Vite does not',
    'load for this mode (it reads .env, .env.local, .env.<mode>, .env.<mode>.local).',
  ].join('\n');

/**
 * Does this environment permit a deployable build?
 *
 * Pure. It is handed an object and returns a verdict; the caller decides whether
 * to throw. That split is deliberate, so the dev server can warn where the
 * production build must die.
 */
export const checkBuildEnv = ({
  env,
  envDir,
  strict = false,
  required = REQUIRED_BUILD_VARS,
  announced = ANNOUNCED_BUILD_VARS,
}: BuildEnvCheckInput): BuildEnvReport => {
  const source = env && typeof env === 'object' ? env : {};

  /* Vite's own env object also carries MODE, DEV, PROD, BASE_URL and SSR, which
     are always present and say nothing about whether the file was read. Only
     prefixed names count towards "did anything load". */
  const resolved = Object.keys(source).filter((key) => key.startsWith('VITE_'));
  const environmentEmpty = resolved.length === 0;

  const problems: BuildEnvProblem[] = [];

  for (const name of required) {
    const verdict = judgeBuildVar(name, source[name]);
    if (verdict.state !== 'ok') problems.push({ name, state: verdict.state, fatal: true });
  }

  for (const name of announced) {
    const verdict = judgeBuildVar(name, source[name]);
    if (verdict.state !== 'ok') problems.push({ name, state: verdict.state, fatal: strict });
  }

  const fatal = problems.filter((p) => p.fatal);
  const ok = fatal.length === 0 && !environmentEmpty;

  if (ok) return { ok, environmentEmpty, resolvedCount: resolved.length, problems, message: '' };

  if (environmentEmpty) {
    return {
      ok: false,
      environmentEmpty,
      resolvedCount: 0,
      problems,
      message: emptyEnvironmentMessage(envDir),
    };
  }

  const line = (p: BuildEnvProblem) =>
    `  ${p.fatal ? 'STOP ' : 'note '} ${p.name} — ${STATE_WORDS[p.state]}`;

  const message = [
    'BUILD STOPPED: the build environment is incomplete.',
    '',
    `${resolved.length} VITE_ variable(s) resolved${envDir ? ` from ${envDir}` : ''}, but:`,
    ...problems.map(line),
    '',
    'A bundle built without these looks normal and is not. Fix the environment',
    'and build again; do not deploy the output of a build that reported this.',
  ].join('\n');

  return { ok: false, environmentEmpty, resolvedCount: resolved.length, problems, message };
};

/**
 * The same check, phrased for a warning rather than a stop.
 *
 * The dev server uses this. A developer with no env file should be told clearly
 * and then left alone to work on a screen that does not need the API.
 */
export const warnBuildEnv = (input: BuildEnvCheckInput): string | null => {
  const report = checkBuildEnv(input);
  if (report.ok) return null;
  return report.message.replace(/^BUILD STOPPED:/, 'WARNING:');
};

/* ---- Where the environment comes from ------------------------------------ */

/**
 * Pick the first candidate directory this build identity can actually read.
 *
 * This is the non-root half of the fix, and it is inert until a server
 * administrator acts. The candidate list is tried in order; a directory that
 * does not exist, or that exists and cannot be read, is skipped. When none can
 * be read, the LAST candidate is returned anyway rather than throwing — so the
 * failure is reported by `checkBuildEnv` in one clear sentence, instead of as a
 * config-resolution stack trace before any of this runs.
 *
 * `isReadable` is injected. This module opens nothing.
 */
export const resolveEnvDir = (
  candidates: readonly (string | undefined | null)[],
  isReadable: (dir: string) => boolean,
): string => {
  const usable = candidates.filter((c): c is string => !!c && !!String(c).trim());
  if (usable.length === 0) return '';

  for (const dir of usable) {
    let readable = false;
    try {
      readable = isReadable(dir);
    } catch {
      readable = false;
    }
    if (readable) return dir;
  }

  return usable[usable.length - 1];
};
