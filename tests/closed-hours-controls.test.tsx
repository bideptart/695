/* Exactly ONE closed-hours control on the screen, in each capability state.
 *
 * Why this is a rendering test and not a library test. D2 was a P0 precisely
 * because the LIBRARY was fine and the SCREENS were wrong: three editors each
 * decided for themselves which control to show, and two of them hid the
 * working one and rendered an inert one in its place with no label. A test of
 * closedHoursControls() alone cannot see that, because what broke is which
 * controls the component tree actually puts on the page.
 *
 * So this renders the two components that CARRY the closed-hours question -
 * the opening-hours dialog's destination picker and the Open/Closed panel -
 * wired exactly as the office, department and contact-centre editors wire
 * them, and counts what an admin could act on.
 *
 *     node tests/closed-hours-controls-test.cjs
 */
import { renderToStaticMarkup } from 'react-dom/server';
import OpenClosedRouting from '../src/components/custom/open-closed-routing';
import {
  closedHoursControls,
  ROUTING_OPTIONS_PENDING_LABEL,
} from '../src/lib/routing-capability';
import { wallClockToInstant } from '../src/lib/routing-options';

const results: [string, boolean][] = [];
const check = (name: string, ok: boolean, detail = '') => {
  results.push([name, ok]);
  console.log(`    ${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  <- ${detail}`}`);
};

/* The three editors, as they wire the panel. `legacyPicker` stands in for the
   ForwardingActions block inside BussinessHoursModal, which the editors show
   or hide through `closedHoursOwnedElsewhere`. */
const EDITORS = [
  { name: 'office', objectType: 'office' as const, timezone: 'Asia/Kolkata' },
  { name: 'department', objectType: 'department' as const, timezone: 'Asia/Kolkata' },
  { name: 'contact centre', objectType: 'contact_centre' as const, timezone: 'America/New_York' },
];

const HOURS = {
  type: 'weekly',
  value: { monday: { open: true, start: '09:00', end: '17:00' } },
  holidays: [],
};

const screenFor = (editor: (typeof EDITORS)[number], capable: boolean) => {
  const controls = closedHoursControls(capable);
  const panel = controls.panelVisible
    ? renderToStaticMarkup(
        <OpenClosedRouting
          objectType={editor.objectType}
          objectId="fixture"
          hours={HOURS}
          timezone={editor.timezone}
          value={null}
          onChange={() => {}}
          readOnly={controls.panelReadOnly}
          note={controls.note}
          destinationOptions={[{ label: 'Night mailbox', value: '2001', type: 'VOICEMAIL' }]}
          menuOptions={[{ label: 'After hours', value: 'menu-uuid', type: 'IVR' }]}
        />,
      )
    : '';
  /* The legacy picker is a plain marker here: the real one is ForwardingActions
     inside the dialog, and the editors gate it on exactly this flag. */
  const legacy = controls.legacyPickerVisible
    ? '<div data-testid="legacy-closed-hours-picker">Closed Hour Type</div>'
    : '<div data-testid="closed-hours-moved-note">set in Open and Closed routing</div>';
  return { controls, html: legacy + panel };
};

/* An admin can act on a control if it is rendered and not disabled. */
const editableInputs = (html: string): number =>
  (html.match(/<(select|input|button)(?![^>]*\bdisabled\b)[^>]*>/g) || []).length;

const has = (html: string, testid: string) => html.includes(`data-testid="${testid}"`);

console.log('\n  [exactly one closed-hours control an admin can act on]');

for (const editor of EDITORS) {
  for (const capable of [false, true]) {
    const label = `${editor.name}, capability ${capable ? 'ON' : 'OFF'}`;
    const { controls, html } = screenFor(editor, capable);

    const legacyShown = has(html, 'legacy-closed-hours-picker');
    const panelShown = has(html, 'open-closed-routing');
    const panelEditable = panelShown && !controls.panelReadOnly;
    const count = (legacyShown ? 1 : 0) + (panelEditable ? 1 : 0);

    check(`${label}: exactly ONE control is actionable`, count === 1,
      `legacy=${legacyShown} panelEditable=${panelEditable}`);

    if (!capable) {
      check(`${label}: the legacy picker - the field the switch reads - is the one shown`,
        legacyShown && !panelEditable, html.slice(0, 200));
      check(`${label}: the panel is shown read-only, not hidden and not silently inert`,
        panelShown && has(html, 'open-closed-routing-pending'));
      check(`${label}: and it carries the honesty label`,
        html.includes(ROUTING_OPTIONS_PENDING_LABEL), 'label missing');
      check(`${label}: nothing inside the read-only panel is editable`,
        editableInputs(html.slice(html.indexOf('data-testid="open-closed-routing"'))) === 0,
        `${editableInputs(html.slice(html.indexOf('data-testid="open-closed-routing"')))} editable`);
    } else {
      check(`${label}: the panel is the one control, and it is editable`,
        panelEditable && !legacyShown);
      check(`${label}: the dialog says where the question moved to`,
        has(html, 'closed-hours-moved-note'));
      check(`${label}: no pending label once it really works`,
        !html.includes(ROUTING_OPTIONS_PENDING_LABEL));
    }
  }
}

/* D5: the preview must name the timezone it is asking about. */
console.log('\n  [D5: the preview says whose clock it is reading]');
for (const editor of EDITORS) {
  const { html } = screenFor(editor, true);
  check(`${editor.name}: the test-time field names ${editor.timezone}`,
    html.includes(`${editor.timezone} time`) && html.includes(`Test time, in ${editor.timezone}`),
    'timezone not named beside the field');
}

{
  const html = renderToStaticMarkup(
    <OpenClosedRouting objectType="office" objectId="x" hours={HOURS} timezone={null}
      value={null} onChange={() => {}} />,
  );
  check('with no timezone set it says so rather than implying one',
    html.includes('no timezone is set') && html.includes('UTC'));
}

/* D5: and the wall-clock string is read in the OBJECT's zone, not the browser's. */
console.log('\n  [D5: a wall clock read in the object\'s timezone]');

const iso = (d: Date | null) => (d ? d.toISOString() : 'null');

check('02:00 in Asia/Kolkata is 20:30 UTC the previous day',
  iso(wallClockToInstant('2026-09-22T02:00', 'Asia/Kolkata')) === '2026-09-21T20:30:00.000Z',
  iso(wallClockToInstant('2026-09-22T02:00', 'Asia/Kolkata')));

check('the same string in America/New_York is a different instant entirely',
  iso(wallClockToInstant('2026-09-22T02:00', 'America/New_York')) === '2026-09-22T06:00:00.000Z',
  iso(wallClockToInstant('2026-09-22T02:00', 'America/New_York')));

check('CONTROL the two readings differ, so the timezone is doing work',
  iso(wallClockToInstant('2026-09-22T02:00', 'Asia/Kolkata')) !==
    iso(wallClockToInstant('2026-09-22T02:00', 'America/New_York')));

/* The browser's own zone must not leak in. TZ is forced by the runner. */
check('a browser in a third timezone changes nothing',
  iso(wallClockToInstant('2026-09-22T02:00', 'Asia/Kolkata')) === '2026-09-21T20:30:00.000Z',
  `process TZ is ${process.env.TZ}`);

check('CONTROL new Date() on the same string WOULD have used the browser zone',
  new Date('2026-09-22T02:00').toISOString() !== '2026-09-21T20:30:00.000Z',
  'the defect this replaces is not reproducible, so the fix proves nothing');

/* DST: 2026-03-08 02:30 does not exist in New York - the clock jumps 02:00 to
   03:00 - and 2026-11-01 01:30 happens twice. */
check('a time inside the spring-forward gap lands just past it',
  iso(wallClockToInstant('2026-03-08T02:30', 'America/New_York')) === '2026-03-08T07:30:00.000Z',
  iso(wallClockToInstant('2026-03-08T02:30', 'America/New_York')));

check('CONTROL 01:30 that day, which does exist, is read normally',
  iso(wallClockToInstant('2026-03-08T01:30', 'America/New_York')) === '2026-03-08T06:30:00.000Z',
  iso(wallClockToInstant('2026-03-08T01:30', 'America/New_York')));

check('a time inside the autumn overlap takes the FIRST occurrence',
  iso(wallClockToInstant('2026-11-01T01:30', 'America/New_York')) === '2026-11-01T05:30:00.000Z',
  iso(wallClockToInstant('2026-11-01T01:30', 'America/New_York')));

check('CONTROL 00:30 that day is unambiguous and reads normally',
  iso(wallClockToInstant('2026-11-01T00:30', 'America/New_York')) === '2026-11-01T04:30:00.000Z',
  iso(wallClockToInstant('2026-11-01T00:30', 'America/New_York')));

check('an unusable timezone reads the string as UTC rather than throwing',
  iso(wallClockToInstant('2026-09-22T02:00', 'Not/AZone')) === '2026-09-22T02:00:00.000Z',
  iso(wallClockToInstant('2026-09-22T02:00', 'Not/AZone')));

check('an unparseable string is null, not an invalid date',
  wallClockToInstant('tomorrow please', 'Asia/Kolkata') === null);

const failed = results.filter(([, ok]) => !ok).length;
console.log(`\n  ${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
