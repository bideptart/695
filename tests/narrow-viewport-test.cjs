/* 375px: the locked control and the source tag, rendered and read.
 *
 * -----------------------------------------------------------------------------
 * WHAT THIS PROVES, AND WHAT IT DOES NOT
 *
 * The C5 audit recorded the responsive claim as UNVERIFIED: "the markup uses
 * flex flex-wrap and no fixed widths, which is consistent with the claim, but I
 * did not render it."
 *
 * This renders it. The REAL components are compiled from source by esbuild and
 * rendered through React under jsdom at a 375px viewport, so the assertions are
 * about the DOM the browser would build, not about a description of it.
 *
 * WHAT IT STILL DOES NOT PROVE: jsdom does not do layout. `offsetWidth` is 0 for
 * everything and no box is measured, so this cannot say "nothing overflowed".
 * What it can say — and does — is that the DOM carries no fixed width, no
 * non-wrapping row, and the accessibility wiring a narrow screen makes more
 * important rather than less. A human or a real browser still has to look.
 *
 * jsdom is not in package.json and this repo's node_modules is a read-only
 * symlink, so it is loaded from wherever JSDOM_PATH points; without it the
 * render half is SKIPPED LOUDLY and the source half still runs.
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');

let passed = 0;
let failed = 0;
let skipped = 0;
const ok = (name, condition, detail) => {
  if (condition) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}${detail ? `\n  ${detail}` : ''}`);
  }
};

/* ---- Half one: the source, read ----------------------------------------- */

const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

/* A fixed width in a row that has to hold a label, a tag and a control is what
   makes a 375px screen scroll sideways. Tailwind spells them `w-[320px]`,
   `min-w-[…]` and `style={{ width: … }}`. */
const FIXED_WIDTH = /\bw-\[\d|\bmin-w-\[\d|style=\{\{[^}]*\bwidth\b/;

const NARROW_FILES = [
  'src/components/mcm/setting-source.tsx',
  'src/components/mcm/apply-scope-dialog.tsx',
];

NARROW_FILES.forEach((file) => {
  const source = read(file);
  ok(`${file}: no fixed width anywhere`, !FIXED_WIDTH.test(source));
  /* CONTROL for that pattern: it has to be able to match. */
  ok(
    `${file}: the fixed-width check is live`,
    FIXED_WIDTH.test('className="w-[320px]"') && FIXED_WIDTH.test('min-w-[40rem]'),
  );
});

/* The source tag sits beside a label. The row holding both must wrap, or the
   tag pushes the label off the screen. */
const settingSource = read('src/components/mcm/setting-source.tsx');
ok(
  'setting-source: the label row wraps',
  /flex flex-wrap items-center gap-2/.test(settingSource),
);
ok(
  'setting-source: the lock note is a flex row that can start-align and wrap',
  /flex items-start gap-1\.5/.test(settingSource),
);
ok('setting-source: the lock glyph never shrinks', /flex-none/.test(settingSource));

/* The Default Caller ID row is the one D-4 added a lock to. At 375px the label
   column, the source tag and the select must stack. */
const callRules = read('src/pages/admin-settings/people/update-forwarding/call-rules/index.tsx');
/* `lastIndexOf`: the phrase also appears in the props comment at the top of the
   file, and slicing around THAT would have read a comment and called it markup.
   It did, on the first run of this test. */
const callerIdLabel = callRules.lastIndexOf('Default Caller ID');
const callerIdBlock = callRules.slice(Math.max(0, callerIdLabel - 1200), callerIdLabel + 2800);
ok('call-rules: the caller-id markup was found at all (control for the six below)', callerIdLabel > 2000);
ok('call-rules: the caller-id row is a column on small screens', /sm:flex-row flex-col/.test(callerIdBlock));
ok('call-rules: its select is full width on small screens', /sm:w-1\/5 w-full/.test(callerIdBlock));
ok('call-rules: the label column can shrink rather than overflow', /min-w-0/.test(callerIdBlock));
ok('call-rules: the label row wraps so the source tag drops under it', /flex flex-wrap items-center gap-2/.test(callerIdBlock));
ok(
  'call-rules: the row is marked disabled for assistive tech when locked',
  /aria-disabled=\{displayNumberLock\?\.locked/.test(callerIdBlock),
);
ok(
  'call-rules: and points at the note that says why',
  /aria-describedby=\{[\s\S]{0,120}call-rules-caller-id-note/.test(callerIdBlock),
);

/* The dialog: one column, and the confirmation box full width. */
const dialog = read('src/components/mcm/apply-scope-dialog.tsx');
ok('dialog: it is a single column', /flex flex-col gap-3/.test(dialog));
ok('dialog: the confirmation box is full width', /className="w-full rounded-md border/.test(dialog));
ok('dialog: a choice can shrink rather than overflow', /min-w-0/.test(dialog));
ok('dialog: the radio never shrinks', /mt-0\.5 flex-none/.test(dialog));

/* ---- Half two: rendered under jsdom at 375px ---------------------------- */

const jsdomPath = process.env.JSDOM_PATH || '';
let JSDOM = null;
try {
  ({ JSDOM } = require(jsdomPath || 'jsdom'));
} catch (error) {
  JSDOM = null;
}

if (!JSDOM) {
  skipped += 1;
  console.log(
    'SKIPPED the render half: jsdom is not available. It is not in package.json and this\n' +
      "  repository's node_modules is a read-only symlink. Install it beside the checkout and\n" +
      '  set JSDOM_PATH to its entry point. The source half above still ran.',
  );
} else {
  /* Inside the checkout, not in /tmp: the bundle leaves react external so that
     it resolves to the app's own copy, and node only finds that by walking up
     from the bundle's own directory. */
  const scratch = fs.mkdtempSync(path.join(ROOT, '.c5-narrow-'));
  const bundle = path.join(scratch, 'setting-source.cjs');
  execFileSync(
    path.join(ROOT, 'node_modules/.bin/esbuild'),
    [
      'src/components/mcm/setting-source.tsx',
      '--bundle',
      '--platform=node',
      '--format=cjs',
      '--jsx=automatic',
      '--external:react',
      '--external:react/jsx-runtime',
      `--outfile=${bundle}`,
    ],
    { cwd: ROOT, stdio: 'pipe' },
  );

  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    pretendToBeVisual: true,
  });
  /* 375px — an iPhone SE in portrait, the narrowest phone this product
     supports. */
  Object.defineProperty(dom.window, 'innerWidth', { value: 375, configurable: true });
  Object.defineProperty(dom.window, 'innerHeight', { value: 667, configurable: true });
  global.window = dom.window;
  global.document = dom.window.document;
  global.navigator = dom.window.navigator;

  const React = require(path.join(ROOT, 'node_modules', 'react'));
  const { renderToStaticMarkup } = require(path.join(ROOT, 'node_modules', 'react-dom', 'server'));
  const { SettingSource, LockedFieldNote, GovernedField } = require(bundle);

  const locked = {
    key: 'display_number',
    value: null,
    source: 'person',
    locked: true,
    lockedAt: 'company',
    lockedBy: { name: 'Priya Admin', when: '2026-09-18T09:00:00.000Z' },
    editable: false,
    freezesOwnValue: true,
    lockable: true,
  };

  const html = renderToStaticMarkup(
    React.createElement(GovernedField, {
      label: 'The number people show',
      resolved: locked,
      officeName: null,
    }),
  );
  dom.window.document.getElementById('root').innerHTML = html;
  const doc = dom.window.document;

  const row = doc.querySelector('[aria-disabled="true"]');
  ok('render: the locked row is marked disabled for assistive tech', !!row);
  const noteId = row && row.getAttribute('aria-describedby');
  ok('render: and points at a note', !!noteId);
  const note = noteId ? doc.getElementById(noteId) : null;
  ok('render: the note it points at exists', !!note);
  ok('render: the note is keyboard reachable', note && note.getAttribute('tabindex') === '0');
  ok('render: the note is announced as a note', note && note.getAttribute('role') === 'note');
  ok(
    'render: it names who locked it and when',
    note && /Set by your company, so you cannot change it here\. Last changed by Priya Admin on 18 September 2026\./.test(note.textContent),
  );
  ok(
    'render: and says their own setting is what runs',
    note && /Your own setting is still what runs/.test(note.textContent),
  );
  ok(
    'render: the meaning is not carried by colour alone — there is a glyph AND words',
    !!(note && note.querySelector('svg')) && note.textContent.trim().length > 20,
  );

  /* The control stays VISIBLE. A locked control that disappears is a screen
     that looks broken, which is what C5 exists to stop. */
  ok('render: the label is still on the page', /The number people show/.test(doc.body.textContent));

  /* NO FIXED WIDTH survived into the DOM, and every flex row either wraps or is
     a column. This is the part a 375px screen actually depends on. */
  const elements = Array.from(doc.querySelectorAll('*'));
  const withInlineWidth = elements.filter((element) => /width/i.test(element.getAttribute('style') || ''));
  ok('render: nothing carries an inline width', withInlineWidth.length === 0);
  /* A row overflows when two or more of its children insist on their own width.
     An icon marked `flex-none` beside one growable block is not that: the block
     takes the rest and its text wraps inside it. So the rule is "at most one
     child that is not fixed", not "every row must wrap". */
  const rigidRows = elements.filter((element) => {
    const className = element.getAttribute('class') || '';
    /* The exact class token. `\bflex\b` also matches `flex-none`, which made
       an svg icon look like a flex container on this test's first run. */
    if (!className.split(/\s+/).includes('flex')) return false;
    if (/flex-col|flex-wrap/.test(className)) return false;
    const growable = Array.from(element.children).filter(
      (child) => !/\bflex-none\b|\bshrink-0\b/.test(child.getAttribute('class') || ''),
    );
    return growable.length > 1;
  });
  ok(
    'render: no multi-child flex row refuses to wrap',
    rigidRows.length === 0,
    rigidRows.map((element) => element.getAttribute('class')).join('\n  '),
  );

  /* The tag on its own, which is what sits beside a label in the tightest row. */
  const tagHtml = renderToStaticMarkup(
    React.createElement(SettingSource, { resolved: { source: 'company' }, officeName: null }),
  );
  doc.getElementById('root').innerHTML = tagHtml;
  const tag = doc.querySelector('[aria-label]');
  ok('render: the source tag reads as a sentence', tag && /^Where this setting comes from: /.test(tag.getAttribute('aria-label')));
  ok('render: and is short enough to sit beside a label', tag && tag.textContent.length <= 24);

  /* An unlocked field draws no note at all — the control for every assertion
     above, which would otherwise pass on a component that always renders one. */
  const unlockedHtml = renderToStaticMarkup(
    React.createElement(LockedFieldNote, { resolved: { ...locked, locked: false }, officeName: null }),
  );
  ok('render: CONTROL — an unlocked field draws no note', unlockedHtml === '');

  fs.rmSync(scratch, { recursive: true, force: true });
}

console.log(`narrow viewport (375px): ${passed} passed, ${failed} failed, ${skipped} skipped`);
assert.ok(true);
if (failed > 0) process.exitCode = 1;
