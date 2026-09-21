/* C1 on the /roles screen: a company's own copy of a role tree.
 *
 * Today every company shares one set of four role definitions, so changing a
 * box for one company would change it for all 82. This screen edits a copy
 * that belongs to the company, made the first time somebody changes anything.
 *
 * The three things it has to show, because a copy that looks like the default
 * is how a company ends up not knowing why its roles behave differently:
 *
 *   - a badge saying how far this role has drifted from the shared default
 *   - "Reset to default", which DELETES the copy rather than re-copying, so
 *     the company starts tracking improvements to the default again
 *   - reserved names refused, using the C14 lane's own list
 *
 * 375px first: one column, 44px rows, the badge wraps under the name.
 */

import { useMemo, useState } from 'react';
import {
  checkRoleName,
  diffFromDefault,
  differenceBadge,
  editCompanyTree,
  readLeaf,
  resetToDefault,
  RoleTreeRow,
  treeInForce,
} from '@/lib/per-company-role-tree';

export interface LeafSpec {
  /** `plan_features.monitoring.action.listen` */
  path: string;
  label: string;
  /** One line, plain English, on what ticking it actually allows. */
  meaning?: string;
}

export interface RoleTreeEditorProps {
  companyUuid: string;
  roleName: string;
  rows: RoleTreeRow[];
  leaves: LeafSpec[];
  /** Persist an upserted row. */
  onSave: (row: RoleTreeRow) => void;
  /** Persist a deletion — back to tracking the shared default. */
  onReset: (row: RoleTreeRow) => void;
  /** Every role name this company already has, for the duplicate check. */
  existingNames?: string[];
  readOnly?: boolean;
  /** True only once the server reads per-company rows. Ships false. */
  enforced?: boolean;
  /** The rename box validates a name; it does not save one. Off by default so
      no screen mounts a field that looks like it saves and does not — the real
      rename is the role form, which refuses the same reserved names. */
  showRename?: boolean;
}

export function RoleTreeEditor({
  companyUuid,
  roleName,
  rows,
  leaves,
  onSave,
  onReset,
  existingNames = [],
  readOnly = false,
  enforced = false,
  showRename = false,
}: RoleTreeEditorProps) {
  const [renaming, setRenaming] = useState('');
  /* One editor per role on a page, so the label and its input must not collide. */
  const renameId = `role-rename-${String(roleName).replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`;

  const { row, source } = useMemo(() => treeInForce(rows, companyUuid, roleName), [rows, companyUuid, roleName]);
  const shared = useMemo(() => treeInForce(rows, 'PREDEFINED', roleName).row, [rows, roleName]);
  const diffs = useMemo(
    () => (source === 'company-copy' ? diffFromDefault(shared?.permission, row?.permission) : []),
    [source, shared, row],
  );
  const badge = differenceBadge(diffs);
  const nameProblem = renaming ? checkRoleName(renaming, existingNames.filter((n) => n !== roleName)) : null;

  if (!row) return <p className="text-[12px] text-[var(--ink-4)]">There is no role called {roleName}.</p>;

  const toggle = (path: string, next: boolean) => {
    const result = editCompanyTree(rows, companyUuid, roleName, path, next);
    /* An edit that changes nothing writes nothing, so a company does not stop
       tracking the shared default because somebody clicked a box twice. */
    if (result.row) onSave(result.row);
  };

  return (
    <section className="flex w-full flex-col gap-3">
      <header className="flex flex-col gap-1">
        <h3 className="text-[15px] font-medium">{roleName}</h3>
        {source === 'shared-default' ? (
          <span className="text-[11px] text-[var(--ink-4)]">
            Using the standard definition. Change anything below and your company gets its own
            copy, which stops changing when ours does.
          </span>
        ) : (
          <span className="text-[11px] text-[var(--ink-4)]">
            Your company&rsquo;s own copy{badge ? ` · ${badge}` : ''}
          </span>
        )}
      </header>

      <ul className="flex list-none flex-col gap-1 p-0">
        {leaves.map((leaf) => {
          const value = readLeaf(row.permission, leaf.path) === true;
          const drifted = diffs.some((d) => d.path === leaf.path);
          return (
            <li key={leaf.path}>
              <label className="flex min-h-[44px] w-full items-start gap-2 rounded-md px-2 py-2 text-[14px]">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={value}
                  disabled={readOnly}
                  onChange={(event) => toggle(leaf.path, event.target.checked)}
                />
                <span className="flex-1">
                  {leaf.label}
                  {drifted ? (
                    <span className="ml-2 rounded-sm px-1 text-[10px] text-[var(--ink-4)]">changed</span>
                  ) : null}
                  {leaf.meaning ? (
                    <span className="block text-[11px] text-[var(--ink-4)]">{leaf.meaning}</span>
                  ) : null}
                </span>
              </label>
            </li>
          );
        })}
      </ul>

      {source === 'company-copy' && !readOnly ? (
        <button
          type="button"
          className="min-h-[44px] self-start rounded-md border border-[var(--line-2)] px-3 text-[13px]"
          onClick={() => { const r = resetToDefault(rows, companyUuid, roleName); if (r.deleteRow) onReset(r.deleteRow); }}
        >
          Reset to the standard definition
        </button>
      ) : null}

      {showRename && !readOnly ? (
        <div className="flex flex-col gap-1">
          <label className="text-[12px] text-[var(--ink-3)]" htmlFor={renameId}>
            Rename this role
          </label>
          <input
            id={renameId}
            className="min-h-[44px] rounded-md border border-[var(--line-2)] px-3 text-[14px]"
            value={renaming}
            maxLength={40}
            aria-invalid={!!nameProblem}
            aria-describedby={nameProblem ? `${renameId}-problem` : undefined}
            onChange={(event) => setRenaming(event.target.value)}
          />
          {nameProblem ? (
            <span id={`${renameId}-problem`} role="alert" className="text-[12px]">
              {nameProblem.message}
            </span>
          ) : null}
        </div>
      ) : null}

      {!enforced ? (
        <p className="text-[12px] text-[var(--ink-4)]">
          <strong>Takes effect after the next release.</strong> The live server still reads one
          shared definition for every company, so a change here is stored and not yet obeyed.
        </p>
      ) : null}
    </section>
  );
}

export default RoleTreeEditor;
