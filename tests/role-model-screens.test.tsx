/* The C1/C3/C6/PE-5 controls, RENDERED — not just their models.
 *
 * Every library under these screens already has a test. This is the layer those
 * tests cannot see: what an administrator actually reads, and whether a control
 * they can click does anything.
 *
 * TWO RUNS, ONE FILE. The runner renders all of it twice — once with the server
 * half absent (today) and once with it present — because "read-only, and says
 * so" and "saves for real" are two different claims. A check that only ever ran
 * in one state would let the other rot.
 *
 * Run through tests/role-model-screens-test.cjs, never directly.
 */

import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { FormProvider, useForm } from 'react-hook-form';
import { type ReactElement } from 'react';

import MembershipRolePicker from '@/components/custom/membership-role-picker';
import MembershipRoleCell from '@/components/custom/membership-role-cell';
import OfficeScopePicker from '@/components/custom/office-scope-picker';
import RoleTreeEditor from '@/components/custom/role-tree-editor';
import SupervisorDutySwitch from '@/components/custom/supervisor-duty-switch';
import SupervisorDutyCard from '@/pages/admin-settings/phone-systems/call-queue/add-edit-call-queue/queue-settings/supervisor-duty-card';
import OfficeScopeCard from '@/pages/admin-settings/roles/admin-scope/office-scope-card';
import CompanyRoleTreePanel from '@/pages/admin-settings/roles/company-role-tree-panel';
import { MONITORING_LEAVES } from '@/pages/admin-settings/roles/company-role-tree-panel';
import { ALL_OFFICES, type PersonAxes } from '@/lib/account-role-model';
import { UNAVAILABLE_LABEL } from '@/lib/role-model-capability';
import * as API from '@/services/api';

const PRESENT = process.env.ROLE_MODEL_PRESENT === '1';
const STATE = PRESENT ? 'server PRESENT' : 'server ABSENT';

let checks = 0;
const failures: string[] = [];

const check = (label: string, pass: boolean, detail = '') => {
  checks += 1;
  if (!pass) failures.push(`${STATE} · ${label}${detail ? `\n    ${detail}` : ''}`);
};

const has = (label: string, html: string, needle: string) =>
  check(label, html.includes(needle), `not found: ${JSON.stringify(needle)}`);

const lacks = (label: string, html: string, needle: string) =>
  check(label, !html.includes(needle), `unexpectedly found: ${JSON.stringify(needle)}`);

/* A fresh client per render: a retry or a cache shared between cases would let
   one case's answer stand in for another's.
   A server render is one synchronous pass, so anything a screen fetches has to
   already be in the cache or the test only ever sees its loading state. */
const draw = (element: ReactElement, seed?: [unknown[], unknown][]): string => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity, staleTime: Infinity } },
  });
  (seed ?? []).forEach(([key, value]) => client.setQueryData(key as any, value));
  /* A router, because a screen that points at where a role is really changed
     does it with a real link rather than a sentence nobody can follow. */
  return renderToStaticMarkup(
    <MemoryRouter>
      <QueryClientProvider client={client}>{element}</QueryClientProvider>
    </MemoryRouter>,
  );
};

/** A person uuid of the shape the membership endpoint insists on. */
const PERSON = '44444444-4444-4444-8444-444444444444';

/* What tests/role-model-stubs/api.cjs answers userRolesList with: the shared
   PREDEFINED row, and this company's own copy with two leaves turned off. */
const ROLE_LIST_KEY = ['rolesList', 'companyRoleTree'];
const ROLE_LIST_RESPONSE = { data: { data: { result: { rows: API.userRolesRows } } } };

/** A react-hook-form context with a members list already in it. */
const InForm = ({ values, children }: { values: any; children: ReactElement }) => {
  const form = useForm({ defaultValues: values });
  return <FormProvider {...form}>{children}</FormProvider>;
};

const OFFICES = [
  { uuid: '11111111-1111-4111-8111-111111111111', name: 'Delhi', people: 12 },
  { uuid: '22222222-2222-4222-8222-222222222222', name: 'Mumbai', people: 4 },
];

const OWNER: PersonAxes = {
  uuid: 'owner',
  is_account_owner: true,
  is_admin: true,
  admin_office_ids: ALL_OFFICES,
  memberships: [],
};

const DELHI_ONLY: PersonAxes = {
  uuid: 'delhi-admin',
  is_account_owner: false,
  is_admin: true,
  admin_office_ids: [OFFICES[0].uuid],
  memberships: [],
};

/* ================================================================== */
/* §1  C6 · Supervisor is a contact-centre word                        */
/* ================================================================== */

const dept = draw(
  <MembershipRolePicker groupType="department" value={null} onChange={() => {}} personName="Asha" />,
);
const centre = draw(
  <MembershipRolePicker groupType="contact_centre" value={null} onChange={() => {}} personName="Asha" />,
);

lacks('1.1  no Supervisor option on a department', dept, '>Supervisor<');
lacks('1.2  ... and no supervisor value either', dept, 'value="supervisor"');
has('1.3  CONTROL Supervisor IS offered on a contact centre', centre, '>Supervisor<');
has('1.4  CONTROL ... with the value the model uses', centre, 'value="supervisor"');
has('1.5  a department says why the word is missing', dept, 'contact centre');
has('1.6  both offer Admin', dept, '>Admin<');
has('1.7  both offer Operator', dept, '>Operator<');
has('1.8  ... and "no role" is a real choice, not a blank', dept, 'No role');
has('1.9  the picker has an accessible name', dept, 'aria-label="Role for Asha in this group"');

/* ================================================================== */
/* §2  C1 · the role picker inside a member row, in BOTH states        */
/* ================================================================== */

const MEMBER = { value: '1001', label: 'Asha Rao', user_uuid: PERSON };

/* The server reads a contact centre by a 24-hex ObjectId and a department by a
   uuid, so the test uses the real shapes — a wrong one must be refused by the
   screen before it ever becomes a 422. */
const QUEUE_ID = '65f0a1b2c3d4e5f60718293a';
const DEPT_ID = '33333333-3333-4333-8333-333333333333';

const inCentre = (props: any) =>
  draw(
    <InForm values={{ members: [MEMBER] }}>
      <MembershipRoleCell
        groupType="contact_centre"
        groupId={QUEUE_ID}
        memberValue="1001"
        userUuid={PERSON}
        personName="Asha Rao"
        {...props}
      />
    </InForm>,
  );

const cellOn = inCentre({});
const cellOff = draw(
  <InForm values={{ members: [] }}>
    <MembershipRoleCell
      groupType="contact_centre"
      groupId={QUEUE_ID}
      memberValue="1001"
      userUuid={PERSON}
      personName="Asha Rao"
    />
  </InForm>,
);
const roomCell = inCentre({ isRoom: true, personName: 'Reception' });
/* A group that has not been saved yet, and a group whose id is the wrong shape
   for its type — the two things the server answers with a 422. */
const unsavedCell = inCentre({ groupId: '' });
const wrongShapeCell = inCentre({ groupId: DEPT_ID });

if (PRESENT) {
  lacks('2.1  a member on a saved contact centre can be given a role', cellOn, 'disabled=""');
  lacks('2.2  ... and no "after the next release" label', cellOn, UNAVAILABLE_LABEL);
  has('2.3  somebody NOT on the list is told to add them first', cellOff, 'Put them in this contact centre first.');
  has('2.4  ... and the control is dead until they are', cellOff, 'disabled=""');
  has('2.5  an unsaved contact centre says to save it first', unsavedCell, 'Save this contact centre first');
  has('2.6  ... and the control is dead', unsavedCell, 'disabled=""');
  /* A uuid is a department's id, not a contact centre's. The screen refuses it
     rather than letting the server answer 422 after a round trip. */
  has('2.7  a uuid passed off as a contact centre is refused here', wrongShapeCell, 'Save this contact centre first');
  has('2.8  ... and that control is dead too', wrongShapeCell, 'disabled=""');
} else {
  has('2.9  the picker is dead while the server cannot store this', cellOn, 'disabled=""');
  has('2.10 ... and says exactly why', cellOn, UNAVAILABLE_LABEL);
  has('2.11 ... naming the thing that is missing', cellOn, 'does not store a role on a contact centre membership yet');
}

/* A room rings with the team and runs nothing. The server enforces this as of
   8ddf2122 — member_type 'room' is refused anything but operator or none — so
   the screen and the server now agree rather than the screen guarding alone. */
lacks('2.12 a room cannot be an admin', roomCell, '>Admin<');
lacks('2.13 a room cannot be a supervisor', roomCell, '>Supervisor<');
has('2.14 CONTROL a room CAN be an operator', roomCell, '>Operator<');
has('2.15 CONTROL ... and "no role" is still a choice', roomCell, 'No role');
has('2.16 CONTROL a person in the same contact centre CAN be an admin', cellOn, '>Admin<');

if (PRESENT) {
  has('2.17 the room note says the server refuses more', roomCell, 'The server refuses anything more.');
  lacks('2.18 ... and no longer claims the screen guards it alone', roomCell, 'can only answer calls');
}

/* ================================================================== */
/* §3  C3 · the office picker                                          */
/* ================================================================== */

const noOffices = draw(
  <OfficeScopePicker isAdmin onIsAdminChange={() => {}} value={[]} onChange={() => {}} offices={OFFICES} />,
);
const allOffices = draw(
  <OfficeScopePicker isAdmin onIsAdminChange={() => {}} value={ALL_OFFICES} onChange={() => {}} offices={OFFICES} />,
);
const everyTicked = draw(
  <OfficeScopePicker
    isAdmin
    onIsAdminChange={() => {}}
    value={OFFICES.map((o) => o.uuid)}
    onChange={() => {}}
    offices={OFFICES}
    peopleWithNoOffice={3}
  />,
);
const notAdmin = draw(
  <OfficeScopePicker isAdmin={false} onIsAdminChange={() => {}} value={[]} onChange={() => {}} offices={OFFICES} />,
);

has('3.1  an empty list says it covers nobody', noOffices, 'This covers nobody.');
has('3.2  ... loudly, as an alert', noOffices, 'role="alert"');
lacks('3.3  CONTROL "All offices" does NOT say it covers nobody', allOffices, 'This covers nobody.');
lacks('3.4  CONTROL a ticked list does not either', everyTicked, 'This covers nobody.');
has('3.5  "All offices" is an offered choice, not an inference', noOffices, 'All offices');
has('3.6  ... and says it covers offices opened later', noOffices, 'every office you open later');
has('3.7  ticking every office is NOT the same as all offices', everyTicked, 'That is not the same as');
has('3.8  people with no office are counted', everyTicked, '3 people have no office set');
lacks('3.9  CONTROL that warning is absent when nobody is unplaced', noOffices, 'have no office set');
has('3.10 a non-admin reaches nobody, and is told so', notAdmin, 'nobody else');
lacks('3.11 CONTROL a non-admin is not shown an office list', notAdmin, 'Which offices?');
has('3.12 the office list is there for an admin', noOffices, 'Delhi');

/* The admin flag as a grant: offered when the caller may change it, shown as a
   fact when it comes from the role. */
const flagOffered = draw(
  <OfficeScopePicker isAdmin onIsAdminChange={() => {}} value={[]} onChange={() => {}} offices={OFFICES} />,
);
const flagShown = draw(
  <OfficeScopePicker
    isAdmin
    onIsAdminChange={() => {}}
    value={[]}
    onChange={() => {}}
    offices={OFFICES}
    adminFlagReadOnly
    adminFlagNote="Set by their role."
  />,
);

has('3.13 CONTROL the flag can be a tick box', flagOffered, 'type="checkbox" checked=""');
has('3.14 ... and reads as an offer', flagOffered, 'This person administers other people');
lacks('3.15 a read-only flag is NOT a tick box', flagShown, 'type="checkbox" checked=""');
has('3.16 ... it is a statement', flagShown, 'This person administers other people.');
has('3.17 ... saying where it comes from', flagShown, 'Set by their role.');

/* ================================================================== */
/* §4  C3 · the office CARD, in both states                            */
/* ================================================================== */

const PEOPLE = [
  { uuid: 'p1', name: 'Asha Rao', isAdmin: true, roleLabel: 'Location admin', scope: [] as string[] },
  { uuid: 'p2', name: 'Bala Singh', isAdmin: true, roleLabel: 'Group admin', scope: ALL_OFFICES as any },
  /* Not an administrator. A scope narrows an administrator, so there is
     nothing here to narrow — and this screen may not make them one. */
  { uuid: 'p3', name: 'Chandra Iyer', isAdmin: false, roleLabel: 'Supervisor', scope: [] as string[] },
];

const cardAsOwner = draw(
  <OfficeScopeCard people={PEOPLE} offices={OFFICES} peopleWithNoOffice={1} me={OWNER} loading={false} />,
);
const cardAsDelhi = draw(
  <OfficeScopeCard people={PEOPLE} offices={OFFICES} peopleWithNoOffice={1} me={DELHI_ONLY} loading={false} />,
);
/* Only administrators, so "nothing is disabled" means what it says — on the
   full list the non-administrator's row is correctly dead. */
const cardAdminsOnly = draw(
  <OfficeScopeCard
    people={PEOPLE.filter((p) => p.isAdmin)}
    offices={OFFICES}
    peopleWithNoOffice={1}
    me={OWNER}
    loading={false}
  />,
);
const cardLoading = draw(
  <OfficeScopeCard people={[]} offices={[]} peopleWithNoOffice={0} me={OWNER} loading />,
);
const cardEmpty = draw(
  <OfficeScopeCard people={[]} offices={OFFICES} peopleWithNoOffice={0} me={OWNER} loading={false} />,
);
const cardFailed = draw(
  <OfficeScopeCard people={[]} offices={[]} peopleWithNoOffice={0} me={OWNER} loading={false} error onRetry={() => {}} />,
);

has('4.1  loading says so', cardLoading, 'Reading the people and the offices');
has('4.2  a failure offers a retry', cardFailed, 'Try again');
has('4.3  ... and says what failed', cardFailed, 'That did not load');
has('4.4  an empty list explains itself', cardEmpty, 'Nobody administers anybody yet');
has('4.5  a covers-nobody scope is described as such', cardAsOwner, 'Covers nobody');
has('4.6  CONTROL an ALL scope is described as every office', cardAsOwner, 'Every office, now and in future.');

/* THE GRANT LINE. Being an administrator comes from the role, so this card
   reads the flag and never offers it. */
has('4.7  a non-administrator is named as one, with their role',
  cardAsOwner, 'Not an administrator — their role is Supervisor');
has('4.8  ... and says an office list would narrow nothing', cardAsOwner, 'would narrow nothing');
lacks('4.9  the card never offers the admin tick box',
  cardAsOwner, 'This person administers other people</label>');

if (PRESENT) {
  lacks('4.10 the owner may change an administrator\'s scope', cardAdminsOnly, 'disabled=""');
  has('4.10b CONTROL a non-administrator\'s row stays dead', cardAsOwner, 'disabled=""');
  has('4.11 an admin over one office may NOT grant company-wide reach',
    cardAsDelhi, 'You cannot give somebody a role you do not hold yourself.');
  has('4.12 ... and that button is dead', cardAsDelhi, 'disabled=""');
} else {
  has('4.13 nothing on the card can be changed yet', cardAsOwner, 'disabled=""');
  has('4.14 ... and it wears the label', cardAsOwner, UNAVAILABLE_LABEL);
  has('4.15 ... and says what the live server does instead', cardAsOwner, 'does not store or read it yet');
}

/* ================================================================== */
/* §5  C1 · the role tree editor                                       */
/* ================================================================== */

const ROWS = [
  {
    company_uuid: 'PREDEFINED',
    name: 'AGENT',
    permission: { plan_features: { monitoring: { access: { ALL_CALLS: true }, action: { listen: true } } } },
  },
  {
    company_uuid: 'CO-A',
    name: 'AGENT',
    permission: { plan_features: { monitoring: { access: { ALL_CALLS: false }, action: { listen: false } } } },
  },
];

const tracking = draw(
  <RoleTreeEditor
    companyUuid="CO-B"
    roleName="AGENT"
    rows={ROWS}
    leaves={MONITORING_LEAVES}
    onSave={() => {}}
    onReset={() => {}}
  />,
);
const ownCopy = draw(
  <RoleTreeEditor
    companyUuid="CO-A"
    roleName="AGENT"
    rows={ROWS}
    leaves={MONITORING_LEAVES}
    onSave={() => {}}
    onReset={() => {}}
    enforced
  />,
);
const locked = draw(
  <RoleTreeEditor
    companyUuid="CO-A"
    roleName="AGENT"
    rows={ROWS}
    leaves={MONITORING_LEAVES}
    onSave={() => {}}
    onReset={() => {}}
    readOnly
  />,
);

has('5.1  a company with no copy is told it is using the standard one', tracking, 'Using the standard definition');
has('5.2  a company with its own copy is told so', ownCopy, 'own copy');
has('5.3  ... with a count of what differs', ownCopy, 'changes from the default');
lacks('5.4  CONTROL a company tracking the default has no difference badge', tracking, 'changes from the default');
has('5.5  reset is offered on a copy', ownCopy, 'Reset to the standard definition');
lacks('5.6  CONTROL reset is not offered while tracking the default', tracking, 'Reset to the standard definition');
lacks('5.7  CONTROL reset is not offered when the editor is read-only', locked, 'Reset to the standard definition');
has('5.8  a read-only editor disables its boxes', locked, 'disabled=""');
has('5.9  the leaves are the monitoring grants C1 measured', tracking, 'Listen to a live call');
has('5.10 ... described in plain words', tracking, 'Neither person on the call is told.');
/* The rename box validated a name and saved nothing. It must not be mounted. */
lacks('5.11 the dead rename box is not mounted', ownCopy, 'Rename this role');
has('5.12 an unenforced editor says the server still reads one definition', tracking, 'Takes effect after the next release');
lacks('5.13 CONTROL an enforced editor drops that line', ownCopy, 'Takes effect after the next release');

/* ================================================================== */
/* §6  C1 · the /roles panel, in both states                           */
/* ================================================================== */

const panel = draw(<CompanyRoleTreePanel roleName="AGENT" onClose={() => {}} />, [
  [ROLE_LIST_KEY, ROLE_LIST_RESPONSE],
]);

has('6.1  the panel names the role', panel, 'AGENT');
has('6.2  the leaves are drawn, not a loader', panel, 'Listen to a live call');
has('6.3  the company has its own copy, and is told so', panel, 'own copy');
has('6.4  ... with a count of what differs from the standard one', panel, 'changes from the default');
/* The stub company copy turns ALL_CALLS and listen off and leaves hangup on,
   so a reader that counted nothing, or everything, would fail here. */
has('6.5  the count is the two leaves that really differ', panel, '2 changes from the default');

if (PRESENT) {
  lacks('6.6  the boxes can be ticked', panel, UNAVAILABLE_LABEL);
  has('6.7  ... and reset is offered', panel, 'Reset to default');
} else {
  has('6.8  the boxes cannot be ticked, and it says why', panel, UNAVAILABLE_LABEL);
  has('6.9  ... naming what the live server does instead', panel, 'still shares one');
  lacks('6.10 ... and reset is not offered on a control that cannot act', panel, 'Reset to default');
}

/* The account-owner line is shown only to an account owner. The runner sets
   ROLE_MODEL_OWNER, and the stub turns it into the stored role string. */
const asOwner = process.env.ROLE_MODEL_OWNER === '1';
check(
  `6.11 the account-owner note is shown to ${asOwner ? 'an owner' : 'a non-owner'}`,
  panel.includes('Making somebody an account owner') === asOwner,
  `owner=${asOwner}, shown=${panel.includes('Making somebody an account owner')}`,
);

/* ================================================================== */
/* §7  PE-5 · the supervisor duty switch                               */
/* ================================================================== */

const switchOff = draw(<SupervisorDutySwitch queueSettings={{}} onChange={() => {}} />);
const switchOn = draw(
  <SupervisorDutySwitch queueSettings={{ supervisors_may_change_duty: true }} onChange={() => {}} enforced />,
);
const dutyCard = draw(
  <InForm values={{ supervisors_may_change_duty: false }}>
    <SupervisorDutyCard queueUuid={QUEUE_ID} />
  </InForm>,
);
const dutyUnsaved = draw(
  <InForm values={{ supervisors_may_change_duty: false }}>
    <SupervisorDutyCard queueUuid="" />
  </InForm>,
);

lacks('7.1  absent settings means OFF, not on', switchOff, 'checked=""');
has('7.2  ... and says off is how it starts', switchOff, 'which is how it starts');
has('7.3  CONTROL an explicit true IS on', switchOn, 'checked=""');
has('7.4  the field name is the one the server decides with', switchOff, 'name="supervisors_may_change_duty"');
has('7.5  the card starts the switch off', dutyCard, 'name="supervisors_may_change_duty"');
lacks('7.6  ... unchecked', dutyCard, 'checked=""');

if (PRESENT) {
  lacks('7.7  a saved contact centre can be switched', dutyCard, UNAVAILABLE_LABEL);
  lacks('7.8  ... and its control is live', dutyCard, 'disabled=""');
  has('7.9  an unsaved one says to save it first', dutyUnsaved, 'Save this contact centre first');
  has('7.10 ... and its control is dead', dutyUnsaved, 'disabled=""');
} else {
  has('7.11 the card cannot be switched on, and says why', dutyCard, UNAVAILABLE_LABEL);
  has('7.12 ... naming what the live duty guard really does', dutyCard, 'anybody in the company');
  has('7.13 ... and the control is dead', dutyCard, 'disabled=""');
}

/* ================================================================== */

if (failures.length) {
  console.error(`\n${failures.length} of ${checks} checks FAILED (${STATE}):\n`);
  failures.forEach((line) => console.error(`  ✗ ${line}`));
  process.exit(1);
}

console.log(`role-model screens (${STATE}): ${checks} checks passed`);
