/* "Role rules" — the prototype's drawer, told with what is true today.
 *
 * The prototype's version describes its own seven roles, a contact centre
 * admin, legal hold and a history that records refusals. None of that is this
 * product. The tabs here keep the prototype's shape and fill it from the code:
 * the built-in roles' REAL trees, the one dependency rule the editor has, and
 * the server facts in lib/server-enforcement-truth.ts. The meetings table is
 * the owner's target model and says so.
 */
import { useState } from 'react';
import { Shield } from 'lucide-react';
import {
  ADMIN_SCOPE_RECORDED_NOTE,
  ENFORCEMENT_READ_ON,
  PERMISSIONS_ARE_CHECKED_NOTE,
  permissionAreaRows,
} from '@/lib/server-enforcement-truth';
import { ROLE_NAMES } from './role-names';
import { PrlDrawer, isOwnerRow, isSystemRow, parentKeyOf, reachOfKey, roleName, type RolesData } from './roles-shared';

type Tab = 'roles' | 'how' | 'server' | 'meet';

/* [group heading, label, tree path]. Only rows whose path is in the
   company's plan tree are drawn. */
const CAPABILITY_ROWS: [string, string, string][] = [
  ['People', 'See people', 'account_setting.access.USER.action.view'],
  ['', 'Add people', 'account_setting.access.USER.action.add'],
  ['', 'Edit people', 'account_setting.access.USER.action.edit'],
  ['', 'Remove people', 'account_setting.access.USER.action.delete'],
  ['Company', 'Add and change locations', 'account_setting.access.SITE.action.edit'],
  ['Numbers', 'Buy numbers', 'virtual_numbers.action.buy'],
  ['', 'Assign numbers and forwarding', 'virtual_numbers.action.assign_number'],
  ['', 'Release numbers', 'virtual_numbers.action.release'],
  ['Phone system', 'Change menus, queues and groups', 'phone_system_action.action.edit'],
  ['Contact centre', 'Build and run campaigns', 'campaign.action.add'],
  ['', 'Listen in on a live call', 'monitoring_features.action.listen'],
  ['', 'Barge in', 'monitoring_features.action.barge'],
  ['Recordings', 'Listen to call recordings', 'reports.action.call_recording_listen'],
  ['Reports', 'Call reports', 'reports.action.call'],
  ['Meetings', 'Create meetings', 'video.action.create'],
  ['Billing', 'See billing and invoices', 'billing.action.view'],
  ['', 'Change the plan', 'billing.action.change_plan'],
  ['', 'Cancel the plan', 'billing.action.cancel_plan'],
  ['Everyday', 'Send chat messages', 'chat.action.add'],
  ['', 'Send SMS', 'messages.action.send_message'],
];

/* The owner's meetings table (MCM Testing sheet), as written. A target model. */
const MEET: [string, string[][]][] = [
  ['1. Meeting access', [['View all meetings', 'Yes', 'No', 'No'], ['View team meetings', 'Yes', 'Authorized team', 'No'], ['View assigned meetings', 'Yes', 'Yes', 'Yes'], ['Upcoming meetings', 'Yes', 'Team', 'Assigned'], ['Ongoing meetings', 'Yes', 'Team', 'Assigned'], ['Invited meetings', 'Yes', 'Yes', 'Yes'], ['Past meetings', 'Yes', 'Team', 'Assigned'], ['View recordings', 'Yes - All', 'Yes - Team', 'Yes - Authorized']]],
  ['2. Meeting management', [['Create meeting', 'Yes', 'Yes - Team', 'No'], ['Edit meeting', 'Yes', 'Yes - Authorized', 'No'], ['Cancel meeting', 'Yes', 'Yes - Authorized', 'No'], ['Delete meeting', 'Yes', 'Authorized only', 'No'], ['Join meeting', 'Yes', 'Yes', 'Yes'], ['Leave meeting', 'Yes', 'Yes', 'Yes'], ['End meeting for everyone', 'Yes', 'Authorized only', 'No'], ['Invite participants', 'Yes', 'Yes', 'No']]],
  ['3. Participant management', [['Remove participants', 'Yes', 'Authorized', 'No'], ['Mute participants', 'Yes', 'Authorized', 'No'], ['Stop participant video', 'Yes', 'Authorized', 'No'], ['Pin participants', 'Yes', 'Yes', 'Yes'], ['Manage participants', 'Yes', 'Authorized', 'No'], ['Manage participant permissions', 'Yes', 'Authorized', 'No'], ['View participant details', 'Yes', 'Yes', 'Where permitted']]],
  ['4. Personal meeting controls', [['Microphone, camera, device choice', 'Yes', 'Yes', 'Yes'], ['Screen sharing', 'Yes', 'Yes', 'Yes'], ['Chat, Q&A, reactions, raise hand', 'Yes', 'Yes', 'Yes'], ['Captions, hide own tile, video quality', 'Yes', 'Yes', 'Yes'], ['Background & effects', 'Yes', 'Yes', 'Yes']]],
  ['5. Host & moderation controls', [['Restrict screen sharing / only host can share', 'Yes', 'Authorized', 'No'], ['Recording', 'Yes', 'Yes', 'No'], ['Transcription', 'Yes', 'Yes', 'Where permitted'], ['Whiteboard', 'Yes', 'Yes', 'Participation'], ['Presentation mode', 'Yes', 'Yes', 'Where permitted'], ['Lock meeting', 'Yes', 'Authorized', 'No'], ['Meeting settings', 'Yes - Full', 'Team/Authorized', 'No'], ['Host-only settings', 'Yes', 'Authorized', 'No']]],
  ['6. Recording management', [['View recordings', 'Yes - All', 'Yes - Team', 'Yes - Own/Authorized'], ['Play recording', 'Yes', 'Yes', 'Yes'], ['Download recording', 'Yes', 'Yes - Where permitted', 'No'], ['Manage recordings', 'Yes', 'Team/Authorized', 'No'], ['Delete recordings', 'Yes', 'No', 'No']]],
  ['7. Analytics & reports', [['Full meeting analytics', 'Yes', 'No', 'No'], ['Team analytics', 'Yes', 'Yes', 'No'], ['Personal / meeting information', 'Yes', 'Yes', 'If existing UI supports it'], ['Reports', 'Yes - Full', 'Yes - Team', 'No'], ['Export meeting data', 'Yes', 'No', 'No'], ['System-wide analytics', 'Yes', 'No', 'No']]],
  ['8. System administration', [['Role, user, team management and system-wide settings', 'Yes', 'No', 'No']]],
];

const list = (items: readonly string[]) =>
  items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

export const RoleRulesDrawer = ({
  open,
  onClose,
  data,
}: {
  open: boolean;
  onClose: () => void;
  data: RolesData;
}) => {
  const [tab, setTab] = useState<Tab>('roles');
  const builtIns = data.roles.filter(isSystemRow);
  const rows = CAPABILITY_ROWS.filter(([, , path]) => data.model.byPath.has(path));
  const areaRows = permissionAreaRows();

  let group = '';
  return (
    <PrlDrawer open={open} onClose={onClose} title="Role rules" icon={<Shield aria-hidden="true" className="prl-dh-ic" />}>
      <div className="pk-seg prl-rtabs" role="tablist" aria-label="Role rules">
        {(
          [
            ['roles', 'Built-in roles'],
            ['how', 'How the rules work'],
            ['server', 'What the server checks'],
            ['meet', 'Video meetings'],
          ] as [Tab, string][]
        ).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'roles' ? (
        <div role="tabpanel" aria-label="Built-in roles">
          <p className="prl-p">
            What each built-in role holds in <b>your company’s</b> trees today, read from the role list. A
            tick means the switch is on; “—” means it is off.
          </p>
          <div className="pk-tblwrap">
            <table className="prl-perm">
              <thead>
                <tr>
                  <th>What</th>
                  {builtIns.map((role) => (
                    <th key={role.uuid || role.name} className="c">
                      {roleName(role)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr className="pg">
                  <td colSpan={builtIns.length + 1}>Roles</td>
                </tr>
                <tr>
                  <td>Create, change and delete roles</td>
                  {builtIns.map((role) => (
                    <td key={role.uuid || role.name} className="c">
                      {isOwnerRow(role) ? <span className="prl-yes">✓</span> : <span className="prl-no">—</span>}
                    </td>
                  ))}
                </tr>
                {rows.map(([heading, label, path]) => {
                  const head = heading && heading !== group ? heading : '';
                  if (heading) group = heading;
                  return [
                    head ? (
                      <tr key={`${path}-h`} className="pg">
                        <td colSpan={builtIns.length + 1}>{head}</td>
                      </tr>
                    ) : null,
                    <tr key={path}>
                      <td title={path}>{label}</td>
                      {builtIns.map((role) => {
                        const has = data.setOf(role).has(path);
                        return (
                          <td key={role.uuid || role.name} className="c">
                            {has ? <span className="prl-yes">✓</span> : <span className="prl-no">—</span>}
                          </td>
                        );
                      })}
                    </tr>,
                  ];
                })}
                <tr className="pg">
                  <td colSpan={builtIns.length + 1}>Reach</td>
                </tr>
                <tr>
                  <td>Whose records</td>
                  {builtIns.map((role) => (
                    <td key={role.uuid || role.name} className="c prl-small">
                      {reachOfKey(parentKeyOf(role, data.roles))?.n || '—'}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
          <p className="prl-ruleh">Why these roles</p>
          <ul className="prl-rules">
            <li>
              <b>
                {ROLE_NAMES.length} built-in roles: {list(ROLE_NAMES)}.
              </b>{' '}
              The server stores them as ADMIN, MANAGER, SUB-ADMIN and AGENT and checks those words
              directly, so they are never renamed — only the names you read change.
            </li>
            <li>
              <b>Supervisor is known to the screens but not created by the server</b>, so it is not
              offered as a built-in role.
            </li>
            <li>
              <b>A regional admin is a Location admin with several locations,</b> set on Admin scope —
              not a separate role.
            </li>
            <li>
              <b>Built-in roles can’t be edited.</b> They are shared by every company on the platform.
              Copy one to make your own version.
            </li>
            <li>
              <b>Every custom role is saved under a built-in one</b> and behaves as it wherever the server
              checks the stored word. “Nothing — start empty” is saved under Agent.
            </li>
          </ul>
        </div>
      ) : null}

      {tab === 'how' ? (
        <div role="tabpanel" aria-label="How the rules work">
          <ol className="prl-rules">
            <li>
              <b>“View” comes first in a section.</b> Ticking anything else turns that section’s view on
              for you, marked <span className="prl-x req">needed</span>. Turning view off asks first and
              lists what goes off with it. This is the only dependency the tree has.
            </li>
            <li>
              <b>A section’s switch</b> turns on its view (or, with no view, everything in it). Turning
              the switch off clears the section.
            </li>
            <li>
              <b>Your plan decides what exists.</b> The switches are your company’s plan tree; a switch
              your plan has turned off is marked “not in plan” and does nothing while it stays off.
            </li>
            <li>
              <b>A role says what; reach says whose.</b> Reach is not part of a role. It is set per person
              on Admin scope, for location and group admins. The account owner always covers the whole
              company.
            </li>
            <li>
              <b>Only the account owner creates, changes and deletes roles</b> and opens these screens.
            </li>
            <li>
              <b>The owner role can’t be changed, copied or given to someone from here.</b>
            </li>
            <li>
              <b>A new role starts empty</b> unless you start it from a built-in role, and nobody holds it
              until you assign it.
            </li>
            <li>
              <b>Saving shows what changes first.</b> Nobody is told: people on the role see the change the
              next time they open the app.
            </li>
            <li>
              <b>Hiding a button is not a permission.</b> What the server checks is on the next tab.
            </li>
          </ol>
        </div>
      ) : null}

      {tab === 'server' ? (
        <div role="tabpanel" aria-label="What the server checks">
          <p className="prl-p">{PERMISSIONS_ARE_CHECKED_NOTE}</p>
          <table className="prl-perm">
            <thead>
              <tr>
                <th>Part of the product</th>
                <th>What the server does with the switches (read {ENFORCEMENT_READ_ON})</th>
              </tr>
            </thead>
            <tbody>
              {areaRows.map((row) => (
                <tr key={row.id}>
                  <td>{row.label}</td>
                  <td>
                    <span
                      className={
                        row.status === 'refused' ? 'prl-yes' : row.status === 'partly' ? 'prl-lim' : 'prl-no'
                      }
                    >
                      {row.statusWords.charAt(0).toUpperCase() + row.statusWords.slice(1)}
                    </span>
                  </td>
                </tr>
              ))}
              <tr>
                <td>Every other switch</td>
                <td>
                  <span className="prl-no">No server route reads it</span> — it decides what the app shows
                </td>
              </tr>
            </tbody>
          </table>
          <p className="prl-ruleh">Reach</p>
          <p className="prl-p">{ADMIN_SCOPE_RECORDED_NOTE}</p>
          <p className="prl-ruleh">Change history</p>
          <p className="prl-p">
            Change history lists what the server’s audit log returns for roles and people. Whether a refused
            attempt is in it depends on the server build; the screen says when it is not recorded.
          </p>
        </div>
      ) : null}

      {tab === 'meet' ? (
        <div role="tabpanel" aria-label="Video meetings">
          <div className="pk-note warn" role="note">
            <div>
              <b>Target model, not today’s behaviour.</b> This is the owner’s meetings table from the MCM
              Testing sheet, as written. Today a role has the plan’s meeting switches only (see the Video
              meetings area in the editor); “Team”, “Authorized” and “Where permitted” are not checked
              anywhere yet.
            </div>
          </div>
          <table className="prl-perm">
            <thead>
              <tr>
                <th>Feature / permission</th>
                <th className="c">Admin</th>
                <th className="c">Supervisor / Manager</th>
                <th className="c">Agent</th>
              </tr>
            </thead>
            <tbody>
              {MEET.map(([heading, items]) => [
                <tr key={heading} className="pg">
                  <td colSpan={4}>{heading}</td>
                </tr>,
                ...items.map((row) => (
                  <tr key={`${heading}-${row[0]}`}>
                    <td>{row[0]}</td>
                    {row.slice(1).map((value, i) => (
                      <td key={i} className="c">
                        {value === 'Yes' ? (
                          <span className="prl-yes">Yes</span>
                        ) : value === 'No' ? (
                          <span className="prl-no">No</span>
                        ) : (
                          <span className="prl-lim">{value}</span>
                        )}
                      </td>
                    ))}
                  </tr>
                )),
              ])}
            </tbody>
          </table>
        </div>
      ) : null}
    </PrlDrawer>
  );
};

export default RoleRulesDrawer;
