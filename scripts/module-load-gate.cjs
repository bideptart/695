#!/usr/bin/env node
/* LOAD every module a patched service will load on start-up, and fail on any
 * throw. This is the gate `node --check` cannot be.
 *
 * WHY IT EXISTS — 22 September 2026, 13:04 UTC, about 70 seconds of API down.
 * ---------------------------------------------------------------------------
 * `patch_queue_scope_guard.py` wrote `campaignRoute.js` with the guard's
 * `require` BELOW the route that used it. The file parses, so `node --check`
 * passed, the package's own dry run passed, and the chain proof was green. The
 * defect only exists at MODULE LOAD:
 *
 *     ReferenceError: Cannot access 'WorkdayPermissionGuard_1' before
 *     initialization   at dist/routers/campaignRoute.js:86:119
 *
 * `pm2 reload` loads the module. default-api crash-looped, restarts 183 -> 226.
 *
 * `backend-patches/c1-guard-dist/exercise/module-load-and-symbols.cjs` already
 * did something like this, but only for the files ITS OWN package touches, on a
 * seven-file mirror, with only the c1-guard-dist ladder applied. The
 * combination that broke — contact-center-authz's campaignRoute edit sitting on
 * top of the c1-guard ladder — existed nowhere but 181. So it was never loaded
 * anywhere before it was loaded in production.
 *
 * WHAT THIS LOADS
 * ---------------
 *   1. every router the service's entry file mounts, read out of that file's
 *      own `require(...)` calls rather than from a list somebody maintains;
 *   2. every other module under the service's router directories, so a router
 *      nothing mounts cannot rot unseen;
 *   3. every live file any package in `docs/deploy-order.json` writes,
 *      installs or reads for this service.
 * Each is `require()`d for real, inside the replica, and ANY throw fails.
 *
 * WHAT IS STUBBED, AND WHERE THE BOUNDARY IS
 * ------------------------------------------
 * The boundary is the npm package. A bare specifier that does not resolve —
 * `sequelize`, `mongoose`, `nats`, `ioredis`, `express`, `stripe` — is answered
 * with a permissive stub, so `require()` succeeds with no database, no Mongo,
 * no message bus and no network. Everything INSIDE the service's own dist is
 * loaded for real, because that is the half this release patches and the half
 * that can be wrong.
 *
 * That split is what makes the gate sharp. A stub can hide a bad npm call; it
 * cannot hide a temporal dead zone, a `require` that resolves to nothing, a
 * missing export, or `RequireWorkdayPermission` throwing at load on a guard key
 * that is not in `constants/workdayPermissions.js` — which is the other way
 * this release could stop the API from starting.
 *
 * A relative `require` that does not resolve is NEVER stubbed. Neither is a
 * `@/` path alias, which is a tsc emit bug and not a package.
 *
 * USAGE
 *   node scripts/module-load-gate.cjs <replica-root> [--service default-api]
 *   node scripts/module-load-gate.cjs <replica-root> --fully-patched
 *   node scripts/module-load-gate.cjs <replica-root> --control
 *
 * <replica-root> is the directory holding the service's `dist`, or the `dist`
 * itself. --control plants a temporal dead zone in a scratch COPY and requires
 * the gate to fail on it; a gate that cannot fail proves nothing.
 *
 * THE COPY IS MADE HERE — 23 September 2026. The line above was true only
 * because `prove-deploy-chains.sh` copied the tree before calling this script.
 * Run by hand, `--control` planted its fault in the replica it was GIVEN and
 * left it there: the next honest run over that replica reported the control's
 * leftover as a failure of its own, and a replica poisoned this way could be
 * rsynced onto a live host. The copy is now made by the thing that does the
 * damage, so the promise holds however this is called.
 *
 * --fully-patched says the replica has every package in the ORDER applied, so
 * a live file the ORDER INSTALLS must be present. Without it a missing one is
 * reported and not counted against the run, because on an unpatched tree those
 * files legitimately do not exist yet.
 *
 * It contacts no host, listens on no port and writes nothing outside the
 * replica root it is given.
 */

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

const REPO = path.resolve(__dirname, '..');

/* --------------------------------------------------------------------------
 * The service shapes. Three compiled layouts, and they are not the same.
 * ------------------------------------------------------------------------ */
const SHAPES = {
  'default-api': {
    dist: 'dist',
    /* Parsed for the routers it mounts. NOT loaded: app.js opens the database,
       registers cron and calls listen(). */
    entries: ['app.js'],
    routerDirs: ['routers'],
    entryIsTheModule: false,
  },
  'tenant-api': {
    dist: 'dist',
    entries: ['app.js', 'server.js'],
    routerDirs: ['routers'],
    entryIsTheModule: false,
  },
  'crm-integration-api': {
    /* One esbuild bundle, no router directory at all. The bundle IS the module
       to load, and with the npm boundary stubbed its `listen` is a stub too.
       Its MODULE root is dist/src while the ORDER still names `src/index.js`
       under dist, so the two bases are not the same directory here. */
    dist: path.join('dist', 'src'),
    entries: ['index.js'],
    routerDirs: [],
    entryIsTheModule: true,
  },
  'socket-api': {
    /* A webpack bundle built with the `eval` devtool: every module of the
       service sits inside an eval() STRING. `node --check` parses the wrapper
       and never looks inside, so for this service the module-load gate is not
       a second opinion - it is the only one that can see the patched code. */
    dist: path.join('dist', 'src'),
    entries: ['index.js'],
    routerDirs: [],
    entryIsTheModule: true,
  },
  'esl-manager': {
    /* Not pm2 and not a dist: a minified webpack bundle at /opt/esl-manager/
       lib/index.js, started by systemd. The bundle IS the module to load, and
       its ESL and NATS clients are bare specifiers, so the npm boundary stubs
       them the same way it stubs sequelize for default-api. */
    dist: 'lib',
    orderDist: 'lib',
    entries: ['index.js'],
    routerDirs: [],
    entryIsTheModule: true,
  },
};
/* docs/deploy-order.json states a live file relative to the service's `dist`,
   whatever the module root underneath it is - except where the service has no
   dist at all, and then the shape says what the paths are relative to. */
const ORDER_DIST_DEFAULT = 'dist';

/* --------------------------------------------------------------------------
 * Arguments
 * ------------------------------------------------------------------------ */
const argv = process.argv.slice(2);
const flags = new Set(argv.filter((a) => a.startsWith('--')));
const positional = argv.filter((a) => !a.startsWith('--'));
const serviceArg = (() => {
  const at = argv.indexOf('--service');
  return at >= 0 ? argv[at + 1] : null;
})();
const SERVICE = serviceArg || 'default-api';
const CONTROL = flags.has('--control');
const FULLY_PATCHED = flags.has('--fully-patched');

if (!positional.length) {
  console.error('usage: node scripts/module-load-gate.cjs <replica-root> [--service <name>] [--control]');
  process.exit(2);
}
if (!SHAPES[SERVICE]) {
  console.error(`REFUSED: no shape for service "${SERVICE}". Known: ${Object.keys(SHAPES).join(', ')}`);
  process.exit(2);
}
const SHAPE = SHAPES[SERVICE];

/* The root may be given as the package directory or as its dist. */
const given = path.resolve(positional[0].replace(/[/]+$/, ''));
const GIVEN_DIST = (() => {
  const asPackage = path.join(given, SHAPE.dist);
  if (fs.existsSync(asPackage) && fs.statSync(asPackage).isDirectory()) return asPackage;
  if (fs.existsSync(given) && fs.statSync(given).isDirectory()) return given;
  return null;
})();
if (!GIVEN_DIST) {
  console.error(`REFUSED: ${given} holds no ${SHAPE.dist} and is not one. Nothing loaded.`);
  process.exit(2);
}
/* The package root is whatever holds the dist, because that is where the
   `"type": "commonjs"` marker has to sit. */
const GIVEN_PKG_ROOT = GIVEN_DIST.endsWith(SHAPE.dist)
  ? GIVEN_DIST.slice(0, -SHAPE.dist.length - 1)
  : path.dirname(GIVEN_DIST);

/* --control WRITES to the tree it loads, and that tree must therefore not be
   the one the caller gave. Everything below works on the copy instead, so the
   replica a deploy is about is never modified — it is copied whole, minus
   node_modules and .git, which are npm and git territory rather than the
   service's own compiled code. The copy is removed on exit, including on a
   failure, because the whole point of the control is that it fails. */
const controlCopyOf = (root) => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'mcm-module-load-control-'));
  fs.cpSync(root, scratch, {
    recursive: true,
    filter: (src) => !['node_modules', '.git'].includes(path.basename(src)),
  });
  process.on('exit', () => {
    try { fs.rmSync(scratch, { recursive: true, force: true }); } catch (error) { /* already gone */ }
  });
  return scratch;
};
const PKG_ROOT = CONTROL ? controlCopyOf(GIVEN_PKG_ROOT) : GIVEN_PKG_ROOT;
const DIST = CONTROL
  ? path.join(PKG_ROOT, path.relative(GIVEN_PKG_ROOT, GIVEN_DIST))
  : GIVEN_DIST;
const ORDER_BASE = path.join(PKG_ROOT, SHAPE.orderDist || ORDER_DIST_DEFAULT);

let pass = 0;
let fail = 0;
const failures = [];
const ok = (label) => { pass += 1; };
const bad = (label, detail) => {
  fail += 1;
  failures.push({ label, detail });
  console.log(`    FAIL  ${label}`);
  if (detail) console.log(`          ${String(detail).split('\n').slice(0, 4).join('\n          ')}`);
};

console.log('='.repeat(72));
console.log(`module-load gate — ${SERVICE}${CONTROL ? '   [CONTROL: a planted fault must fail]' : ''}`);
console.log(`replica: ${CONTROL ? GIVEN_DIST : DIST}`);
if (CONTROL) {
  console.log(`         copied to ${DIST} first - the replica above is NOT written to`);
}
console.log('='.repeat(72));

/* --------------------------------------------------------------------------
 * The live API is CommonJS; this repository is "type":"module". Without this
 * marker every dist file loaded from a replica inside the repo dies with
 * "exports is not defined", which reads as 500 product defects.
 * ------------------------------------------------------------------------ */
const marker = path.join(PKG_ROOT, 'package.json');
if (!fs.existsSync(marker)) {
  fs.writeFileSync(marker, `${JSON.stringify({ type: 'commonjs' }, null, 2)}\n`);
  console.log(`  wrote ${path.relative(DIST, marker)} ("type":"commonjs") so the replica behaves like the host`);
  /* And take it away again. prove-deploy-chains.sh asserts that no file is
     left behind after its rollbacks, and a marker this gate dropped would read
     as a package that failed to clean up after itself. */
  process.on('exit', () => {
    try { fs.unlinkSync(marker); } catch (error) { /* already gone */ }
  });
}

/* --------------------------------------------------------------------------
 * THE CONTROL. A gate that cannot fail is a gate nobody can trust, so the
 * planted fault is the SAME SHAPE as the one that took the API down: a `const
 * ... = require(...)` moved BELOW the line that reads it. It parses; only
 * loading it throws.
 * ------------------------------------------------------------------------ */
const REQUIRE_LINE = /^const ([A-Za-z0-9_$]+) = (?:__importDefault\()?require\(/;
let plantedFile = null;
if (CONTROL) {
  const candidates = SHAPE.routerDirs
    .map((d) => path.join(DIST, d))
    .filter((d) => fs.existsSync(d))
    .flatMap((d) => fs.readdirSync(d).filter((n) => n.endsWith('.js')).map((n) => path.join(d, n)));
  /* A shape with no router directory (crm-integration-api is one bundle) still
     has an entry, and the entry is what gets loaded. */
  for (const entry of SHAPE.entries) {
    const f = path.join(DIST, entry);
    if (fs.existsSync(f)) candidates.push(f);
  }
  const victim = candidates.find((f) => REQUIRE_LINE.test(
    fs.readFileSync(f, 'utf8').split('\n').find((l) => REQUIRE_LINE.test(l)) || ''));
  if (!victim && !SHAPE.entryIsTheModule) {
    console.error('  REFUSED: no module in this replica to plant the control in.');
    process.exit(2);
  }
  /* A webpack bundle has no such line to find: socket-api's modules are inside
     `eval("…")` STRINGS and esl-manager's whole service is minified onto one
     line, so both fall through the search above and the control exits 2 - a
     gate that cannot say no. They get the SAME fault in the same shape, at the
     top of the bundle: a binding read one line above its own declaration. */
  if (!victim && SHAPE.entryIsTheModule) {
    plantedFile = path.join(DIST, SHAPE.entries[0]);
    const body = fs.readFileSync(plantedFile, 'utf8');
    fs.writeFileSync(plantedFile,
      '__mcm_control_dep; /* MCM control: a top-level use above its own const */\n'
      + 'const __mcm_control_dep = require("path");\n' + body);
    console.log(`  planted a temporal dead zone in ${path.relative(DIST, plantedFile)}: `
      + '"__mcm_control_dep" is read one line above its own const');
    const bcheck = require('child_process').spawnSync('node', ['--check', plantedFile], { encoding: 'utf8' });
    console.log(`  node --check on the planted file: exit ${bcheck.status}  <- this is why node --check is not enough`);
  } else {
  plantedFile = victim;
  /* THE PLANT. The original version MOVED the require below every use, which is
     exactly what happened to campaignRoute.js. It is not deterministic across
     services: tenant-api's single router uses its requires only inside class
     methods that nothing calls at load, so the moved line threw nothing and the
     control passed a gate that had caught nothing. Reading the binding on the
     line ABOVE its own `const` is the same fault — a use before the
     initializer — and it throws in any module, in any service. */
  const lines = fs.readFileSync(victim, 'utf8').split('\n');
  const at = lines.findIndex((l) => REQUIRE_LINE.test(l));
  const name = lines[at].match(REQUIRE_LINE)[1];
  lines.splice(at, 0, `${name}; /* MCM control: a top-level use above its own require */`);
  fs.writeFileSync(victim, lines.join('\n'));
  console.log(`  planted a temporal dead zone in ${path.relative(DIST, victim)}: `
    + `"${name}" is read one line above its own require`);
  const check = require('child_process').spawnSync('node', ['--check', victim], { encoding: 'utf8' });
  console.log(`  node --check on the planted file: exit ${check.status}  <- this is why node --check is not enough`);
  }
}

/* --------------------------------------------------------------------------
 * THE SANDBOX. One `Module._load` override, and the boundary is the npm
 * package.
 * ------------------------------------------------------------------------ */
const BUILTIN = new Set(Module.builtinModules);
const stubbedSpecifiers = new Set();
const stubCache = new Map();

/* A permissive stand-in. Every property is another one, it is callable and
   constructible, and the few protocol symbols that would otherwise throw when
   something stringifies or iterates it answer sensibly. */
/* THE PROTOTYPE IS THE TRICK, and it is not decoration.
 *
 * Both compilers in this dist wrap an interop module rather than using it:
 * tsc's `__importDefault`/`__importStar` and esbuild's `__toESM`. esbuild's
 * builds `Object.create(Object.getPrototypeOf(mod))` and copies mod's OWN
 * property names onto it — a Proxy has no own names to copy, so
 * `import_express.default` came back `undefined` and `.Router()` threw a
 * TypeError that looked like a product defect and was an artefact of the
 * harness. Answering `getPrototypeOf` with another stub puts every name on the
 * PROTOTYPE CHAIN of whatever the helper builds, so the copy is unnecessary.
 * With `__esModule` true, tsc's two helpers hand the proxy straight back. */
const makeStub = (name, isPrototype = false) => {
  const children = new Map();
  let prototypeStub = null;
  const target = function mcmModuleLoadGateStub() {};
  const handler = {
    get(_t, prop) {
      if (prop === 'then') return undefined;                 // never thenable
      if (prop === '__esModule') return true;
      if (prop === Symbol.toPrimitive) return () => `[stub ${name}]`;
      if (prop === Symbol.toStringTag) return 'Object';
      if (prop === Symbol.iterator) return function* iterate() {};
      if (prop === Symbol.asyncIterator) return undefined;
      if (prop === 'prototype') return target.prototype;
      if (prop === 'name') return name;
      if (prop === 'default') return proxy;
      if (typeof prop === 'symbol') return undefined;
      if (!children.has(prop)) children.set(prop, makeStub(`${name}.${String(prop)}`));
      return children.get(prop);
    },
    set() { return true; },
    has() { return true; },
    apply() { return makeStub(`${name}()`); },
    construct() { return makeStub(`new ${name}`); },
    getPrototypeOf() {
      if (isPrototype) return Object.prototype;
      if (!prototypeStub) prototypeStub = makeStub(`${name}[proto]`, true);
      return prototypeStub;
    },
  };
  const proxy = new Proxy(target, handler);
  return proxy;
};

const stubFor = (request) => {
  if (!stubCache.has(request)) stubCache.set(request, makeStub(request));
  stubbedSpecifiers.add(request);
  return stubCache.get(request);
};

const realLoad = Module._load;
Module._load = function mcmGateLoad(request, parent, isMain) {
  if (BUILTIN.has(request) || request.startsWith('node:')) {
    return realLoad.call(this, request, parent, isMain);
  }
  /* A tsc `@/...` alias is not a package. Nothing in a deployed dist resolves
     it, and stubbing it would hide exactly the defect this gate is for. */
  if (request.startsWith('@/')) {
    return realLoad.call(this, request, parent, isMain);
  }
  const relative = request.startsWith('.') || path.isAbsolute(request);
  if (relative) {
    /* Inside the service's own bytes. Loaded for real, and an unresolvable one
       is a failure, never a stub. */
    return realLoad.call(this, request, parent, isMain);
  }
  /* A bare specifier. Prefer the real package when the host running this gate
     happens to have it; otherwise stub it at the boundary. */
  try {
    Module._resolveFilename(request, parent, false);
  } catch (error) {
    return stubFor(request);
  }
  return realLoad.call(this, request, parent, isMain);
};

/* --------------------------------------------------------------------------
 * 1 · what the entry mounts
 * ------------------------------------------------------------------------ */
const REQUIRE_RE = /require\(\s*["'](\.[^"']+)["']\s*\)/g;
const resolveInDist = (fromFile, spec) => {
  const base = path.resolve(path.dirname(fromFile), spec);
  for (const candidate of [base, `${base}.js`, path.join(base, 'index.js')]) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  return null;
};

const mounted = [];
const unresolvedFromEntry = [];
const outsideTheDist = [];
console.log('\n  1  the modules the entry file mounts');
for (const entry of SHAPE.entries) {
  const file = path.join(DIST, entry);
  if (!fs.existsSync(file)) {
    console.log(`     ${entry}: not in this replica`);
    continue;
  }
  if (SHAPE.entryIsTheModule) {
    mounted.push(file);
    console.log(`     ${entry}: a single bundle — the entry itself is the module to load`);
    continue;
  }
  const text = fs.readFileSync(file, 'utf8');
  let found = 0;
  for (const match of text.matchAll(REQUIRE_RE)) {
    const spec = match[1];
    const resolved = resolveInDist(file, spec);
    if (resolved) {
      if (!mounted.includes(resolved)) mounted.push(resolved);
      found += 1;
      continue;
    }
    /* A specifier that points OUT of the dist is a sibling asset of the
       package — default-api's app.js reads `../swagger-output.json`, which
       sits beside dist/ on 181 and is not a module this gate covers. It is
       reported so the gap is visible, not counted as a defect of the patch. */
    const target = path.resolve(path.dirname(file), spec);
    if (!target.startsWith(`${DIST}${path.sep}`)) outsideTheDist.push(`${entry} -> ${spec}`);
    else unresolvedFromEntry.push(`${entry} -> ${spec}`);
  }
  console.log(`     ${entry}: ${found} relative requires inside the dist, ${mounted.length} distinct modules so far`);
}
if (outsideTheDist.length) {
  console.log(`     outside the dist and so outside this gate: ${outsideTheDist.join(', ')}`);
}
if (unresolvedFromEntry.length) {
  bad('every relative require in the entry file resolves inside the replica',
    unresolvedFromEntry.join('\n'));
} else {
  ok('every relative require in the entry file resolves inside the replica');
  console.log('     PASS  every relative require in the entry file resolves inside the replica');
}
/* THE CONTROL for the resolver itself: a path nobody has must NOT resolve. */
const entryFile = path.join(DIST, SHAPE.entries[0]);
if (resolveInDist(entryFile, './routers/NoSuchRouterZZ') === null) {
  ok('CONTROL: a module that is not there does not resolve');
  console.log('     PASS  CONTROL: a module that is not there does not resolve');
} else {
  bad('CONTROL: a module that is not there does not resolve', 'the resolver answers for anything');
}

/* --------------------------------------------------------------------------
 * 2 · every other module under the router directories
 * ------------------------------------------------------------------------ */
const walk = (dir, out = []) => {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.name.endsWith('.js') && !/\.bak-/.test(entry.name)) out.push(full);
  }
  return out;
};
const routerFiles = SHAPE.routerDirs.flatMap((d) => walk(path.join(DIST, d)));
console.log(`\n  2  ${routerFiles.length} module(s) under ${SHAPE.routerDirs.join(', ') || '(no router directory)'}`);

/* --------------------------------------------------------------------------
 * 3 · every live file a package in the deploy ORDER writes, installs or reads
 * ------------------------------------------------------------------------ */
console.log('\n  3  the files the deploy ORDER says this release touches');
const orderFile = path.join(REPO, 'docs', 'deploy-order.json');
const fromOrder = [];
const argumentTargets = [];
if (!fs.existsSync(orderFile)) {
  bad('docs/deploy-order.json is readable', `${orderFile} is not on this disk`);
} else {
  const order = JSON.parse(fs.readFileSync(orderFile, 'utf8'));
  let packages = 0;
  for (const entry of order.packages) {
    if (entry.service !== SERVICE) continue;
    packages += 1;
    if (entry.target_is_an_argument) argumentTargets.push(entry.package);
    const paths = [
      ...(entry.ladder || []),
      ...Object.keys(entry.also_written || {}),
      ...Object.keys(entry.reads_only || {}),
    ];
    for (const rel of paths) {
      const full = path.join(ORDER_BASE, rel);
      if (!fromOrder.includes(full)) fromOrder.push(full);
    }
  }
  console.log(`     ${packages} package(s) for ${SERVICE}; ${fromOrder.length} distinct live file(s) named`);
  if (argumentTargets.length) {
    console.log(`     ${argumentTargets.length} package(s) name their target on the command line and cannot be`);
    console.log(`     derived: ${argumentTargets.join(', ')}. Their files are covered only if a`);
    console.log('     router or another package names them. Recorded, not hidden.');
  }
  /* A live file the ORDER names and the replica has not got is a file a
     package INSTALLS. On an unpatched tree that is correct and expected; on a
     tree the caller says is fully patched it means a package did not run. */
  const missing = fromOrder.filter((f) => !fs.existsSync(f));
  if (!missing.length) {
    ok('every file the ORDER names is in this replica');
    console.log('     PASS  every file the ORDER names is in this replica');
  } else if (FULLY_PATCHED) {
    bad('every file the ORDER names is in this FULLY PATCHED replica',
      missing.map((f) => path.relative(ORDER_BASE, f)).join('\n'));
  } else {
    console.log(`     ${missing.length} file(s) the ORDER names are not here yet, which is what a`);
    console.log('     package that INSTALLS a file looks like before it has run:');
    for (const f of missing) console.log(`       ${path.relative(ORDER_BASE, f)}`);
    console.log('     Pass --fully-patched to make their absence a failure.');
  }
}

/* --------------------------------------------------------------------------
 * 4 · LOAD THEM. This is the gate.
 * ------------------------------------------------------------------------ */
const toLoad = [];
const seen = new Set();
const push = (file, why) => {
  const key = path.resolve(file);
  if (seen.has(key) || !fs.existsSync(key)) return;
  seen.add(key);
  toLoad.push({ file: key, why });
};
for (const f of mounted) push(f, 'mounted by the entry file');
for (const f of routerFiles) push(f, 'a module under a router directory');
for (const f of fromOrder) push(f, 'named by the deploy ORDER');

console.log(`\n  4  loading ${toLoad.length} module(s) for real, with the npm boundary stubbed`);
const thrown = [];
for (const { file, why } of toLoad) {
  const rel = path.relative(DIST, file);
  try {
    delete require.cache[require.resolve(file)];
  } catch (error) { /* not cached yet */ }
  try {
    require(file);
    pass += 1;
  } catch (error) {
    fail += 1;
    const first = (error && error.stack ? error.stack : String(error)).split('\n').slice(0, 3).join('\n');
    thrown.push({ rel, why, message: error && error.message ? error.message : String(error) });
    console.log(`     THROWS  ${rel}   (${why})`);
    console.log(`             ${first.split('\n').join('\n             ')}`);
  }
}
console.log(`     loaded without throwing: ${toLoad.length - thrown.length} of ${toLoad.length}`);
if (thrown.length) {
  console.log('');
  console.log('     EVERY ONE OF THESE WOULD STOP THE SERVICE FROM STARTING.');
  for (const t of thrown) console.log(`       ${t.rel}: ${t.message}`);
}

const stubs = [...stubbedSpecifiers].sort();
console.log(`\n     npm packages stubbed at the boundary (${stubs.length}): ${stubs.join(', ') || 'none'}`);
if (!CONTROL && stubs.length === 0 && toLoad.length > 0) {
  console.log('     NOTE: nothing was stubbed, so every package resolved for real on this host.');
}

/* --------------------------------------------------------------------------
 * The verdict.
 * ------------------------------------------------------------------------ */
console.log('');
if (CONTROL) {
  console.log('='.repeat(72));
  if (thrown.length > 0) {
    console.log(`CONTROL PASSED: the planted dead zone in ${path.relative(DIST, plantedFile)} was caught.`);
    console.log('A gate that can fail is a gate whose green means something.');
    process.exit(0);
  }
  console.log('CONTROL FAILED: a planted temporal dead zone loaded without throwing.');
  console.log('This gate proves nothing until that is fixed.');
  process.exit(1);
}
console.log('='.repeat(72));
console.log(`module-load gate: ${pass} passed, ${fail} failed`);
if (fail === 0) {
  console.log('Every module the service loads on start-up loaded without throwing.');
  console.log('This is not a promise that the service is correct. It is a promise that');
  console.log('requiring these files does not throw, which is what `pm2 reload` does first.');
}
process.exit(fail === 0 ? 0 : 1);
