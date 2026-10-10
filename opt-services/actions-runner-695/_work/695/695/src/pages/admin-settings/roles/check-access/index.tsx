/* Check access — the prototype's scrCheck, answered from the real trees.
 *
 * Pick a person, ask what they can do. The answer reads that person's role
 * tree (the owner's is the company's whole plan), says why, which roles do
 * have it, who could change their role, and — from lib/server-enforcement-
 * truth.ts — whether the server checks that switch at all. The menu preview
 * uses the same checks the app's own menu makes.
 *
 * People's list "eye" button opens this as ?person=<uuid>.
 */
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Check, Grid2x2, Info, KeyRound, Search, Users, X } from 'lucide-react';
import { PkHead, PkPage } from '@/components/mcm/people-kit';
import { LEVEL_LABEL, areaCounts, fullLabel, readPath, type AreaModel } from '../role-areas';
import { normaliseRoleKey } from '../add-new-role/role-parent';
import {
  LevelTag,
  ROLES_PATH,
  RolesTabs,
  isOwnerRow,
  isSystemRow,
  menuFor,
  parentKeyOf,
  reachOfKey,
  roleIdOf,
  roleName,
  serverStatusOf,
  useRolesData,
  type Role,
  type RolesData,
} from '../roles-shared';
import type { PersonRow } from '@/pages/directory/people-rows';

/* Preset questions, each a real switch. Only those in the company's plan
   tree are offered. */
const QUESTIONS: [string, string][] = [
  ['monitoring_features.action.listen', 'Listen in on a live call'],
  ['monitoring_features.action.barge', 'Barge into a call'],
  ['reports.action.call_recording_listen', 'Listen to call recordings'],
  ['phone_system_action.action.edit', 'Change menus, queues and groups'],
  ['video.action.create', 'Create a video meeting'],
  ['account_setting.access.USER.action.add', 'Add people'],
  ['account_setting.access.USER.action.delete', 'Remove people'],
  ['virtual_numbers.action.buy', 'Buy a number'],
  ['virtual_numbers.action.set_forwarding', 'Set call forwarding on a number'],
  ['messages.action.send_message', 'Send an SMS'],
  ['contact.action.delete', 'Delete contacts'],
  ['billing.action.invoice_download', 'Download invoices'],
  ['billing.action.cancel_plan', 'Cancel the plan'],
];

/* One sentence on what the server does with the switch being asked about. */
const serverLine = (path: string): string => {
  const found = serverStatusOf(path);
  if (!found) return 'No server route checks this switch; it decides what the app shows.';
  return `On the server (${found.area}): ${found.words}.`;
};

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

const firstName = (name: string) => name.split(/\s+/)[0] || name;

interface Answer {
  kind: 'yes' | 'lim' | 'no';
  head: string;
  lines: string[];
}

const answerFor = (
  data: RolesData,
  model: AreaModel,
  person: PersonRow,
  role: Role | undefined,
  path: string,
  question: string,
): Answer => {
  const nm = firstName(person.name);
  const leaf = model.byPath.get(path);
  const label = leaf ? fullLabel(model, path) : path;
  const owner = (role && isOwnerRow(role)) || normaliseRoleKey(person.role) === 'ADMIN';
  const owners = data.people.filter((p) => normaliseRoleKey(p.role) === 'ADMIN' && p.uuid !== person.uuid);
  const changer = `Who can change ${nm}’s role: the account owner${owners.length ? ` (${owners.map((p) => p.name).join(', ')})` : ''}, or an administrator whose reach covers them, on People.`;
  const doing = lower(question);

  if (owner) {
    if (leaf && !leaf.inPlan) {
      return {
        kind: 'no',
        head: `No — your plan doesn’t include it.`,
        lines: [`${nm} is the account owner and has everything your plan includes, but “${label}” is off in the plan.`],
      };
    }
    return {
      kind: 'yes',
      head: 'Yes.',
      lines: [`${nm} can ${doing} — the account owner has everything your plan includes.`, serverLine(path)],
    };
  }
  if (!role) {
    return {
      kind: 'no',
      head: 'Not known.',
      lines: [`${nm}’s role isn’t in your company’s role list, so this screen can’t read what it allows.`],
    };
  }
  const has = readPath(data.treeOf(role), path) === true;
  const gate = parentKeyOf(role, data.roles);
  if (!has) {
    const holders = data.roles.filter((r) => data.setOf(r).has(path)).map(roleName);
    return {
      kind: 'no',
      head: `No — ${nm} can’t ${doing}.`,
      lines: [
        `The ${roleName(role)} role doesn’t include “${label}”.`,
        holders.length ? `Roles that do: ${holders.join(', ')}.` : 'No role in your company includes it.',
        changer,
      ],
    };
  }
  if (leaf && !leaf.inPlan) {
    return {
      kind: 'lim',
      head: 'Yes, with a condition.',
      lines: [
        `The ${roleName(role)} role has “${label}” on, but your plan has it off, so it does nothing until the plan includes it.`,
      ],
    };
  }
  if (path.startsWith('account_setting.access.USER.') && (gate === 'MANAGER' || gate === 'SUB-ADMIN')) {
    const reach = person.scopeSuffix || reachOfKey(gate)?.n.toLowerCase() || '';
    return {
      kind: 'lim',
      head: 'Yes, with a condition.',
      lines: [
        `${nm} can ${doing}. Their reach${reach ? ` (${reach})` : ''} is meant to limit whom; today the server writes down an out-of-scope request rather than refusing it.`,
        `Given by: the ${roleName(role)} role.`,
        serverLine(path),
      ],
    };
  }
  return {
    kind: 'yes',
    head: 'Yes.',
    lines: [`${nm} can ${doing}.`, `Given by: the ${roleName(role)} role.`, serverLine(path)],
  };
};

const CheckAccess = () => {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const data = useRolesData();
  const { model, people } = data;
  const [askPath, setAskPath] = useState<string | null>(null);
  const [askText, setAskText] = useState('');
  const [q, setQ] = useState('');

  const wanted = params.get('person') || '';
  const person = people.find((p) => p.uuid === wanted) || (wanted ? undefined : people[0]);
  const role = person ? data.roleOfPerson(person) : undefined;
  const owner = Boolean(person && ((role && isOwnerRow(role)) || normaliseRoleKey(person.role) === 'ADMIN'));
  const tree = owner ? data.companyTree : data.treeOf(role);
  const set = useMemo(() => {
    const s = new Set<string>();
    model.leaves.forEach((leaf) => {
      if (readPath(tree, leaf.path) === true) s.add(leaf.path);
    });
    return s;
  }, [model, tree]);
  const menu = useMemo(() => menuFor(tree, owner), [tree, owner]);
  const gate = role ? parentKeyOf(role, data.roles) : owner ? 'ADMIN' : '';
  const reach = person?.scopeSuffix || reachOfKey(gate)?.n || '';

  const questions = QUESTIONS.filter(([path]) => model.byPath.has(path));
  const needle = q.trim().toLowerCase();
  const matches = needle
    ? model.leaves
        .filter((leaf) => `${fullLabel(model, leaf.path)} ${leaf.path}`.toLowerCase().includes(needle))
        .slice(0, 8)
    : [];

  const pick = (uuid: string) => {
    const next = new URLSearchParams(params);
    next.set('person', uuid);
    setParams(next, { replace: true });
  };

  const ask = (path: string, text: string) => {
    setAskPath(path);
    setAskText(text);
  };

  const answer = person && askPath ? answerFor(data, model, person, role, askPath, askText) : null;
  const nm = person ? firstName(person.name) : '';
  const notIncluded = model.areas.filter((area) => !areaCounts(area, set).on);

  return (
    <PkPage testId="check-access">
      <PkHead
        eyebrow="Admin Hub · People › Roles"
        title="Check access"
        sub="Pick a person and ask what they can do. The answer says why, and who could change it."
      />
      <RolesTabs current="check" roleCount={data.isPending ? undefined : data.roles.length} />

      <div className="pk-card pad prl-askcard">
        <div className="prl-ask">
          <label className="prl-fl inline" htmlFor="prl-person">
            Person
          </label>
          <select
            id="prl-person"
            className="pk-select prl-person"
            value={person?.uuid || ''}
            onChange={(e) => pick(e.target.value)}
            disabled={data.peopleLoading}
          >
            {data.peopleLoading ? <option value="">Loading people…</option> : null}
            {wanted && !person && !data.peopleLoading ? <option value="">Not in the list</option> : null}
            {people.map((p) => (
              <option key={p.uuid} value={p.uuid}>
                {p.name} — {p.roleLabel}
              </option>
            ))}
          </select>
          {person ? (
            <>
              <span className="pk-tag">{role ? roleName(role) : person.roleLabel}</span>
              {reach ? (
                <span className="pk-tag">
                  <Users aria-hidden="true" />
                  {reach}
                </span>
              ) : null}
              {gate ? <span className="pk-key">{gate}</span> : null}
            </>
          ) : null}
        </div>
        {wanted && !person && !data.peopleLoading ? (
          <div className="pk-note warn prl-mt" role="note">
            <Info aria-hidden="true" />
            <div>That person isn’t among the people loaded here.</div>
          </div>
        ) : null}
        {person ? (
          <>
            <div className="prl-ruleh">Can {nm}…</div>
            <div className="pk-presets">
              {questions.map(([path, text]) => (
                <button key={path} type="button" aria-pressed={askPath === path} onClick={() => ask(path, text)}>
                  {text}
                </button>
              ))}
            </div>
            <label className="pk-sbox prl-asksearch">
              <Search aria-hidden="true" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="…or type anything: whisper, invoice, delete"
                aria-label="Search a permission"
              />
            </label>
            {matches.length ? (
              <div className="pk-presets prl-mt">
                {matches.map((leaf) => (
                  <button
                    key={leaf.path}
                    type="button"
                    aria-pressed={askPath === leaf.path}
                    title={`Stored as ${leaf.path}`}
                    onClick={() => ask(leaf.path, leaf.label)}
                  >
                    {fullLabel(model, leaf.path)}
                  </button>
                ))}
              </div>
            ) : needle ? (
              <div className="prl-hint">Nothing matches “{q}”.</div>
            ) : null}
            {answer ? (
              <div className={`prl-ans ${answer.kind}`} role="status" data-testid="check-answer">
                <span className="prl-ai2">
                  {answer.kind === 'no' ? <X aria-hidden="true" /> : answer.kind === 'lim' ? <Info aria-hidden="true" /> : <Check aria-hidden="true" />}
                </span>
                <div>
                  <b>{answer.head}</b>
                  {answer.lines.map((line) => (
                    <span key={line} className="prl-ansline">
                      {line}
                    </span>
                  ))}
                </div>
              </div>
            ) : null}
          </>
        ) : null}
      </div>

      {person ? (
        <div className="pk-grid2">
          <div className="pk-card">
            <div className="pk-card-h">
              <Check aria-hidden="true" />
              <h3>What {nm} can do</h3>
              <span className="pk-r">{role ? roleName(role) : person.roleLabel}</span>
            </div>
            {model.areas.map((area) => {
              const c = areaCounts(area, set);
              if (!c.on) return null;
              const sections = area.sections.filter((s) => s.leaves.some((l) => set.has(l.path))).map((s) => s.label);
              return (
                <div key={area.id} className="prl-sumrow">
                  <b>{area.label}</b>
                  <LevelTag lv={c.lv} label={LEVEL_LABEL[c.lv]} title={`${c.on} of ${c.tot} on`} />
                  <span className="prl-what">{sections.join(' · ')}</span>
                </div>
              );
            })}
            {!set.size ? <div className="pk-empty">No switch is on for this role.</div> : null}
            <div className="pk-foot">
              {notIncluded.length} {notIncluded.length === 1 ? 'area' : 'areas'} not included
              {notIncluded.length ? `: ${notIncluded.map((a) => a.label).join(', ')}` : ''}
            </div>
          </div>
          <div>
            <div className="pk-card">
              <div className="pk-card-h">
                <Grid2x2 aria-hidden="true" />
                <h3>What they see in the menu</h3>
                <span className="pk-r">worked out from the role</span>
              </div>
              <div className="prl-ruleh pad">Side menu</div>
              <div className="prl-menuprev">
                {menu.rail.map((item) => (
                  <div key={item.name} className={item.on ? '' : 'no'}>
                    {item.on ? <Check aria-hidden="true" /> : <X aria-hidden="true" />}
                    <span>{item.name}</span>
                    <span className="sr-only">{item.on ? ' shown' : ' hidden'}</span>
                  </div>
                ))}
              </div>
              <div className="prl-ruleh pad">Admin Hub</div>
              <div className="prl-menuprev">
                <div className={menu.admin ? '' : 'no'}>
                  {menu.admin ? <Check aria-hidden="true" /> : <X aria-hidden="true" />}
                  <span>Admin</span>
                  <span className="sr-only">{menu.admin ? ' shown' : ' hidden'}</span>
                </div>
              </div>
              <div className="pk-foot">
                <Info aria-hidden="true" />
                The same checks the app’s menu makes. Somebody given a fax line also gets Inbox.
              </div>
            </div>
            <div className="pk-card">
              <div className="pk-card-h">
                <Users aria-hidden="true" />
                <h3>Need more?</h3>
              </div>
              <div className="prl-need">
                <div className="pk-note info" role="note">
                  <KeyRound aria-hidden="true" />
                  <div>
                    {owner ? (
                      <>
                        <b>{nm} is the account owner.</b> Nothing more can be given.
                      </>
                    ) : (
                      <>
                        Who can change {nm}’s role: <b>the account owner</b>
                        {(() => {
                          const owners = people.filter((p) => normaliseRoleKey(p.role) === 'ADMIN' && p.uuid !== person.uuid);
                          return owners.length ? ` (${owners.map((p) => p.name).join(', ')})` : '';
                        })()}
                        , or an administrator whose reach covers them, on People.
                      </>
                    )}
                  </div>
                </div>
                {role ? (
                  <div className="prl-need-acts">
                    <button type="button" className="pk-btn sm" onClick={() => navigate(`${ROLES_PATH}/${encodeURIComponent(roleIdOf(role))}`)}>
                      {isSystemRow(role) ? 'See the role' : 'Open the role'}
                    </button>
                    <button type="button" className="pk-btn sm" onClick={() => navigate(`${ROLES_PATH}/compare`)}>
                      Compare roles
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      ) : !data.peopleLoading && !people.length ? (
        <div className="pk-card">
          <div className="pk-empty">
            <b>No people to check</b>
            <span>The people list did not come back.</span>
          </div>
        </div>
      ) : null}
    </PkPage>
  );
};

export default CheckAccess;
