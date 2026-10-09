import { useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Copy, Eye, Info, Layers, Pencil, Plus, Search, Shield, Trash2, Users } from 'lucide-react';
import { useUser } from '@/hooks/use-user';
import { PkHead, PkKpis, PkPage, PkTh } from '@/components/mcm/people-kit';
import AssignUsersModal from '@/pages/admin-settings/roles/assign-users-modal';
import { AreaNav } from '@/pages/admin-settings/roles/area-nav';
import CompanyRoleTreePanel from '@/pages/admin-settings/roles/company-role-tree-panel';
import RoleDifferenceBadge from '@/pages/admin-settings/roles/role-difference-badge';
import { RoleRulesDrawer } from '@/pages/admin-settings/roles/rules-drawer';
import { DeleteRoleModal } from '@/pages/admin-settings/roles/delete-role-modal';
import { roleDisplayDescription } from '@/pages/admin-settings/roles/role-names';
import { areasInUse } from '@/pages/admin-settings/roles/role-areas';
import {
  ROLES_PATH,
  RolesTabs,
  isOwnerRow,
  isSystemRow,
  parentKeyOf,
  reachOfKey,
  roleIdOf,
  roleName,
  useRoleHistory,
  useRolesData,
  type Role,
} from '@/pages/admin-settings/roles/roles-shared';
import { InfoTip } from './page-shell';

/**
 * Admin › People › Roles — what people are allowed to do.
 *
 * The owner's prototype (9 Oct 2026): a header with Compare roles and New
 * role, the screen tabs, a stat strip, search with All / Built in / Custom,
 * and one row per role with its type, its stored key, its reach, who holds it
 * and how much of the plan it switches on.
 *
 * Everything is read from the same requests as before — the role list, the
 * people list, the company plan tree — plus the audit log for the change
 * count. The create, edit, copy and view flows now open as a full page
 * (role-editor), not a dialog; assign people and the per-company tree panel
 * are the same components as before. /directory?view=roles renders this too.
 *
 * THE OWNER ROW
 *
 * The list endpoint builds its "system" rows from the plan's role_features
 * table, which the platform only writes for AGENT, SUB-ADMIN and MANAGER — so
 * the owner role (stored as ADMIN) never comes back. useRolesData adds it,
 * read-only, with a head count from the user list.
 */

type SortKey = 'name' | 'reach' | 'people' | 'access';
type Filter = 'all' | 'sys' | 'custom';

const typeTag = (role: Role, roles: Role[]) => {
  if (isOwnerRow(role)) return <span className="pk-tag sys">Built in · owner</span>;
  if (isSystemRow(role)) {
    return <span className="pk-tag">{role.predefined_key ? 'Predefined' : 'Built in'}</span>;
  }
  const parent = roles.find((row) => isSystemRow(row) && row.role_uuid && row.role_uuid === role.role_uuid);
  return (
    <>
      <span className="pk-tag acc">Custom</span>
      {parent ? <span className="prl-from">from {roleName(parent)}</span> : null}
    </>
  );
};

const Roles = () => {
  const navigate = useNavigate();
  const { user } = useUser();
  const { pathname } = useLocation();
  const isAdmin = user?.user_info?.role === 'ADMIN';
  const companyUuid = String(
    (user as any)?.company_info?.uuid || (user as any)?.company_uuid || '',
  ).trim();
  /* The same component serves /directory?view=roles. The access-control step
     strip belongs to the Admin area, where the other steps live. */
  const inAdminArea = pathname.startsWith('/admin-settings');

  const data = useRolesData();
  const { roles, isPending, model } = data;
  const history = useRoleHistory(isAdmin);

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean } | null>(null);
  const [tuningRole, setTuningRole] = useState('');
  const [assigning, setAssigning] = useState<Role | null>(null);
  const [deleting, setDeleting] = useState<Role | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);

  const custom = roles.filter((role) => !isSystemRow(role));
  const builtIn = roles.length - custom.length;

  const summary = useMemo(() => {
    const map = new Map<string, { areas: number; known: boolean }>();
    roles.forEach((role) => {
      const known = isOwnerRow(role) || role.permission !== undefined;
      map.set(roleIdOf(role), { areas: known ? areasInUse(model, data.setOf(role)) : 0, known });
    });
    return map;
  }, [roles, model, data]);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    let rows = roles.filter((role) =>
      filter === 'all' ? true : filter === 'sys' ? isSystemRow(role) : !isSystemRow(role),
    );
    if (needle) {
      rows = rows.filter((role) =>
        [role?.name, roleName(role), role?.description]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(needle)),
      );
    }
    if (sort) {
      const value = (role: Role): string | number => {
        if (sort.key === 'name') return roleName(role).toLowerCase();
        if (sort.key === 'reach') return reachOfKey(parentKeyOf(role, roles))?.n || '';
        if (sort.key === 'people') return data.countOf(role) ?? -1;
        return summary.get(roleIdOf(role))?.areas ?? -1;
      };
      rows = [...rows].sort((a, b) => {
        const x = value(a);
        const y = value(b);
        const cmp = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
        return sort.desc ? -cmp : cmp;
      });
    }
    return rows;
  }, [roles, search, filter, sort, summary, data]);

  const sortBy = (key: SortKey) =>
    setSort((cur) => (cur?.key === key ? { key, desc: !cur.desc } : { key, desc: false }));

  const peopleOnCustom = data.rosterComplete
    ? custom.reduce((sum, role) => sum + data.holdersOf(role).length, 0)
    : undefined;

  const loadingRow = (
    <tr>
      <td colSpan={5}>
        <div className="pk-empty">Loading roles…</div>
      </td>
    </tr>
  );

  return (
    <PkPage testId="roles-page">
      <PkHead
        eyebrow="Admin Hub · People"
        title="Roles"
        titleExtra={
          <InfoTip label="About Roles">
            A role sets what a person can see and do in this app.
            <span className="mcm-infotip-sub">
              Only the Account owner can change roles, and the owner role is fixed. Copy one of the
              built-in roles if you need different permissions.
            </span>
          </InfoTip>
        }
        sub={
          <>
            A role says <b>what</b> a person can see and do. Their <b>reach</b> — set per person on Admin
            scope — says <b>whose</b> records it covers.
          </>
        }
        actions={
          <>
            <button type="button" className="pk-btn" onClick={() => setRulesOpen(true)}>
              <Shield aria-hidden="true" />
              Role rules
            </button>
            {isAdmin ? (
              <button type="button" className="pk-btn" onClick={() => navigate(`${ROLES_PATH}/compare`)}>
                <Layers aria-hidden="true" />
                Compare roles
              </button>
            ) : null}
            {isAdmin ? (
              <button type="button" className="pk-btn primary" onClick={() => navigate(`${ROLES_PATH}/new`)}>
                <Plus aria-hidden="true" />
                New role
              </button>
            ) : null}
          </>
        }
      />

      {/* Step 2 of the access-control tour. Steps 1 and 3 and the reference
          table are not in the sidebar, so without this strip the tour
          dead-ended here. */}
      {inAdminArea && isAdmin ? (
        <div className="prl-areanav">
          <AreaNav current="/admin-settings/roles" />
        </div>
      ) : null}

      {inAdminArea && isAdmin ? <RolesTabs current="roles" roleCount={isPending ? undefined : roles.length} /> : null}

      <PkKpis
        label="Roles at a glance"
        items={[
          {
            label: 'Roles',
            value: isPending ? '…' : roles.length,
            note: isPending ? undefined : `${builtIn} built in · ${custom.length} custom`,
            testId: 'kpi-roles',
          },
          {
            label: 'Custom roles',
            value: isPending ? '…' : custom.length,
            note: 'made by your company',
            testId: 'kpi-custom',
          },
          {
            label: 'People',
            value: data.peopleLoading ? '…' : data.peopleTotal ?? data.people.length,
            note:
              peopleOnCustom === undefined
                ? undefined
                : `${peopleOnCustom} on a custom role`,
            testId: 'kpi-people',
          },
          {
            label: 'Changes logged',
            value: history.isLoading ? '…' : history.available ? history.rows.length : <small>not available</small>,
            note: history.available ? (
              <>
                {history.outcomesRecorded
                  ? `${history.refused} refused attempt${history.refused === 1 ? '' : 's'} · `
                  : ''}
                <a href={`${ROLES_PATH}/history`} onClick={(e) => { e.preventDefault(); navigate(`${ROLES_PATH}/history`); }}>
                  see history
                </a>
              </>
            ) : history.isLoading ? undefined : (
              'this server does not return its change log here yet'
            ),
            testId: 'kpi-changes',
          },
        ]}
      />

      <div className="pk-toolbar">
        <label className="pk-sbox">
          <Search aria-hidden="true" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search roles"
            aria-label="Search roles"
          />
        </label>
        <div className="pk-seg" role="group" aria-label="Show roles">
          {(
            [
              ['all', 'All'],
              ['sys', 'Built in'],
              ['custom', 'Custom'],
            ] as [Filter, string][]
          ).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}>
              {label}
            </button>
          ))}
        </div>
        <span className="pk-hintr">
          {visible.length} of {roles.length}
        </span>
      </div>

      <div className="pk-card">
        <div className="pk-tblwrap">
          <table className="pk-tbl prl-roles">
            <thead>
              <tr>
                <PkTh label="Role" active={sort?.key === 'name'} desc={sort?.desc} onSort={() => sortBy('name')} />
                <PkTh label="Reach" active={sort?.key === 'reach'} desc={sort?.desc} onSort={() => sortBy('reach')} />
                <PkTh label="People" active={sort?.key === 'people'} desc={sort?.desc} onSort={() => sortBy('people')} />
                <PkTh label="Access" active={sort?.key === 'access'} desc={sort?.desc} onSort={() => sortBy('access')} />
                <th className="prl-actcol">Actions</th>
              </tr>
            </thead>
            <tbody>
              {isPending
                ? loadingRow
                : visible.map((role) => {
                    const system = isSystemRow(role);
                    const owner = isOwnerRow(role);
                    const id = roleIdOf(role);
                    const key = parentKeyOf(role, roles);
                    const reach = reachOfKey(key);
                    const holders = data.holdersOf(role);
                    const count = data.countOf(role);
                    const sm = summary.get(id);
                    const name = roleName(role);
                    const open = () => navigate(`${ROLES_PATH}/${encodeURIComponent(id)}`);
                    return (
                      <tr key={id} className={isAdmin ? 'click' : undefined} onClick={isAdmin ? open : undefined}>
                        <td className="prl-cname">
                          <div className="prl-rn">
                            {/* The stored name is an authorisation gate — the
                                platform compares role strings directly — so
                                only the label changes here, never the value. */}
                            <b>{name}</b>
                            {typeTag(role, roles)}
                            {system ? (
                              <span className="pk-key" title="The word the server stores and checks. Never renamed.">
                                {String(role.name || '').toUpperCase()}
                              </span>
                            ) : key ? (
                              <span className="pk-key" title="Saved under this built-in role; the server checks it as this word.">
                                {key}
                              </span>
                            ) : null}
                          </div>
                          <span className="prl-rd">
                            {roleDisplayDescription(role?.name, role?.description) || 'No description'}
                          </span>
                          {/* How far this company's copy has drifted from the standard one. */}
                          <RoleDifferenceBadge roleName={String(role?.name || '')} companyUuid={companyUuid} />
                        </td>
                        <td>
                          {reach ? (
                            <span className="pk-tag" title={reach.d}>
                              {reach.n}
                            </span>
                          ) : (
                            <span className="prl-dim" title="This role's parent is not in the list, so its reach is not known here.">
                              Not known
                            </span>
                          )}
                        </td>
                        <td>
                          <div className="pk-avs">
                            {holders.slice(0, 3).map((p) => (
                              <span key={p.uuid} className="pk-av3" title={p.name}>
                                {p.initials}
                              </span>
                            ))}
                            {count === undefined ? (
                              <span className="prl-dim" title="The server did not send a head count for this role.">
                                not counted
                              </span>
                            ) : count ? (
                              <span className="pk-num prl-count">{count}</span>
                            ) : (
                              <span className="prl-dim">nobody</span>
                            )}
                          </div>
                        </td>
                        <td>
                          {sm?.known ? (
                            <div className="prl-accl" title={`${sm.areas} of ${model.areas.length} areas have at least one switch on`}>
                              <span className="pk-num">
                                {sm.areas}
                                <small>/{model.areas.length} areas</small>
                              </span>
                              <span className="pk-meter">
                                <i style={{ width: `${model.areas.length ? (sm.areas / model.areas.length) * 100 : 0}%` }} />
                              </span>
                            </div>
                          ) : (
                            <span className="prl-dim" title="The list did not include this role's switches.">
                              Not sent
                            </span>
                          )}
                        </td>
                        <td onClick={(e) => e.stopPropagation()}>
                          {isAdmin ? (
                            <div className="pk-acts">
                              <button
                                type="button"
                                className="pk-ib"
                                title={system ? `See what ${name} can do` : `Edit ${name}`}
                                aria-label={system ? `See what ${name} can do` : `Edit ${name}`}
                                onClick={open}
                              >
                                {system ? <Eye aria-hidden="true" /> : <Pencil aria-hidden="true" />}
                              </button>
                              {/* Copying any role into one you own. Built-in
                                  roles belong to every company on the platform,
                                  so changing one is not on offer — copying is. */}
                              <button
                                type="button"
                                className="pk-ib"
                                title={
                                  owner
                                    ? 'The owner role can’t be copied'
                                    : system
                                      ? `Make my own copy of ${name}`
                                      : `Duplicate ${name}`
                                }
                                aria-label={`Duplicate ${name}`}
                                aria-disabled={owner || undefined}
                                onClick={() => !owner && navigate(`${ROLES_PATH}/new?from=${encodeURIComponent(id)}`)}
                              >
                                <Copy aria-hidden="true" />
                              </button>
                              {/* The owner role is read-only on purpose: the
                                  server decides what ADMIN can do, and the
                                  assign dialog refuses it anyway. */}
                              <button
                                type="button"
                                className="pk-ib"
                                title={owner ? 'The owner role isn’t given from here' : `Assign people to ${name}`}
                                aria-label={`Assign people to ${name}`}
                                aria-disabled={owner || undefined}
                                onClick={() => !owner && setAssigning(role)}
                              >
                                <Users aria-hidden="true" />
                              </button>
                              {/* The per-company tree. The panel feature-detects
                                  the server half and stays read-only, saying so,
                                  until it is there — see company-role-tree-panel. */}
                              {!owner ? (
                                <button
                                  type="button"
                                  className="pk-ib"
                                  title={`Tune ${name} for this company`}
                                  aria-label={`Tune ${name} for this company`}
                                  aria-expanded={tuningRole === String(role?.name || '')}
                                  onClick={() =>
                                    setTuningRole((cur) =>
                                      cur === String(role?.name || '') ? '' : String(role?.name || ''),
                                    )
                                  }
                                >
                                  <Shield aria-hidden="true" />
                                </button>
                              ) : null}
                              <button
                                type="button"
                                className="pk-ib danger"
                                title={system ? 'Built-in roles can’t be deleted' : `Delete ${name}`}
                                aria-label={`Delete ${name}`}
                                aria-disabled={system || undefined}
                                onClick={() => !system && setDeleting(role)}
                              >
                                <Trash2 aria-hidden="true" />
                              </button>
                            </div>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
              {!isPending && !visible.length ? (
                <tr>
                  <td colSpan={5}>
                    <div className="pk-empty">
                      <Search aria-hidden="true" />
                      <b>{roles.length ? 'No roles match' : 'No roles yet'}</b>
                      <span>{roles.length ? 'Try a different search or filter.' : 'Create one with New role.'}</span>
                    </div>
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        <div className="pk-foot">
          <Info aria-hidden="true" />
          Built-in roles can’t be edited and are shared by every company on the platform. A custom role
          holds only what you switched on; a switch your plan adds later arrives off.
        </div>
      </div>

      {tuningRole ? (
        <div className="prl-tune">
          <CompanyRoleTreePanel roleName={tuningRole} onClose={() => setTuningRole('')} />
        </div>
      ) : null}

      {assigning ? (
        <AssignUsersModal
          open={Boolean(assigning)}
          setOpen={(value: boolean) => !value && setAssigning(null)}
          roleData={assigning}
        />
      ) : null}

      <DeleteRoleModal role={deleting} data={data} onClose={() => setDeleting(null)} />

      <RoleRulesDrawer open={rulesOpen} onClose={() => setRulesOpen(false)} data={data} />
    </PkPage>
  );
};

export default Roles;
