#!/usr/bin/env node
/* Can a person actually OPEN the screen we built?
 *
 * C1's per-company role tree, its difference badge and the reserved-name
 * refusal were all built, all tested as libraries, and all mounted on
 * src/pages/admin-settings/roles/index.tsx - a module the router never
 * imported. The screen existed and nobody could reach it. A component test
 * cannot see that, because it renders the component itself.
 *
 * So this reads the router the way the browser does: it finds the module the
 * route at /admin-settings/roles actually mounts, walks that module's imports,
 * and requires the three C1 pieces to be inside that graph. Then it sweeps
 * every page module in src/pages and requires each one to be reachable from
 * the application's real entry points, against a named exception list.
 *
 * Three controls, because every assertion here is an absence:
 *   1. the crawler must find a module we know is reached (a walk that resolves
 *      nothing would call everything an orphan and "no new orphans" would be
 *      meaningless);
 *   2. the MUTANT - the same check run against the roles page with C1's import
 *      removed in memory - must FAIL;
 *   3. an exception cannot go stale: every KNOWN_ORPHANS entry must still be a
 *      real file and still be unreachable.
 *
 *     node tests/page-reachability-test.cjs
 */
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const src = path.join(root, 'src');
const rel = (file) => path.relative(root, file).split(path.sep).join('/');
const abs = (relative) => path.join(root, relative);

/* Page modules nobody can open today. Each needs a reason and an owner, and
   the test refuses an entry that has been fixed or deleted, so the list can
   only shrink. */
const KNOWN_ORPHANS = [
  // Two built company screens (811 and 632 lines) with no route and no menu
  // entry. The owner decided on 21 Sep they go back in the menu; that is the
  // company lane's item, not this one.
  'src/pages/admin-settings/company/company-away-dates.tsx',
  'src/pages/admin-settings/company/company-bulk-settings.tsx',
  // Superseded by people-screen.tsx and directory/people.tsx, both routed.
  'src/pages/admin-settings/people/legacy-list.tsx',
  // Pre-existing on the base branch, outside this programme.
  'src/pages/admin-settings/captain/coming-soon.tsx',
  'src/pages/admin-settings/captain/widget/dialogs/SaveWidgetDialog.tsx',
  'src/pages/dashboard/home/missed-calls-widget.tsx',
  'src/pages/dashboard/live-dashboard/index.tsx',
  'src/pages/performance/wallboard.tsx',
];

const EXTENSIONS = ['.tsx', '.ts', '.jsx', '.js'];
const SPECIFIER = /(?:from\s*|import\s*\(\s*|require\s*\(\s*)['"]([^'"]+)['"]/g;

const isFile = (candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile();

/* Only the two forms this codebase uses: the "@/" alias from tsconfig and
   relative paths. A bare package name is not our source. */
const resolveSpecifier = (specifier, importer) => {
  let base;
  if (specifier.startsWith('@/')) base = path.join(src, specifier.slice(2));
  else if (specifier.startsWith('.')) base = path.resolve(path.dirname(importer), specifier);
  else return null;
  for (const extension of EXTENSIONS) if (isFile(base + extension)) return base + extension;
  if (fs.existsSync(base) && fs.statSync(base).isDirectory()) {
    for (const extension of EXTENSIONS) {
      const indexFile = path.join(base, `index${extension}`);
      if (isFile(indexFile)) return indexFile;
    }
  }
  return isFile(base) ? base : null;
};

/* `overrides` lets the mutant run swap one file's text without touching disk. */
const reachableFrom = (entries, overrides = {}) => {
  const seen = new Set();
  const queue = entries.filter(isFile);
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    const override = overrides[rel(file)];
    let text;
    if (typeof override === 'string') text = override;
    else {
      try {
        text = fs.readFileSync(file, 'utf8');
      } catch {
        continue;
      }
    }
    for (const match of text.matchAll(SPECIFIER)) {
      const hit = resolveSpecifier(match[1], file);
      if (hit && !seen.has(hit)) queue.push(hit);
    }
  }
  return seen;
};

const failures = [];
const check = (condition, message) => {
  if (!condition) failures.push(message);
};

// ---------------------------------------------------------------- the router

const routerFile = path.join(src, 'router/index.tsx');
const routerText = fs.readFileSync(routerFile, 'utf8');

/* The module the browser loads when somebody opens /admin-settings/roles:
   find the route whose path is 'roles', read the component out of its element,
   then read that component's lazy import specifier. */
const routeModuleFor = (routePath) => {
  const at = routerText.indexOf(`path: '${routePath}'`);
  if (at < 0) return null;
  const window = routerText.slice(at, at + 600);
  const element = window.match(/element=\{<([A-Za-z0-9_]+)/);
  if (!element) return null;
  const lazyImport = routerText.match(
    new RegExp(`const\\s+${element[1]}\\s*=\\s*lazy\\(\\s*\\(\\)\\s*=>\\s*import\\(['"]([^'"]+)['"]\\)`),
  );
  if (!lazyImport) return null;
  return resolveSpecifier(lazyImport[1], routerFile);
};

const rolesModule = routeModuleFor('roles');
check(rolesModule !== null, "no module resolved for the route at path 'roles'");

if (rolesModule) {
  const fromRolesRoute = reachableFrom([rolesModule]);

  // CONTROL 1: the walk resolves something real, so its absences mean something.
  check(
    fromRolesRoute.has(abs('src/pages/admin-settings/roles/add-new-role/index.tsx')),
    'control failed: the crawler did not reach the add/edit role form from the roles route',
  );

  for (const required of [
    'src/pages/admin-settings/roles/company-role-tree-panel.tsx',
    'src/pages/admin-settings/roles/role-difference-badge.tsx',
    'src/lib/reserved-role-names.ts',
  ]) {
    check(
      fromRolesRoute.has(abs(required)),
      `${required} is not reachable from the module the router mounts at /admin-settings/roles (${rel(rolesModule)})`,
    );
  }

  // CONTROL 2: the mutant. Strip C1's import from the mounted page in memory;
  // the same assertion must now fail, or it was never testing anything.
  const mountedText = fs.readFileSync(rolesModule, 'utf8');
  const mutantText = mountedText
    .split('\n')
    .filter((line) => !/company-role-tree-panel/.test(line))
    .join('\n');
  check(
    mutantText !== mountedText,
    'mutant control could not be built: no company-role-tree-panel import found in the mounted roles page',
  );
  const mutantReach = reachableFrom([rolesModule], { [rel(rolesModule)]: mutantText });
  check(
    !mutantReach.has(abs('src/pages/admin-settings/roles/company-role-tree-panel.tsx')),
    'mutant control failed: the panel is still reachable with its import removed, so this test cannot fail',
  );
}

// ------------------------------------------------- no orphan page modules

const entryPoints = ['router/index.tsx', 'main.tsx', 'App.tsx']
  .map((name) => path.join(src, name))
  .filter(isFile);
check(entryPoints.length > 0, 'no application entry point found under src/');

const reached = reachableFrom(entryPoints);

const pageModules = [];
(function sweep(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) sweep(full);
    else if (entry.name.endsWith('.tsx')) pageModules.push(full);
  }
})(path.join(src, 'pages'));

check(pageModules.length > 100, `only ${pageModules.length} page modules swept - the sweep is not finding src/pages`);

const orphans = pageModules.filter((file) => !reached.has(file)).map(rel).sort();
const allowed = new Set(KNOWN_ORPHANS);

for (const orphan of orphans) {
  check(
    allowed.has(orphan),
    `${orphan} is a page module no route can reach. Mount it, delete it, or add it to KNOWN_ORPHANS with a reason.`,
  );
}

// CONTROL 3: an exception that no longer describes reality is a lie in a list.
for (const known of KNOWN_ORPHANS) {
  if (!isFile(abs(known))) {
    failures.push(`KNOWN_ORPHANS names ${known}, which does not exist. Remove the entry.`);
  } else if (!orphans.includes(known)) {
    failures.push(`KNOWN_ORPHANS names ${known}, which IS reachable now. Remove the entry.`);
  }
}

if (failures.length) {
  for (const failure of failures) console.error(`FAIL  ${failure}`);
  process.exitCode = 1;
} else {
  console.log(
    `Page reachability: /admin-settings/roles mounts ${rel(rolesModule)} with C1's tree, badge and reserved-name refusal; ` +
      `${pageModules.length} page modules swept, ${orphans.length} unreachable and all named.`,
  );
}
