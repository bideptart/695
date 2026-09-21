/* Exactly ONE closed-hours control on the screen, in each capability state.
 *
 * N1. The version of this file that the re-audit found rendered a hand-written
 * <div> where the legacy picker belongs and a local array of three object
 * literals where the three editors belong. It passed 42/42 with the queue
 * editor put back into the exact D2 P0 shape - legacy picker hidden, panel
 * read-only, so an admin had NO working closed-hours control at all.
 *
 * So this renders the real thing. The real office, department and contact-centre
 * editors, with react-query, react-hook-form and the router they actually use,
 * in both capability states, driven by seeding the real capability catalogue.
 * The legacy picker is the real ForwardingActions block inside the real
 * opening-hours dialog - reached, for the queue and the department, through the
 * prop the real editor passes, which is recorded rather than re-derived.
 *
 * The office opens its dialog from a click, which a static render cannot make,
 * so the office's dialog is rendered separately and its call site is pinned
 * against the source instead. Every editor is pinned that way as well, which is
 * the check that fails under the re-audit's MUT-A.
 *
 *     node tests/closed-hours-controls-test.cjs
 */
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { ReactElement } from 'react';

import OfficePolicy from '@/pages/admin-settings/company/office-policy';
import AddCallQueue from '@/pages/admin-settings/phone-systems/call-queue/add-edit-call-queue';
import NewDepartment from '@/pages/admin-settings/phone-systems/departments/new-department';
import { DEPARTMENT_TAB_CONSTANT } from '@/pages/admin-settings/phone-systems/departments/new-department/consts';
import OpenClosedRouting from '@/components/custom/open-closed-routing';
import { OPERATIONAL_HOURS } from '@/components/common-settings/constants';
import { HoursDialog, seen, clearSeen } from '../tests/closed-hours-stubs/common-settings-recorder';
import { OFFICE_POLICY_CATALOG_QUERY_KEY } from '@/lib/site-policy-api';
import { COMPANY_DEFAULTS_QUERY_KEY } from '@/lib/company-defaults';
import {
  closedHoursControls,
  legacyActionFromRouting,
  legacyClosedSentence,
  ROUTING_OPTIONS_PENDING_LABEL,
} from '@/lib/routing-capability';
import { wallClockToInstant } from '@/lib/routing-options';

const results: [string, boolean][] = [];
const check = (name: string, ok: boolean, detail = '') => {
  results.push([name, ok]);
  console.log(`    ${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  <- ${detail}`}`);
};

/* ---------------------------------------------------------------- rendering */

/* The server's own contract catalogue, in the shape readRoutingOptionsCapability
   reads, so the capability under test travels the real path: catalogue -> hook
   -> closedHoursControls -> the editor. */
const catalog = (capable: boolean) => ({
  registry_version: 4,
  office_sections: [
    {
      section: 'operational_hours',
      capabilities: { routing_options: capable },
      allowed_root_keys: capable
        ? ['type', 'value', 'holidays', 'regional', 'closed_hour_action', 'routing_options']
        : ['type', 'value', 'holidays', 'regional', 'closed_hour_action'],
    },
  ],
});

const SITE_ROWS = {
  data: { data: { result: { rows: [{ uuid: 'site-1', name: 'Head office', timezone: 'Asia/Kolkata' }] } } },
};
const IVR_ROWS = {
  data: { data: { result: { rows: [{ uuid: 'menu-1', name: 'After hours', extension: '8001' }] } } },
};

/* A fresh client per render: a cache shared between cases would let one case's
   answer stand in for another's. A server render is one synchronous pass, so
   anything a screen fetches has to be in the cache already. */
const draw = (element: ReactElement, capable: boolean, path = '/'): string => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity, staleTime: Infinity } },
  });
  client.setQueryData(OFFICE_POLICY_CATALOG_QUERY_KEY as any, catalog(capable));
  client.setQueryData(COMPANY_DEFAULTS_QUERY_KEY as any, { settings: {} });
  client.setQueryData(['officePolicies', 'site-1'], {} as any);
  client.setQueryData(['siteList'], SITE_ROWS as any);
  client.setQueryData(['getIVRList', undefined], IVR_ROWS as any);
  client.setQueryData(['useGetSite'], SITE_ROWS as any);
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[path]}>
      <QueryClientProvider client={client}>
        <Routes>
          <Route path="/company/offices/:locationId" element={element} />
          <Route path="*" element={element} />
        </Routes>
      </QueryClientProvider>
    </MemoryRouter>,
  );
};

/* The office's opening-hours dialog is opened by a click, which a static render
   cannot make. This is the same real dialog the queue and the department reach
   through their own editors, handed the same expression the office hands it. */
const OfficeHoursDialog = ({ capable }: { capable: boolean }) => (
  <HoursDialog closedHoursOwnedElsewhere={!closedHoursControls(capable).legacyPickerVisible} />
);

/* The runner spawns this from the repository root. */
const source = (relative: string) => readFileSync(`${process.cwd()}/${relative}`, 'utf8');

/* The real panel, with the props every editor gives it and nothing else. */
const OpenClosedRoutingUnderTest = ({ value, readOnly, timezone = 'Asia/Kolkata' }: any) => (
  <OpenClosedRouting
    objectType="contact_centre"
    objectId="fixture"
    hours={OPERATIONAL_HOURS}
    timezone={timezone}
    value={value}
    onChange={() => {}}
    readOnly={readOnly}
    operatorOptions={[{ label: 'Alice', value: '701' }, { label: 'Bob', value: '702' }]}
    destinationOptions={[{ label: 'Night mailbox', value: '2001', type: 'VOICEMAIL' }]}
    menuOptions={[{ label: 'After hours', value: 'menu-1', type: 'IVR' }]}
  />
);

const EDITORS = [
  {
    name: 'office',
    file: 'src/pages/admin-settings/company/office-policy.tsx',
    path: '/company/offices/site-1',
    element: () => <OfficePolicy />,
    /* The office hands the prop straight to the dialog, behind its own open
       state, so its dialog is rendered on its own. */
    dialogInEditor: false,
  },
  {
    name: 'department',
    file: 'src/pages/admin-settings/phone-systems/departments/new-department/index.tsx',
    path: '/',
    element: () => (
      <NewDepartment
        rowData={null}
        setDrawerState={() => {}}
        initialStep={DEPARTMENT_TAB_CONSTANT.SETTING_PERMISSIONS}
      />
    ),
    dialogInEditor: true,
  },
  {
    name: 'contact centre',
    file: 'src/pages/admin-settings/phone-systems/call-queue/add-edit-call-queue/index.tsx',
    path: '/',
    element: () => (
      <AddCallQueue
        drawerState
        queueDetails={{ _id: 'q-1' }}
        setDrawerState={() => {}}
        tabSlug="settings"
      />
    ),
    dialogInEditor: true,
  },
];

/* ------------------------------------------------------------- DOM counting */

/* The markup of one element and everything inside it, found by its test id and
   closed by counting divs. React never self-closes a div, so this is exact. */
const region = (html: string, testid: string): string => {
  const at = html.indexOf(`data-testid="${testid}"`);
  if (at < 0) return '';
  const start = html.lastIndexOf('<', at);
  let depth = 0;
  let cursor = start;
  while (cursor < html.length) {
    const open = html.indexOf('<div', cursor);
    const close = html.indexOf('</div>', cursor);
    if (close < 0) return html.slice(start);
    if (open >= 0 && open < close) {
      depth += 1;
      cursor = open + 4;
    } else {
      depth -= 1;
      cursor = close + 6;
      if (depth === 0) return html.slice(start, cursor);
    }
  }
  return html.slice(start);
};

/* An admin can act on a control if it is rendered and not disabled. */
const editableInputs = (html: string): number =>
  (html.match(/<(select|input|button|textarea)(?![^>]*\bdisabled\b)[^>]*>/g) || []).length;

const has = (html: string, testid: string) => html.includes(`data-testid="${testid}"`);

/* --------------------------- the three real editors, in both states -------- */

console.log('\n  [the real editors: exactly ONE closed-hours control an admin can act on]');

for (const editor of EDITORS) {
  for (const capable of [false, true]) {
    const label = `${editor.name}, capability ${capable ? 'ON' : 'OFF'}`;
    const controls = closedHoursControls(capable);
    clearSeen();

    const editorHtml = draw(editor.element(), capable, editor.path);
    const dialogHtml = editor.dialogInEditor
      ? editorHtml
      : draw(<OfficeHoursDialog capable={capable} />, capable);

    check(`${label}: the real editor renders the Open and Closed panel`,
      has(editorHtml, 'open-closed-routing'), `editor html is ${editorHtml.length} chars`);

    const panel = region(editorHtml, 'open-closed-routing');
    const panelEditable = panel.includes('data-readonly="no"') && editableInputs(panel) > 0;

    const legacyShown = has(dialogHtml, 'legacy-closed-hours-picker');
    const legacyEditable =
      legacyShown && editableInputs(region(dialogHtml, 'legacy-closed-hours-picker')) > 0;

    check(`${label}: exactly ONE control is actionable`,
      (legacyEditable ? 1 : 0) + (panelEditable ? 1 : 0) === 1,
      `legacyEditable=${legacyEditable} panelEditable=${panelEditable}`);

    if (!capable) {
      check(`${label}: the one shown is the legacy picker - the field the switch reads`,
        legacyEditable && !panelEditable,
        `legacy inputs=${editableInputs(region(dialogHtml, 'legacy-closed-hours-picker'))}`);
      check(`${label}: the panel is shown read-only, not hidden and not silently inert`,
        panel.includes('data-readonly="yes"') && has(editorHtml, 'open-closed-routing-pending'));
      check(`${label}: and it carries the honesty label`,
        editorHtml.includes(ROUTING_OPTIONS_PENDING_LABEL), 'label missing');
      check(`${label}: nothing inside the read-only panel is editable`,
        editableInputs(panel) === 0, `${editableInputs(panel)} editable`);
      check(`${label}: the dialog does NOT say the question moved`,
        !has(dialogHtml, 'closed-hours-moved-note'));
    } else {
      check(`${label}: the panel is the one control, and it is editable`,
        panelEditable && !legacyEditable, `panel inputs=${editableInputs(panel)}`);
      check(`${label}: the legacy picker is gone and the dialog says where it went`,
        !legacyShown && has(dialogHtml, 'closed-hours-moved-note'));
      check(`${label}: no pending label once it really works`,
        !editorHtml.includes(ROUTING_OPTIONS_PENDING_LABEL));
    }

    /* The link between the two halves, read off the real editor rather than
       re-derived: the prop it hands the component that carries the dialog. */
    if (editor.dialogInEditor) {
      const passed = seen.map((props) => props.closedHoursOwnedElsewhere);
      check(`${label}: the editor passes closedHoursOwnedElsewhere=${!controls.legacyPickerVisible}`,
        passed.length > 0 && passed.every((value) => value === !controls.legacyPickerVisible),
        `passed ${JSON.stringify(passed)}`);
    }
  }
}

/* ------------------------------------------- the call sites, against source */

/* MUT-A, the re-audit's reproduction, is a change at one of these call sites.
   A static render cannot open a dialog, so this is what makes a hard-coded
   `{true}` - or `{false}` - fail rather than pass unseen. */
console.log('\n  [every editor asks the shared rule, and none answers for itself]');

for (const editor of EDITORS) {
  const text = source(editor.file);
  const owned = text.match(/closedHoursOwnedElsewhere=\{[^}]*\}/g) || [];
  check(`${editor.name}: closedHoursOwnedElsewhere comes from the rule, not a literal`,
    owned.length === 1 && owned[0] === 'closedHoursOwnedElsewhere={!closedHours.legacyPickerVisible}',
    `found ${JSON.stringify(owned)}`);
  check(`${editor.name}: the panel is gated on closedHours.panelVisible`,
    text.includes('closedHours.panelVisible ?'));
  check(`${editor.name}: the panel's read-only state comes from the rule`,
    text.includes('readOnly={closedHours.panelReadOnly}') &&
      text.includes('note={closedHours.note}'));
  check(`${editor.name}: routing_options is only written when the rule allows it`,
    text.includes('closedHours.writesRoutingOptions'));
  check(`${editor.name}: the legacy field is written from the rule too`,
    text.includes('closedHours.writesLegacyAction'));
}

/* CONTROL: the assertions above are not vacuous - the same search over a file
   that has nothing to do with closed hours finds nothing. */
check('CONTROL the call-site search finds nothing in an unrelated editor',
  (source('src/components/custom/open-closed-routing.tsx').match(/closedHoursOwnedElsewhere=\{/g) || []).length === 0);

/* ------------------------------------------------------- the save payload */

console.log('\n  [what a save carries, in each state]');

const CLOSED_ONE = {
  open: null,
  closed: {
    first_action: 'RING_OPERATORS',
    menu: null,
    operators: [],
    ring_strategy: 'ring_all',
    fallback: { type: 'VOICEMAIL', value: '2001', label: 'Night mailbox' },
  },
  holidays_follow: 'closed',
};
const STORED_LEGACY = {
  enabled: true, type: 'EXTENSION', value: '3640', label: 'Reception',
  type_label: 'Reception', value_label: 'Reception', personal: true,
};

{
  const off = closedHoursControls(false);
  check('capability OFF: a save may not carry routing_options at all',
    off.writesRoutingOptions === false,
    'so the payload is main\'s - no routing_options key is added to it');
  check('capability OFF: the legacy field is still the one that is written',
    off.writesLegacyAction === true);

  const on = closedHoursControls(true);
  check('capability ON: a save carries routing_options AND the legacy field',
    on.writesRoutingOptions === true && on.writesLegacyAction === true);

  const legacy = legacyActionFromRouting(CLOSED_ONE, STORED_LEGACY) as any;
  check('capability ON: the dual-write points the legacy field at the same destination',
    legacy.type === 'VOICEMAIL' && legacy.value === '2001' && legacy.enabled === true,
    JSON.stringify(legacy));
  check('capability ON: and it keeps personal, which all 8 live enabled queues carry',
    legacy.personal === true, JSON.stringify(legacy));
}

/* N2: the panel says what callers get until the switch reads the new field. */
console.log('\n  [N2: the panel says what the older field still does]');

{
  const several = {
    closed: {
      first_action: 'RING_OPERATORS',
      operators: ['701', '702'],
      fallback: { type: 'HANGUP', value: 'HANGUP', label: 'Hangup' },
    },
  };
  const html = draw(<OpenClosedRoutingUnderTest value={several as any} readOnly={false} />, true);
  check('a closed half with no single equivalent says so on the panel',
    has(html, 'open-closed-routing-legacy-fallback') &&
      html.includes('Until the next release, closed-hours calls go to'),
    'the admin is not told the older field disagrees');
  check('and it names the destination the dual-write really wrote',
    html.includes('extension 701'), legacyClosedSentence(several) || 'no sentence');

  const readOnlyHtml = draw(<OpenClosedRoutingUnderTest value={several as any} readOnly />, true);
  check('CONTROL while the panel is a preview the legacy picker is authoritative, so it is not said twice',
    !has(readOnlyHtml, 'open-closed-routing-legacy-fallback'));

  const nothing = draw(<OpenClosedRoutingUnderTest value={null} readOnly={false} />, true);
  check('CONTROL nothing configured says nothing at all',
    !has(nothing, 'open-closed-routing-legacy-fallback'));
}

/* D5: the preview must name the timezone it is asking about. */
console.log('\n  [D5: the preview says whose clock it is reading]');

for (const editor of EDITORS) {
  const html = draw(editor.element(), true, editor.path);
  const zone = editor.name === 'office' ? 'Asia/Kolkata' : 'UTC';
  check(`${editor.name}: the test-time field names the clock it reads`,
    html.includes(`Test time, in ${zone}`),
    'timezone not named beside the field');
}

{
  const html = draw(<OpenClosedRoutingUnderTest value={null} readOnly={false} timezone={null} />, true);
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
