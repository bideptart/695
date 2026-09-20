/* The build must not be able to ship an empty bundle quietly.
 *
 * Measured on 134.119.214.215 (215, the source host) as uid 1001 `ucaas`,
 * 20 September 2026, calling Vite 6.4.3's own loadEnv:
 *
 *   SUBJECT  loadEnv('production', '/etc/mycountrymobile-web', 'VITE_')
 *              -> 0 variables, no error thrown          (drwx------ root root)
 *   CONTROL  loadEnv('production', <a readable dir with two VITE_ vars>, 'VITE_')
 *              -> 2 variables: VITE_API_BASE_URL, VITE_APP_SLUG
 *
 * The control is the point. A zero from the subject proves the directory is
 * unreadable only because the identical call against a directory of the same
 * shape returns two. Without it, "0" could equally have meant a wrong prefix, a
 * wrong mode, or a broken loadEnv.
 *
 * NINE CATEGORIES, labelled below:
 *   1 happy path · 2 missing and empty · 3 malformed and placeholder
 *   4 shape and type surprises · 5 boundary · 6 idempotency
 *   7 STALE AND CONCURRENT · 8 FAILURE AND RECOVERY · 9 controls
 */

const {
  ANNOUNCED_BUILD_VARS,
  REQUIRED_BUILD_VARS,
  checkBuildEnv,
  emptyEnvironmentMessage,
  judgeBuildVar,
  resolveEnvDir,
  warnBuildEnv,
} = require('./build-env-contract.build.cjs');

let passed = 0;
let failed = 0;

const is = (name, actual, expected) => {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a === b) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}\n  expected ${b}\n  actual   ${a}`);
  }
};

const ok = (name, condition) => {
  if (condition) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}`);
  }
};

/* A complete environment, shaped the way Vite hands `config.env` over: the five
   built-ins it always adds, plus the prefixed variables from the files. The
   origins are invalid-TLD stand-ins; no real value from any env file appears in
   this repository. */
const FULL_ENV = {
  MODE: 'production',
  DEV: false,
  PROD: true,
  SSR: false,
  BASE_URL: '/',
  VITE_API_BASE_URL: 'https://api2.example.invalid',
  VITE_AI_SOCKET_URL: 'wss://ai.example.invalid',
  VITE_AI_URL: 'https://ai.example.invalid',
  VITE_AGENTIC_API_URL: 'https://agentic.example.invalid',
  VITE_NOTIFICATION_SOCKET_URL: 'wss://notify.example.invalid',
  VITE_TEMPLATE_BASE_URL: 'https://templates.example.invalid',
  VITE_WHITEBOARD_BASE_URL: 'https://board.example.invalid',
  VITE_APP_SLUG: 'mcm',
};

const without = (env, ...names) => {
  const copy = { ...env };
  for (const name of names) delete copy[name];
  return copy;
};

/* ------------------------------------------------------------------ 1. HAPPY */

{
  const report = checkBuildEnv({ env: FULL_ENV, envDir: '/etc/example' });
  is('1.1 a complete environment passes', report.ok, true);
  is('1.2 no problems are reported', report.problems, []);
  is('1.3 the message is empty when it passes', report.message, '');
  is('1.4 prefixed variables are counted, built-ins are not', report.resolvedCount, 8);
  is('1.5 a complete environment is not "empty"', report.environmentEmpty, false);
}

{
  /* Strict mode changes nothing when everything is present — otherwise the
     pipeline could not turn it on. */
  const report = checkBuildEnv({ env: FULL_ENV, strict: true });
  is('1.6 strict mode passes a complete environment', report.ok, true);
}

/* ------------------------------------------------- 2. MISSING AND EMPTY */

{
  const report = checkBuildEnv({ env: without(FULL_ENV, 'VITE_API_BASE_URL') });
  is('2.1 a missing API origin stops the build', report.ok, false);
  is('2.2 it is named', report.problems[0].name, 'VITE_API_BASE_URL');
  is('2.3 with the reason', report.problems[0].state, 'missing');
  is('2.4 and it is fatal', report.problems[0].fatal, true);
  ok('2.5 the message says the build stopped', report.message.startsWith('BUILD STOPPED:'));
}

{
  const report = checkBuildEnv({ env: { ...FULL_ENV, VITE_API_BASE_URL: '' } });
  is('2.6 an empty API origin stops the build', report.ok, false);
  is('2.7 empty is distinguished from missing', report.problems[0].state, 'empty');
}

{
  const report = checkBuildEnv({ env: { ...FULL_ENV, VITE_API_BASE_URL: '   \t ' } });
  is('2.8 whitespace only counts as empty', report.problems[0].state, 'empty');
}

{
  /* A secondary origin missing is announced, not fatal: a server never given AI
     settings must still be able to build its portal. */
  const report = checkBuildEnv({ env: without(FULL_ENV, 'VITE_AI_SOCKET_URL') });
  is('2.9 a secondary origin does not stop a normal build', report.ok, true);
  is('2.10 but it is still reported', report.problems.length, 1);
  is('2.11 marked not fatal', report.problems[0].fatal, false);
}

{
  const report = checkBuildEnv({ env: without(FULL_ENV, 'VITE_AI_SOCKET_URL'), strict: true });
  is('2.12 strict mode promotes it to a failure', report.ok, false);
  is('2.13 and marks it fatal', report.problems[0].fatal, true);
}

/* --------------------------------------- 3. MALFORMED AND PLACEHOLDER */

{
  for (const placeholder of ['undefined', 'null', 'TODO', 'ChangeMe', 'tbd', '-', 'your_api_url_here']) {
    const report = checkBuildEnv({ env: { ...FULL_ENV, VITE_API_BASE_URL: placeholder } });
    is(`3.1 "${placeholder}" is caught as a placeholder`, report.problems[0].state, 'placeholder');
  }
}

{
  /* The one that would otherwise ship. A host with no scheme resolves against
     the portal's own origin in the browser, which is exactly the 405. */
  const report = checkBuildEnv({ env: { ...FULL_ENV, VITE_API_BASE_URL: 'api2.example.invalid' } });
  is('3.2 an origin with no scheme is refused', report.ok, false);
  is('3.3 named as not a URL', report.problems[0].state, 'not_a_url');
}

{
  const report = checkBuildEnv({ env: { ...FULL_ENV, VITE_API_BASE_URL: 'ftp://api2.example.invalid' } });
  is('3.4 a non-web scheme is refused', report.problems[0].state, 'not_a_url');
}

{
  const report = checkBuildEnv({ env: { ...FULL_ENV, VITE_AI_SOCKET_URL: 'wss://ai.example.invalid' } });
  is('3.5 wss is accepted for a socket origin', report.ok, true);
}

/* ------------------------------------- 4. SHAPE AND TYPE SURPRISES */

{
  is('4.1 null is missing, not empty', judgeBuildVar('VITE_API_BASE_URL', null).state, 'missing');
  is('4.2 undefined is missing', judgeBuildVar('VITE_API_BASE_URL', undefined).state, 'missing');
  is('4.3 a number is stringified and judged', judgeBuildVar('VITE_X', 0).state, 'ok');
  is('4.4 false is not treated as absent', judgeBuildVar('VITE_X', false).state, 'ok');
}

{
  /* A name that does not promise a URL is not put through the URL check, so a
     future numeric or boolean setting cannot be failed for not parsing. */
  is('4.5 a non-URL name skips the URL check', judgeBuildVar('VITE_TEXT_TO_SPEECH_CHAR_LENGTH', '5000').state, 'ok');
  is('4.6 a URL-shaped name does not skip it', judgeBuildVar('VITE_SOMETHING_URL', '5000').state, 'not_a_url');
}

{
  is('4.7 no env object at all reads as empty', checkBuildEnv({ env: null }).environmentEmpty, true);
  is('4.8 undefined env reads as empty', checkBuildEnv({ env: undefined }).environmentEmpty, true);
  is('4.9 a non-object env reads as empty', checkBuildEnv({ env: 'nope' }).environmentEmpty, true);
}

/* ------------------------------------------------------ 5. BOUNDARY */

{
  /* One prefixed variable is not an empty environment, even when it is the
     wrong one. "Empty" must mean the file was not read, nothing else. */
  const report = checkBuildEnv({ env: { MODE: 'production', VITE_APP_SLUG: 'mcm' } });
  is('5.1 one unrelated prefixed var is not an empty environment', report.environmentEmpty, false);
  is('5.2 but the build still stops for the missing origin', report.ok, false);
  ok('5.3 and the message is the incomplete one, not the empty one',
    report.message.includes('incomplete'));
}

{
  const report = checkBuildEnv({ env: { MODE: 'production', DEV: false, PROD: true } });
  is('5.4 built-ins alone ARE an empty environment', report.environmentEmpty, true);
  ok('5.5 which gets the missing-FILE message', report.message.includes('missing FILE'));
}

{
  is('5.6 the required list is not empty', REQUIRED_BUILD_VARS.length > 0, true);
  is('5.7 nothing is in both lists',
    REQUIRED_BUILD_VARS.filter((n) => ANNOUNCED_BUILD_VARS.includes(n)), []);
}

/* -------------------------------------------------- 6. IDEMPOTENCY */

{
  const first = checkBuildEnv({ env: FULL_ENV, envDir: '/etc/example' });
  const second = checkBuildEnv({ env: FULL_ENV, envDir: '/etc/example' });
  is('6.1 the same input gives the same verdict', first, second);
}

{
  const env = { ...FULL_ENV };
  const before = JSON.stringify(env);
  checkBuildEnv({ env });
  checkBuildEnv({ env });
  is('6.2 checking does not modify the environment it was given', JSON.stringify(env), before);
}

{
  const broken = without(FULL_ENV, 'VITE_API_BASE_URL');
  is('6.3 a failing check is stable across repeats',
    checkBuildEnv({ env: broken }).message, checkBuildEnv({ env: broken }).message);
}

/* ----------------------------------------- 7. STALE AND CONCURRENT */

/* The env directory is chosen once, at config time, and two builds can run at
   once as different identities. These prove the choice depends only on what is
   readable at the moment it is asked, never on a cached answer or on order. */

{
  const readable = (dir) => dir === '/etc/mycountrymobile-web';
  is('7.1 root-only dir is used when it is the only readable one',
    resolveEnvDir([undefined, '/etc/mycountrymobile-web/public', '/etc/mycountrymobile-web'], readable),
    '/etc/mycountrymobile-web');
}

{
  /* The administrator has created the public half. Both are readable to root.
     Root and non-root must now pick the SAME directory, or the two identities
     produce different bundles from one commit — which is how a build starts
     lying again. */
  const rootSees = () => true;
  const ucaasSees = (dir) => dir === '/etc/mycountrymobile-web/public';
  const candidates = [undefined, '/etc/mycountrymobile-web/public', '/etc/mycountrymobile-web'];
  is('7.2 root picks the public half once it exists',
    resolveEnvDir(candidates, rootSees), '/etc/mycountrymobile-web/public');
  is('7.3 ucaas picks the same one',
    resolveEnvDir(candidates, ucaasSees), '/etc/mycountrymobile-web/public');
  is('7.4 the two identities agree',
    resolveEnvDir(candidates, rootSees), resolveEnvDir(candidates, ucaasSees));
}

{
  /* An explicit override beats both, so a pipeline running concurrently with a
     developer cannot be steered by whatever happens to exist on the box. */
  const candidates = ['/srv/pipeline-env', '/etc/mycountrymobile-web/public', '/etc/mycountrymobile-web'];
  is('7.5 MCM_ENV_DIR wins when readable', resolveEnvDir(candidates, () => true), '/srv/pipeline-env');
}

{
  /* Two runs, unreadable directory, different moments: the answer must not
     drift, and must not be "the first one that existed last time". */
  const never = () => false;
  const candidates = [undefined, '/etc/mycountrymobile-web/public', '/etc/mycountrymobile-web'];
  const a = resolveEnvDir(candidates, never);
  const b = resolveEnvDir(candidates, never);
  is('7.6 nothing readable falls back to the last candidate', a, '/etc/mycountrymobile-web');
  is('7.7 and does so identically on a second run', a, b);
}

{
  /* The half-migrated state: the admin created the public directory and has not
     yet copied everything into it. A concurrent build must fail, not ship a
     bundle missing the origins that stayed behind. */
  const halfMigrated = { MODE: 'production', VITE_APP_SLUG: 'mcm', VITE_AI_URL: 'https://ai.example.invalid' };
  const report = checkBuildEnv({ env: halfMigrated, envDir: '/etc/mycountrymobile-web/public' });
  is('7.8 a half-copied public env stops the build', report.ok, false);
  ok('7.9 and names the directory it read', report.message.includes('/etc/mycountrymobile-web/public'));
}

/* --------------------------------------- 8. FAILURE AND RECOVERY */

{
  /* The 215 fault exactly: nothing resolved, nothing thrown by Vite. */
  const report = checkBuildEnv({ env: {}, envDir: '/etc/mycountrymobile-web' });
  is('8.1 the measured 215 state stops the build', report.ok, false);
  is('8.2 and is identified as an empty environment', report.environmentEmpty, true);
  is('8.3 with nothing resolved', report.resolvedCount, 0);
  ok('8.4 the message names the directory', report.message.includes('/etc/mycountrymobile-web'));
  ok('8.5 and says Vite does not raise an error for it',
    report.message.includes('does not raise an error'));
  ok('8.6 and says the build must not ship', report.message.includes('must not ship'));
  ok('8.7 and tells the person what to run', report.message.includes('ls -l'));
}

{
  /* Recovery: the administrator creates the public half and the same code path
     now passes, with no code change between the two. */
  const before = checkBuildEnv({ env: {}, envDir: '/etc/mycountrymobile-web' });
  const after = checkBuildEnv({ env: FULL_ENV, envDir: '/etc/mycountrymobile-web/public' });
  is('8.8 before the fix: stopped', before.ok, false);
  is('8.9 after the fix: passes', after.ok, true);
  is('8.10 and the fix needed no change to the required list', after.problems, []);
}

{
  /* Partial recovery must not read as full recovery. */
  const partial = checkBuildEnv({ env: without(FULL_ENV, 'VITE_AI_URL', 'VITE_WHITEBOARD_BASE_URL') });
  is('8.11 a partly recovered environment still reports', partial.problems.length, 2);
  is('8.12 but does not stop a normal build', partial.ok, true);
  is('8.13 and does stop a strict one',
    checkBuildEnv({ env: without(FULL_ENV, 'VITE_AI_URL'), strict: true }).ok, false);
}

{
  /* The dev server gets the same finding worded as a warning, so a developer is
     told once and then left to work. */
  is('8.14 a good environment warns about nothing', warnBuildEnv({ env: FULL_ENV }), null);
  const warning = warnBuildEnv({ env: {}, envDir: '/etc/mycountrymobile-web' });
  ok('8.15 a broken one warns', typeof warning === 'string' && warning.length > 0);
  ok('8.16 and does not claim the build stopped', !warning.includes('BUILD STOPPED'));
  ok('8.17 while carrying the same diagnosis', warning.includes('missing FILE'));
}

/* ------------------------------------------------------ 9. CONTROLS */

/* A zero proves nothing until the same check finds a control of the same shape.
   Each control below is the SAME call as the finding above it, differing only in
   the one thing being claimed. */

{
  /* Control for 8.1: the identical call, on an environment that IS complete,
     returns ok. So "stopped" came from the environment, not from the checker
     refusing everything. */
  is('9.1 CONTROL the same call passes a complete environment',
    checkBuildEnv({ env: FULL_ENV, envDir: '/etc/mycountrymobile-web' }).ok, true);
}

{
  /* Control for the placeholder list: a real-looking origin that CONTAINS a
     placeholder word as a substring must pass, or the check is just banning
     words. */
  is('9.2 CONTROL a real origin containing "none" passes',
    judgeBuildVar('VITE_API_BASE_URL', 'https://none.example.invalid').state, 'ok');
  is('9.3 CONTROL a real origin containing "tbd" passes',
    judgeBuildVar('VITE_API_BASE_URL', 'https://tbd-eu.example.invalid').state, 'ok');
}

{
  /* Control for "prefixed variables are counted": the built-ins Vite always
     adds must NOT count, or an unreadable directory would look populated. */
  const builtInsOnly = { MODE: 'production', DEV: false, PROD: true, SSR: false, BASE_URL: '/' };
  is('9.4 CONTROL five built-ins count as zero', checkBuildEnv({ env: builtInsOnly }).resolvedCount, 0);
  is('9.5 CONTROL one real variable counts as one',
    checkBuildEnv({ env: { ...builtInsOnly, VITE_APP_SLUG: 'mcm' } }).resolvedCount, 1);
}

{
  /* Control for the injected probe: resolveEnvDir must genuinely consult it.
     Same candidates, opposite probe, opposite answer. */
  const candidates = ['/a', '/b'];
  is('9.6 CONTROL probe true picks the first', resolveEnvDir(candidates, (d) => d === '/a'), '/a');
  is('9.7 CONTROL probe false skips to the next', resolveEnvDir(candidates, (d) => d === '/b'), '/b');
}

{
  /* Control for the probe throwing: a probe that explodes must be read as "not
     readable", not crash the config. */
  is('9.8 CONTROL a throwing probe is treated as unreadable',
    resolveEnvDir(['/a', '/b'], (d) => { if (d === '/a') throw new Error('EACCES'); return true; }),
    '/b');
}

{
  is('9.9 CONTROL an empty candidate list returns empty', resolveEnvDir([], () => true), '');
  is('9.10 CONTROL blank candidates are ignored', resolveEnvDir([' ', null, '/b'], () => true), '/b');
}

{
  /* THE CONTROL THAT MATTERS MOST. No message this module can produce may carry
     a value. Every one is built from a fixture whose values are unmistakable, so
     a leak would be visible. */
  const secretish = {
    MODE: 'production',
    VITE_API_BASE_URL: '',
    VITE_AI_URL: 'https://SENTINEL-VALUE-MUST-NOT-APPEAR.example.invalid',
    VITE_STRIPE_SECRET: 'SENTINEL-VALUE-MUST-NOT-APPEAR',
  };
  const report = checkBuildEnv({ env: secretish, envDir: '/etc/mycountrymobile-web' });
  ok('9.11 CONTROL no value reaches the message',
    !report.message.includes('SENTINEL-VALUE-MUST-NOT-APPEAR'));
  ok('9.12 CONTROL no value reaches the problem list',
    !JSON.stringify(report.problems).includes('SENTINEL-VALUE-MUST-NOT-APPEAR'));
  ok('9.13 CONTROL the whole report carries no value',
    !JSON.stringify(report).includes('SENTINEL-VALUE-MUST-NOT-APPEAR'));
  ok('9.14 CONTROL the warning form carries no value either',
    !String(warnBuildEnv({ env: secretish })).includes('SENTINEL-VALUE-MUST-NOT-APPEAR'));
  /* And the counter-control: the sentinel really was in the input, so 9.11-9.14
     are not passing because the string was never there. */
  ok('9.15 CONTROL the sentinel really was in the input',
    JSON.stringify(secretish).includes('SENTINEL-VALUE-MUST-NOT-APPEAR'));
  /* Names may appear — that is the whole point of the report. */
  ok('9.16 CONTROL names still appear, so the report is not simply blank',
    report.message.includes('VITE_API_BASE_URL'));
}

{
  /* Control for the two messages being genuinely different, since the value of
     separating them is that a person reads a different instruction. */
  const empty = checkBuildEnv({ env: {}, envDir: '/x' }).message;
  const incomplete = checkBuildEnv({ env: { VITE_APP_SLUG: 'mcm' }, envDir: '/x' }).message;
  ok('9.17 CONTROL the two failures word themselves differently', empty !== incomplete);
  is('9.18 CONTROL emptyEnvironmentMessage is the one used for empty',
    empty, emptyEnvironmentMessage('/x'));
}

console.log(`build-env-contract: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
