/* Compare roles — the prototype's scrCompare, from the real trees.
 *
 * Pick two or more roles; each area reads Full / Most / Some / View only /
 * None from the switches that role really has on (the owner's are the
 * company's whole plan). Click an area to see its sections.
 */
import { Fragment, useEffect, useMemo, useState } from 'react';
import { ChevronRight, Info, Layers, Shield } from 'lucide-react';
import { PkHead, PkPage } from '@/components/mcm/people-kit';
import { AREA_GROUPS, LEVEL_LABEL, areaCounts, type Level } from '../role-areas';
import {
  LevelTag,
  RolesTabs,
  isSystemRow,
  parentKeyOf,
  reachOfKey,
  roleIdOf,
  roleName,
  useRolesData,
} from '../roles-shared';
import { RoleRulesDrawer } from '../rules-drawer';

const LEVELS: Level[] = ['full', 'most', 'some', 'view', 'none'];

const CompareRoles = () => {
  const data = useRolesData();
  const { roles, model } = data;
  const sysRoles = roles.filter(isSystemRow);
  const customRoles = roles.filter((r) => !isSystemRow(r));
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [touched, setTouched] = useState(false);
  const [diffOnly, setDiffOnly] = useState(false);
  const [openAreas, setOpenAreas] = useState<Set<string>>(new Set());
  const [rulesOpen, setRulesOpen] = useState(false);

  /* Start with every built-in role picked, as the prototype does. */
  useEffect(() => {
    if (!touched && sysRoles.length) setSelected(new Set(sysRoles.map(roleIdOf)));
  }, [sysRoles.length, touched]);

  const cols = roles.filter((r) => selected.has(roleIdOf(r)));
  const sets = useMemo(() => new Map(cols.map((r) => [roleIdOf(r), data.setOf(r)])), [cols, data]);

  const toggle = (id: string) => {
    setTouched(true);
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const chips = (list: typeof roles) => (
    <div className="pk-presets">
      {list.map((role) => (
        <button key={roleIdOf(role)} type="button" aria-pressed={selected.has(roleIdOf(role))} onClick={() => toggle(roleIdOf(role))}>
          {roleName(role)}
        </button>
      ))}
    </div>
  );

  return (
    <PkPage testId="compare-roles">
      <PkHead
        eyebrow="Admin Hub · People › Roles"
        title="Compare roles"
        sub="Pick two or more roles to line up side by side. Click an area to see its sections."
        actions={
          <button type="button" className="pk-btn" onClick={() => setRulesOpen(true)}>
            <Shield aria-hidden="true" />
            Role rules
          </button>
        }
      />
      <RolesTabs roleCount={data.isPending ? undefined : roles.length} />

      <div className="pk-card pad prl-pick">
        <div className="prl-ruleh first">Built in</div>
        {chips(sysRoles)}
        {customRoles.length ? (
          <>
            <div className="prl-ruleh">Custom</div>
            {chips(customRoles)}
          </>
        ) : null}
      </div>

      <div className="pk-toolbar">
        <span className="prl-dim">
          {cols.length} role{cols.length === 1 ? '' : 's'} selected
        </span>
        <button
          type="button"
          className="pk-btn sm"
          onClick={() => {
            setTouched(true);
            setSelected(new Set(sysRoles.map(roleIdOf)));
          }}
        >
          Select all built in
        </button>
        <button
          type="button"
          className="pk-btn sm"
          onClick={() => {
            setTouched(true);
            setSelected(new Set());
          }}
        >
          Clear
        </button>
        <span className="prl-sp" />
        <div className="pk-seg">
          <button type="button" aria-pressed={diffOnly} onClick={() => setDiffOnly((v) => !v)}>
            Only areas that differ
          </button>
        </div>
        <div className="prl-legend" aria-label="Levels">
          {LEVELS.map((lv) => (
            <LevelTag key={lv} lv={lv} label={LEVEL_LABEL[lv]} />
          ))}
        </div>
      </div>

      {data.isPending ? (
        <div className="pk-card">
          <div className="pk-empty">Loading roles…</div>
        </div>
      ) : cols.length < 2 ? (
        <div className="pk-card">
          <div className="pk-empty">
            <Layers aria-hidden="true" />
            <b>Pick at least 2 roles</b>
            <span>Tick roles above to line them up side by side.</span>
          </div>
        </div>
      ) : (
        <div className="pk-card">
          <div className="pk-tblwrap">
            <table className="prl-cmp">
              <thead>
                <tr>
                  <th scope="col">Area</th>
                  {cols.map((role) => {
                    const key = parentKeyOf(role, roles);
                    return (
                      <th key={roleIdOf(role)} scope="col" title={role.description || undefined}>
                        <span className="prl-rname">{roleName(role)}</span>
                        {key ? <span className="prl-rkey">{isSystemRow(role) ? key : `as ${key}`}</span> : null}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                <tr className="grp">
                  <td colSpan={cols.length + 1}>Reach</td>
                </tr>
                <tr>
                  <td>Whose records</td>
                  {cols.map((role) => (
                    <td key={roleIdOf(role)} className="prl-small">
                      {reachOfKey(parentKeyOf(role, roles))?.n || 'Not known'}
                    </td>
                  ))}
                </tr>
                {AREA_GROUPS.map(([group, label]) => {
                  const areas = model.areas
                    .filter((a) => a.group === group)
                    .filter((area) => {
                      if (!diffOnly) return true;
                      const lv = cols.map((r) => areaCounts(area, sets.get(roleIdOf(r)) || new Set()).on);
                      return new Set(lv).size > 1;
                    });
                  if (!areas.length) return null;
                  return (
                    <Fragment key={group}>
                      <tr className="grp">
                        <td colSpan={cols.length + 1}>{label}</td>
                      </tr>
                      {areas.map((area) => {
                        const isOpen = openAreas.has(area.id);
                        return (
                          <Fragment key={area.id}>
                            <tr className="modrow">
                              <td>
                                <button
                                  type="button"
                                  className="prl-cmp-open"
                                  aria-expanded={isOpen}
                                  onClick={() =>
                                    setOpenAreas((cur) => {
                                      const next = new Set(cur);
                                      if (next.has(area.id)) next.delete(area.id);
                                      else next.add(area.id);
                                      return next;
                                    })
                                  }
                                >
                                  <ChevronRight aria-hidden="true" style={{ transform: isOpen ? 'rotate(90deg)' : undefined }} />
                                  {area.label}
                                </button>
                              </td>
                              {cols.map((role) => {
                                const c = areaCounts(area, sets.get(roleIdOf(role)) || new Set());
                                return (
                                  <td key={roleIdOf(role)}>
                                    <LevelTag lv={c.lv} label={c.lv === 'none' ? '—' : LEVEL_LABEL[c.lv]} title={`${c.on} of ${c.tot} on`} />
                                  </td>
                                );
                              })}
                            </tr>
                            {isOpen
                              ? area.sections.map((section) => (
                                  <tr key={section.id} className="sub1">
                                    <td title={section.id}>{section.label}</td>
                                    {cols.map((role) => {
                                      const set = sets.get(roleIdOf(role)) || new Set<string>();
                                      const on = section.leaves.filter((l) => set.has(l.path));
                                      return (
                                        <td key={roleIdOf(role)} title={on.map((l) => l.label).join(', ') || undefined}>
                                          {on.length ? (
                                            <span className="prl-subval">
                                              {on.length === section.leaves.length ? 'All' : `${on.length} of ${section.leaves.length}`}
                                            </span>
                                          ) : (
                                            <span className="prl-subval dash">—</span>
                                          )}
                                        </td>
                                      );
                                    })}
                                  </tr>
                                ))
                              : null}
                          </Fragment>
                        );
                      })}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="pk-foot">
            <Info aria-hidden="true" />
            Hover a cell to see exactly which switches are on. The account owner’s column is your whole plan.
          </div>
        </div>
      )}

      <RoleRulesDrawer open={rulesOpen} onClose={() => setRulesOpen(false)} data={data} />
    </PkPage>
  );
};

export default CompareRoles;
