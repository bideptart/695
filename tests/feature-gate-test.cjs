#!/usr/bin/env node
/* MA-3-a: the Video menu row and the Video route must answer the same question.
 *
 * The row was gated on `features.plan_features.video.IS_SHOW` while the route
 * reads `companyFeatures.plan_features.video.IS_SHOW`. Those are different
 * objects for a non-administrator (hooks/rbac.tsx), so a non-admin whose role
 * tree granted `video.action.view` got a screen with no row to click.
 *
 * The fixtures below are the two populations that matter — an administrator and
 * a non-administrator — built to the exact shape `useCompanyFeatures` returns.
 * The row is driven through the real `adminSettingArr`, not through a copy of
 * its condition, because a test that re-implements the thing it checks passes
 * while the screen is broken.
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');

let passed = 0;
let failed = 0;
const check = (name, fn) => {
  try {
    fn();
    passed += 1;
  } catch (error) {
    failed += 1;
    console.error(`  FAIL  ${name}`);
    console.error(`        ${error.message}`);
  }
};

const bundle = (entry) => {
  /* Written inside the repository, not in os.tmpdir(): the bundle keeps react
     external and node resolves that from the requiring file's directory, so a
     bundle in /tmp cannot find react/jsx-runtime. */
  const out = path.join(ROOT, `.feature-gate-${path.basename(entry, path.extname(entry))}-${process.pid}.cjs`);
  execFileSync(
    path.join(ROOT, 'node_modules/.bin/esbuild'),
    [
      path.join(ROOT, entry),
      '--bundle',
      '--format=cjs',
      '--platform=node',
      '--jsx=automatic',
      '--loader:.css=empty',
      '--loader:.svg=empty',
      '--loader:.png=empty',
      '--loader:.jpg=empty',
      '--loader:.jpeg=empty',
      '--loader:.gif=empty',
      '--loader:.webp=empty',
      '--loader:.mp3=empty',
      '--loader:.json=json',
      '--inject:./tests/browser-globals-stub.js',
      '--define:import.meta.env={}',
      '--external:react',
      '--external:react-dom',
      '--external:react-router-dom',
      '--external:@tanstack/react-query',
      /* The longest matching alias wins, so the stub must be listed before the
         bare "@". route-prefetch maps every route to a dynamic import and would
         drag the whole application into a test about one menu row. */
      `--alias:@/router/route-prefetch=${path.join(ROOT, 'tests/pricing-stubs/route-prefetch.cjs')}`,
      `--alias:@=${path.join(ROOT, 'src')}`,
      `--outfile=${out}`,
      '--log-level=error',
    ],
    { cwd: ROOT },
  );
  const mod = require(out);
  fs.unlinkSync(out);
  return mod;
};

const gate = bundle('src/lib/feature-gate.ts');

/* ---- the two populations ------------------------------------------------- */
/* Shapes copied from hooks/rbac.tsx: `features` is the ROLE tree for a
   non-admin and the COMPANY plan for an admin; `companyFeatures` is always the
   company plan. */

const COMPANY_PLAN_WITH_VIDEO = {
  video: { IS_SHOW: true, action: { view: true, create: true } },
};

/* The role tree that produced the bug: the permission is granted, and IS_SHOW —
   a plan fact, not a role fact — is simply not in the role tree at all. */
const ROLE_TREE_VIEW_ONLY = {
  video: { action: { view: true } },
};

const ADMIN = {
  IS_ADMIN: true,
  features: { plan_features: COMPANY_PLAN_WITH_VIDEO },
  companyFeatures: { plan_features: COMPANY_PLAN_WITH_VIDEO },
};

const NON_ADMIN = {
  IS_ADMIN: false,
  features: { plan_features: ROLE_TREE_VIEW_ONLY },
  companyFeatures: { plan_features: COMPANY_PLAN_WITH_VIDEO },
};

const NON_ADMIN_NO_PERMISSION = {
  IS_ADMIN: false,
  features: { plan_features: { video: { action: {} } } },
  companyFeatures: { plan_features: COMPANY_PLAN_WITH_VIDEO },
};

const NON_ADMIN_PLAN_WITHOUT_VIDEO = {
  IS_ADMIN: false,
  features: { plan_features: ROLE_TREE_VIEW_ONLY },
  companyFeatures: { plan_features: { video: { IS_SHOW: false } } },
};

const VIDEO_GUARD = gate.ACCOUNT_SCREEN_GUARDS['/admin-settings/account/video'];

/* ---- 1. the gate itself -------------------------------------------------- */

check('1.1 admin with the plan and the permission is allowed', () => {
  assert.strictEqual(gate.checkFeatureGate(VIDEO_GUARD, ADMIN).allowed, true);
});
check('1.2 NON-ADMIN on a video plan with video.action.view is allowed', () => {
  /* This is the regression. Before the fix the ROW said no and the ROUTE said
     yes for exactly this person. */
  const outcome = gate.checkFeatureGate(VIDEO_GUARD, NON_ADMIN);
  assert.strictEqual(outcome.allowed, true, `refused by ${outcome.refusedBy}`);
});
check('1.3 non-admin without the permission is refused, and for that reason', () => {
  const outcome = gate.checkFeatureGate(VIDEO_GUARD, NON_ADMIN_NO_PERMISSION);
  assert.strictEqual(outcome.allowed, false);
  assert.strictEqual(outcome.refusedBy, 'permission');
  assert.strictEqual(outcome.key, 'video.action.view');
});
check('1.4 a company that never bought video refuses on the PLAN, not the permission', () => {
  const outcome = gate.checkFeatureGate(VIDEO_GUARD, NON_ADMIN_PLAN_WITHOUT_VIDEO);
  assert.strictEqual(outcome.allowed, false);
  assert.strictEqual(outcome.refusedBy, 'feature');
  assert.strictEqual(outcome.key, 'video.IS_SHOW');
});
check('1.5 the plan half is never answered from the role tree', () => {
  /* A role tree that happens to carry IS_SHOW must not buy the feature. */
  const sneaky = {
    IS_ADMIN: false,
    features: { plan_features: { video: { IS_SHOW: true, action: { view: true } } } },
    companyFeatures: { plan_features: { video: { IS_SHOW: false } } },
  };
  assert.strictEqual(gate.checkFeatureGate(VIDEO_GUARD, sneaky).allowed, false);
});
check('1.6 a missing key is not permission', () => {
  const empty = { IS_ADMIN: false, features: { plan_features: {} }, companyFeatures: { plan_features: {} } };
  assert.strictEqual(gate.checkFeatureGate(VIDEO_GUARD, empty).allowed, false);
});
check('1.7 a truthy-but-not-true value is not permission', () => {
  const stringy = {
    IS_ADMIN: false,
    features: { plan_features: { video: { action: { view: 'yes' } } } },
    companyFeatures: { plan_features: { video: { IS_SHOW: 'yes' } } },
  };
  assert.strictEqual(gate.checkFeatureGate(VIDEO_GUARD, stringy).allowed, false);
});
check('1.8 adminOnly refuses a non-admin before the plan is consulted', () => {
  const outcome = gate.checkFeatureGate({ adminOnly: true, feature: 'video.IS_SHOW' }, {
    IS_ADMIN: false,
    features: { plan_features: {} },
    companyFeatures: { plan_features: {} },
  });
  assert.strictEqual(outcome.refusedBy, 'adminOnly');
});
check('1.9 no guard allows', () => {
  assert.strictEqual(gate.checkFeatureGate(undefined, NON_ADMIN).allowed, true);
});

/* ---- 2. the ROW uses the gate, driven through the real menu builder ------ */

const sidebar = bundle('src/pages/admin-settings/sidebar/index.tsx');

const videoRow = (trees) => {
  const sections = sidebar.adminSettingArr(
    trees.features,
    trees.IS_ADMIN,
    false,
    trees.companyFeatures,
  );
  for (const section of sections) {
    for (const child of section?.children || []) {
      if (child?.path === '/admin-settings/account/video') return child;
    }
  }
  return null;
};

check('2.1 the Video row exists in the My Account section', () => {
  assert.ok(videoRow(ADMIN), 'no row with path /admin-settings/account/video');
});
check('2.2 an administrator sees the Video row', () => {
  assert.strictEqual(videoRow(ADMIN).visible, true);
});
check('2.3 THE REGRESSION: a non-admin the route admits also sees the row', () => {
  const row = videoRow(NON_ADMIN);
  assert.strictEqual(
    row.visible,
    true,
    'the route admits this person and the menu still hides the row — MA-3-a is back',
  );
});
check('2.4 the row and the gate agree for every fixture', () => {
  for (const [name, trees] of Object.entries({
    ADMIN,
    NON_ADMIN,
    NON_ADMIN_NO_PERMISSION,
    NON_ADMIN_PLAN_WITHOUT_VIDEO,
  })) {
    const row = videoRow(trees);
    const expected = gate.checkFeatureGate(VIDEO_GUARD, trees).allowed;
    assert.strictEqual(row.visible, expected, `${name}: row=${row.visible} gate=${expected}`);
  }
});
check('2.4b CONTROL the old gate really did hide this row', () => {
  /* The pre-fix menu read BOTH halves from `features`. Asked that way, the same
     non-admin is refused — which is the defect, pinned here so 2.3 is a real
     regression test and not a check that passes whatever the code does. */
  const asTheMenuUsedToAsk = {
    IS_ADMIN: false,
    features: NON_ADMIN.features,
    companyFeatures: NON_ADMIN.features,
  };
  assert.strictEqual(
    gate.checkFeatureGate(VIDEO_GUARD, asTheMenuUsedToAsk).allowed,
    false,
    'the old wiring would have allowed this too, so 2.3 proves nothing',
  );
  assert.strictEqual(gate.checkFeatureGate(VIDEO_GUARD, NON_ADMIN).allowed, true);
});
check('2.5 CONTROL the row can still be hidden', () => {
  /* If `visible` were hard-coded true this suite would pass while proving
     nothing. Something must actually turn it off. */
  assert.strictEqual(videoRow(NON_ADMIN_NO_PERMISSION).visible, false);
  assert.strictEqual(videoRow(NON_ADMIN_PLAN_WITHOUT_VIDEO).visible, false);
});

/* ---- 3. the ROUTE carries the same guard object -------------------------- */

check('3.1 the router guards /admin-settings/account/video with the shared guard', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/router/index.tsx'), 'utf8');
  const marker = "feature: 'video.IS_SHOW'";
  assert.ok(src.includes(marker), 'the video route no longer carries video.IS_SHOW');
  assert.ok(
    src.includes("permission: 'video.action.view'"),
    'the video route no longer carries video.action.view',
  );
  assert.strictEqual(VIDEO_GUARD.feature, 'video.IS_SHOW');
  assert.strictEqual(VIDEO_GUARD.permission, 'video.action.view');
});
check('3.2 ProtectedRoute delegates to the shared gate', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/router/protected-route.tsx'), 'utf8');
  assert.ok(/checkFeatureGate/.test(src), 'ProtectedRoute must call the shared gate');
  assert.ok(
    !/resolve\(companyFeatures\.plan_features/.test(src),
    'ProtectedRoute still has its own copy of the resolution',
  );
});
check('3.3 the sidebar no longer reads the plan gate off the role tree', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/pages/admin-settings/sidebar/index.tsx'), 'utf8');
  assert.ok(
    !/features\?\.plan_features\?\.video\?\.IS_SHOW/.test(src),
    'the sidebar still reads video.IS_SHOW from the role tree',
  );
});

console.log(`feature-gate: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
