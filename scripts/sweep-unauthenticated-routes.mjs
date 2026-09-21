/* Structural sweep for routes whose middleware chain contains NO auth or
 * verification function.
 *
 * Not a pattern grep for suspicious names - pattern greps have missed things in
 * this programme repeatedly. It walks every router mounted in the live app.js,
 * splits each route registration into its middleware arguments, and asks
 * whether ANY of them is a known guard. A route is "open" only when none is.
 *
 * Run against a local copy of the real live bytes:
 *   node scripts/sweep-unauthenticated-routes.mjs <dist dir> [--json]
 *
 * The suite in tests/unauthenticated-sweep-test.cjs proves the method finds a
 * known-guarded route and a known-open one, so a zero here means something.
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/* Anything in this list ends the question: the route has a guard. Rate limits,
   validators and request-source sniffers are deliberately NOT here - they
   shape a request, they do not establish who is asking. */
const GUARDS = [
  'AuthMiddleware_1.default',
  'AuthMiddleware_1.AuthMiddleware',
  'PrivateCallAuth_1.PrivateCallAuth',
  'AdminMiddleware_1.default',
  'SecurityAlertBarrier_1.default',
  'SignupTokenAuth_1',
  'RoleGuard_1',
  'PermissionGuard_1.RequirePermission',
  'WorkdayPermissionGuard_1',
  'SecurityActionGuard_1',
  'IpAllowlistApiGuard_1',
  'SignupCaptchaGuard_1',
  'SignupIdentityValidationGuard_1',
  'CompanyPolicyLock_1',
  'CompanySettingsSectionGuard_1',
  'VoicemailPinPolicy_1',
  'PublicWriteGuard_1.PublicWriteGuard',
  'TenantAuthMiddleware',
  'AuthVerifier',
  'verifyToken',
  'authenticate',
];

const WRITE_METHODS = new Set(['post', 'put', 'patch', 'delete']);

/* Commented-out registrations are the trap here: contactRoute.js, campaignRoute.js
   and callQueueRoute.js all carry old `// router.post("/list", auth, ...)` lines,
   and counting them reports live routes that do not exist and dead ones as open.
   Comments are removed before anything is parsed, with quotes respected so a
   path containing // survives. */
export function stripComments(text) {
  let out = '';
  let i = 0;
  let quote = null;
  while (i < text.length) {
    const c = text[i];
    const d = text[i + 1];
    if (quote) {
      out += c;
      if (c === '\\') { out += d === undefined ? '' : d; i += 2; continue; }
      if (c === quote) quote = null;
      i += 1;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') { quote = c; out += c; i += 1; continue; }
    if (c === '/' && d === '/') {
      while (i < text.length && text[i] !== '\n') i += 1;
      continue;
    }
    if (c === '/' && d === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i += 1;
      i += 2;
      continue;
    }
    out += c;
    i += 1;
  }
  return out;
}

/* Router variable -> mount prefix, read from app.js's app.use() lines. */
export function mountsFrom(appText) {
  const mounts = new Map();
  const re = /app\.use\(\s*["'`]([^"'`]+)["'`]\s*,\s*([A-Za-z0-9_$]+)_1\.default\s*\)/g;
  let m;
  while ((m = re.exec(appText)) !== null) {
    if (!mounts.has(m[2])) mounts.set(m[2], m[1]);
  }
  return mounts;
}

/* Split a route registration's arguments at top level, so a nested call such as
   (0, catchErrors)(handler) stays one argument. */
export function splitArgs(text) {
  const out = [];
  let depth = 0, start = 0, quote = null;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quote) {
      if (c === quote && text[i - 1] !== '\\') quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') { quote = c; continue; }
    if (c === '(' || c === '[' || c === '{') depth += 1;
    else if (c === ')' || c === ']' || c === '}') depth -= 1;
    else if (c === ',' && depth === 0) { out.push(text.slice(start, i)); start = i + 1; }
  }
  out.push(text.slice(start));
  return out.map((s) => s.trim()).filter(Boolean);
}

/* Find each `<router>.<method>(...)` registration and return its full argument
   text, balancing brackets rather than stopping at the first ')'. */
export function registrations(source, routerVar) {
  const found = [];
  const head = new RegExp(`${routerVar}\\.(get|post|put|patch|delete|all)\\(`, 'g');
  let m;
  while ((m = head.exec(source)) !== null) {
    let depth = 1, i = head.lastIndex, quote = null;
    while (i < source.length && depth > 0) {
      const c = source[i];
      if (quote) { if (c === quote && source[i - 1] !== '\\') quote = null; }
      else if (c === '"' || c === "'" || c === '`') quote = c;
      else if (c === '(') depth += 1;
      else if (c === ')') depth -= 1;
      i += 1;
    }
    found.push({ method: m[1], args: source.slice(head.lastIndex, i - 1) });
    // Resume AFTER this registration. Without this the regex walks back into
    // the arguments and reports the same route twice, with a shorter chain.
    head.lastIndex = i;
  }
  return found;
}

export function sweepRouter(source, routerVar, prefix) {
  const rows = [];
  for (const reg of registrations(source, routerVar)) {
    const args = splitArgs(reg.args);
    if (args.length === 0) continue;
    const pathArg = args[0].replace(/^[`'"]|[`'"]$/g, '');
    if (!pathArg.startsWith('/')) continue;
    /* The LAST argument is the handler, and searching its body for a guard
       name is how a grep calls a route guarded when the string only appears
       inside the controller. Only the middleware before it counts. */
    const chain = args.slice(1, -1).join(' , ');
    const guards = GUARDS.filter((g) => chain.includes(g));
    rows.push({
      route: `${prefix}${pathArg === '/' ? '' : pathArg}`,
      method: reg.method.toUpperCase(),
      writes: WRITE_METHODS.has(reg.method),
      guards,
      open: guards.length === 0,
    });
  }
  return rows;
}

export function sweepDist(dist) {
  const appPath = join(dist, 'app.js');
  const mounts = mountsFrom(stripComments(readFileSync(appPath, 'utf8')));
  const routersDir = join(dist, 'routers');
  const files = existsSync(routersDir) ? readdirSync(routersDir).filter((f) => f.endsWith('.js')) : [];
  const rows = [];
  for (const file of files) {
    const source = stripComments(readFileSync(join(routersDir, file), 'utf8'));
    const varMatch = source.match(/const\s+([A-Za-z0-9_$]+)\s*=\s*express_1\.default\.Router\(\)/);
    if (!varMatch) continue;
    const routerVar = varMatch[1];
    // The export name app.js mounts under is the file's basename in this dist.
    const base = file.replace(/\.js$/, '');
    const prefixes = [...mounts.entries()].filter(([k]) => k === base).map(([, v]) => v);
    const prefix = prefixes.length ? prefixes[0] : `?/${base}`;
    for (const row of sweepRouter(source, routerVar, prefix)) {
      rows.push(Object.assign({ file: `routers/${file}` }, row));
    }
  }
  return rows;
}

if (process.argv[1] && process.argv[1].endsWith('sweep-unauthenticated-routes.mjs')) {
  const dist = process.argv[2];
  if (!dist) { console.error('usage: sweep-unauthenticated-routes.mjs <dist dir> [--json]'); process.exit(2); }
  const rows = sweepDist(dist);
  const open = rows.filter((r) => r.open);
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify({ total: rows.length, open }, null, 2));
  } else {
    console.log(`${rows.length} routes, ${open.length} with no guard in the chain`);
    for (const r of open) console.log(`${r.open ? 'OPEN ' : '     '} ${r.writes ? 'WRITE' : 'read '} ${r.method.padEnd(6)} ${r.route}   (${r.file})`);
  }
}
