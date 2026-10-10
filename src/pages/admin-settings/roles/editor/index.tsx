/* The role editor, as a full page (the prototype's scrEdit and its new-role
 * wizard), replacing the 900-px dialog.
 *
 *   /admin-settings/roles/new            new role, 4 steps
 *   /admin-settings/roles/new?from=<id>  copy of a role, same 4 steps
 *   /admin-settings/roles/<id>           edit a custom role; view a built-in
 *
 * WHAT IS SAVED
 *
 * Exactly what the old dialog sent to upsertCustomRole:
 *
 *   { name, description, permission: { plan_features: <tree> }, role_uuid, uuid? }
 *
 * — the name and description through the same yup schema (so the same
 * sanitising and refusals), the tree edited by path from the role's own
 * extracted tree, and the parent built-in role the same way the old form
 * resolved it (role-parent.ts). A copy carries no uuid, so it is a new role.
 */
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { useBlocker, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as yup from 'yup';
import {
  AlertTriangle,
  Building2,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  Headset,
  Info,
  Layers,
  Lock,
  Search,
  Settings,
  Trash2,
  User,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { assignRoleBulkUsers, upsertCustomRole, userRolesList } from '@/services/api';
import { handleAlert } from '@/lib/utils';
import { invalidateRoleLists } from '@/lib/role-list-cache';
import { invalidateGlobalUsersDirectory } from '@/lib/invalidate-global-users-directory';
import { extractPlanFeatures } from '@/hooks/rbac';
import { PkPage } from '@/components/mcm/people-kit';
import { ROLE_DESCRIPTION_MAX_LENGTH, ROLE_NAME_MAX_LENGTH, UPSERT_ROLE_SCHEMA } from '../add-new-role/schema';
import { BLANK_PARENT, systemRoleUuid, normaliseRoleKey } from '../add-new-role/role-parent';
import { roleDisplayDescription } from '../role-names';
import { diffSets, groupByArea, onSet, outsidePlan, type Tree } from '../role-areas';
import {
  OWNER_ROW_ID,
  PrlModal,
  ROLES_PATH,
  initialsOf,
  isOwnerRow,
  isSystemRow,
  parentKeyOf,
  reachOfKey,
  roleIdOf,
  roleName,
  useRolesData,
  type Role,
  type RolesData,
} from '../roles-shared';
import { DeleteRoleModal } from '../delete-role-modal';
import { PermissionBoard } from './permission-board';

/* The built-in roles offered as starting points, most access first. The owner
   is never one: copying its parent would make a second account owner. */
const START_FROM_ORDER = ['MANAGER', 'SUB-ADMIN', 'AGENT'] as const;

/* The prototype's "Reach — whose records this role covers", made real. A
   role's reach is not stored on the role: it follows the built-in role it is
   saved under (lib/role-model ROLE_REACH), so choosing a reach chooses that
   parent. The two reaches the server has no parent for are shown, and say
   why they can't be picked, rather than quietly saving something else. */
interface ReachChoice {
  id: string;
  label: string;
  icon: LucideIcon;
  /** The built-in role this reach is saved under; null when none exists. */
  key: string | null;
  /** Why it can't be chosen, when key is null. */
  why?: string;
}
const REACH_CHOICES: ReachChoice[] = [
  { id: 'own', label: 'Only themselves', icon: User, key: 'AGENT' },
  {
    id: 'cc',
    label: 'Contact centres',
    icon: Headset,
    key: null,
    why: 'Coming soon. The server has no contact-centre reach yet; choose Groups for the groups they look after.',
  },
  { id: 'group', label: 'Groups', icon: Users, key: 'SUB-ADMIN' },
  { id: 'location', label: 'Locations', icon: Building2, key: 'MANAGER' },
  {
    id: 'company',
    label: 'Whole company',
    icon: Layers,
    key: null,
    why: 'Only the Account owner reaches the whole company. Choose Locations, then widen a person to every office on Admin scope.',
  },
];
const BLANK = '__blank__';

type Values = { name: string; description: string };
type Errors = Partial<Record<keyof Values, string>>;

const validate = async (values: Values): Promise<{ values?: Values; errors: Errors }> => {
  try {
    const cast = (await UPSERT_ROLE_SCHEMA.validate(values, { abortEarly: false })) as Values;
    return { values: { name: cast.name, description: cast.description }, errors: {} };
  } catch (err) {
    const errors: Errors = {};
    if (err instanceof yup.ValidationError) {
      err.inner.forEach((e) => {
        const key = e.path as keyof Values;
        if (key && !errors[key] && e.message) errors[key] = e.message;
      });
    }
    return { errors };
  }
};

/* A built-in's display description uses a colon and dashes, which today's
   description rule refuses; a copy starts from a version the rule accepts
   so Continue is not refused on a sentence nobody typed. */
const copyableDescription = (text: string): string =>
  text
    .replace(/\s*[:;]\s*/g, ', ')
    .replace(/[—–]/g, '-')
    .replace(/[^A-Za-z0-9\s.,()_\-#&/]/g, '')
    .replace(/^[^A-Za-z0-9]+/, '')
    .slice(0, ROLE_DESCRIPTION_MAX_LENGTH);

/* Same idea for the name: "Copy of" plus only what the name rule accepts. */
const copyableName = (text: string): string =>
  text
    .replace(/[^A-Za-z0-9 ._-]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, ROLE_NAME_MAX_LENGTH);

const sameName = (roles: Role[], name: string, exceptId?: string) => {
  const wanted = name.trim().toLowerCase();
  if (!wanted) return false;
  return roles.some(
    (role) =>
      roleIdOf(role) !== exceptId &&
      (roleName(role).trim().toLowerCase() === wanted || String(role.name || '').trim().toLowerCase() === wanted),
  );
};

/* Leaving with something unsaved asks first — the prototype's "discard"
   step — for in-app links as well as the page's own buttons. */
const useLeaveGuard = (dirty: boolean) => {
  const allow = useRef(false);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty && !allow.current && currentLocation.pathname !== nextLocation.pathname,
  );
  return {
    blocker,
    /** Navigate without asking (after a save). */
    release: () => {
      allow.current = true;
    },
  };
};

const DiscardModal = ({
  blocker,
  changes,
}: {
  blocker: ReturnType<typeof useBlocker>;
  changes: number;
}) => (
  <PrlModal
    open={blocker.state === 'blocked'}
    onClose={() => blocker.reset?.()}
    title="Leave without saving?"
    testId="discard-modal"
    footer={
      <>
        <button type="button" className="pk-btn" onClick={() => blocker.reset?.()}>
          Keep editing
        </button>
        <button type="button" className="pk-btn dangerfill" onClick={() => blocker.proceed?.()}>
          Leave and lose them
        </button>
      </>
    }
  >
    <p className="prl-p">
      You have {changes} unsaved change{changes === 1 ? '' : 's'} to this role.
    </p>
  </PrlModal>
);

const Field = ({
  id,
  label,
  required,
  counter,
  error,
  children,
}: {
  id: string;
  label: string;
  required?: boolean;
  counter?: string;
  error?: string;
  children: ReactNode;
}) => (
  <div className="prl-field">
    <label className="prl-fl" htmlFor={id}>
      {label} {required ? <span className="prl-req">*</span> : null}
      {counter ? <span className="prl-cc">{counter}</span> : null}
    </label>
    {children}
    {error ? (
      <div className="prl-ferr" role="alert">
        {error}
      </div>
    ) : null}
  </div>
);

/* ------------------------------------------------------------------ */
/* Edit / view                                                         */
/* ------------------------------------------------------------------ */

const RoleEdit = ({ role, data }: { role: Role; data: RolesData }) => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const owner = isOwnerRow(role);
  const system = isSystemRow(role);
  const readOnly = system || owner;
  const id = roleIdOf(role);

  const openedName = owner || system ? roleName(role) : String(role.name || '').slice(0, ROLE_NAME_MAX_LENGTH);
  const openedDesc = roleDisplayDescription(role.name, role.description).slice(0, ROLE_DESCRIPTION_MAX_LENGTH) ||
    (system ? '' : String(role.description || '').slice(0, ROLE_DESCRIPTION_MAX_LENGTH));
  const originalTree = useMemo(() => data.treeOf(role), [data, role]);
  const originalSet = useMemo(() => onSet(data.model, originalTree), [data.model, originalTree]);

  const [name, setName] = useState(openedName);
  const [description, setDescription] = useState(String(role.description || '').slice(0, ROLE_DESCRIPTION_MAX_LENGTH));
  const [tree, setTree] = useState<Tree>(() => structuredClone(originalTree));
  const [setupOpen, setSetupOpen] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [preview, setPreview] = useState(false);
  const [holdersOpen, setHoldersOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const set = useMemo(() => onSet(data.model, tree), [data.model, tree]);
  const diff = useMemo(() => diffSets(data.model, originalSet, set), [data.model, originalSet, set]);
  const metaChanged = !readOnly && (name !== openedName || description !== String(role.description || '').slice(0, ROLE_DESCRIPTION_MAX_LENGTH));
  const changeCount = readOnly ? 0 : diff.added.length + diff.removed.length + (metaChanged ? 1 : 0);
  const { blocker, release } = useLeaveGuard(changeCount > 0);

  const holders = data.holdersOf(role);
  const count = data.countOf(role);
  const gate = parentKeyOf(role, data.roles);
  const reach = reachOfKey(gate);

  const { mutate: save, isPending: saving } = useMutation({
    mutationFn: upsertCustomRole,
    onSuccess: (res: any) => {
      handleAlert({ text: res?.data?.data?.message || 'Custom role updated successfully!', type: 'success' });
      invalidateRoleLists(queryClient);
      queryClient.invalidateQueries({ queryKey: ['rolesAuditLog'] });
      release();
      navigate(ROLES_PATH);
    },
  });

  const openPreview = async () => {
    const result = await validate({ name, description });
    setErrors(result.errors);
    if (!result.values) setSetupOpen(true);
    setPreview(true);
  };

  const confirmSave = async () => {
    const result = await validate({ name, description });
    if (!result.values) {
      setErrors(result.errors);
      return;
    }
    /* An edited role keeps its own parent (custom_roles.role_uuid). */
    const role_uuid = String(role.role_uuid || '');
    if (!role_uuid) {
      handleAlert({
        text: 'This role has no built-in role saved under it, so it cannot be saved.',
        type: 'error',
      });
      return;
    }
    setPreview(false);
    save({
      name: result.values.name,
      description: result.values.description,
      permission: { plan_features: tree },
      role_uuid,
      ...(role.uuid ? { uuid: role.uuid } : {}),
    });
  };

  const eyebrow = owner ? 'Built-in role · owner' : system ? 'Built-in role' : 'Custom role';
  const outside = outsidePlan(data.model, set);

  return (
    <PkPage className="prl-editing" testId="role-editor">
      <div className="prl-edhead">
        <button type="button" className="pk-ib" aria-label="Back to roles" title="Back to roles" onClick={() => navigate(ROLES_PATH)}>
          <ChevronLeft aria-hidden="true" />
        </button>
        <div className="prl-edt">
          <p className="prl-eyebrow">{eyebrow}</p>
          <h1>{readOnly ? roleName(role) : name || roleName(role)}</h1>
          <p className="prl-edsub">
            {count === undefined
              ? 'Head count not available'
              : `${count} ${count === 1 ? 'person holds' : 'people hold'} this role`}
          </p>
        </div>
        <span className="prl-sumline">
          {set.size} / {data.model.leaves.length} on
        </span>
        <div className="prl-edact">
          {!owner ? (
            <button
              type="button"
              className="pk-ib"
              title="Copy to a new role"
              aria-label="Copy to a new role"
              onClick={() => navigate(`${ROLES_PATH}/new?from=${encodeURIComponent(id)}`)}
            >
              <Copy aria-hidden="true" />
            </button>
          ) : null}
          <button type="button" className="pk-ib" title="Who holds it" aria-label="Who holds it" onClick={() => setHoldersOpen(true)}>
            <Eye aria-hidden="true" />
          </button>
          {!system ? (
            <button type="button" className="pk-ib danger" title="Delete role" aria-label="Delete role" onClick={() => setDeleting(true)}>
              <Trash2 aria-hidden="true" />
            </button>
          ) : null}
          <span className="prl-vsep" />
          <span className="prl-st2" data-testid="change-count">
            {readOnly ? (
              'Read only'
            ) : (
              <>
                <b className={changeCount ? 'warn' : ''}>
                  {changeCount} change{changeCount === 1 ? '' : 's'}
                </b>
                {changeCount ? ' · not saved' : ' · nothing to save'}
              </>
            )}
          </span>
          <button type="button" className="pk-btn" onClick={() => navigate(ROLES_PATH)}>
            {readOnly ? 'Close' : 'Cancel'}
          </button>
          {readOnly ? null : (
            <button type="button" className="pk-btn primary" disabled={!changeCount || saving} onClick={openPreview}>
              <Check aria-hidden="true" />
              {saving ? 'Saving…' : 'Save role'}
            </button>
          )}
        </div>
      </div>

      {readOnly ? (
        <div className={`pk-note ${owner ? 'info' : 'info'}`} role="note">
          {owner ? <Lock aria-hidden="true" /> : <Info aria-hidden="true" />}
          <div>
            {owner ? (
              <>
                <b>The account owner always has everything your plan includes.</b> Only the server decides
                what ADMIN can do, so nothing here can be switched off, copied or given to someone else.
              </>
            ) : (
              <>
                <b>Built-in roles can’t be changed.</b> This one is shared by every company on the platform,
                so changing it would change it for all of them. Copy it to make your own version.
              </>
            )}
          </div>
        </div>
      ) : null}

      <PermissionBoard
        model={data.model}
        tree={tree}
        onChange={setTree}
        readOnly={readOnly}
        summary={{ gate, reach: reach?.n, holders: count, isOwner: owner }}
        top={
          <div className={`pk-card prl-setup${setupOpen ? ' open' : ''}`}>
            <button type="button" className="prl-setuph" aria-expanded={setupOpen} onClick={() => setSetupOpen((v) => !v)}>
              <span className="prl-st">
                <Settings aria-hidden="true" />
                Role setup
              </span>
              {!setupOpen ? (
                <span className="prl-sm2b">
                  <b>{(readOnly ? roleName(role) : name) || 'Untitled role'}</b>
                  {gate ? (
                    <>
                      <span>·</span>
                      <span>
                        behaves as <span className="prl-mono">{gate}</span>
                      </span>
                    </>
                  ) : null}
                  {reach ? <span className="pk-tag">{reach.n}</span> : null}
                </span>
              ) : null}
              <span className="prl-chev2">
                <ChevronRight aria-hidden="true" />
              </span>
            </button>
            {setupOpen ? (
              <div className="prl-setupb">
                {readOnly ? (
                  <p className="prl-p">{openedDesc || 'No description.'}</p>
                ) : (
                  <div className="prl-srow2">
                    <Field id="prl-rn" label="Role name" required error={errors.name}>
                      <input
                        id="prl-rn"
                        className={`prl-inp${errors.name ? ' bad' : ''}`}
                        value={name}
                        maxLength={ROLE_NAME_MAX_LENGTH}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="For example: Night shift lead"
                      />
                      {sameName(data.roles, name, id) ? (
                        <div className="prl-hint warn">Another role already has this name.</div>
                      ) : null}
                    </Field>
                    <Field
                      id="prl-rd"
                      label="Description"
                      required
                      counter={`${description.length}/${ROLE_DESCRIPTION_MAX_LENGTH}`}
                      error={errors.description}
                    >
                      <textarea
                        id="prl-rd"
                        className={`prl-inp${errors.description ? ' bad' : ''}`}
                        value={description}
                        maxLength={ROLE_DESCRIPTION_MAX_LENGTH}
                        rows={3}
                        onChange={(e) => setDescription(e.target.value)}
                        placeholder="What is this role for?"
                      />
                    </Field>
                  </div>
                )}
                <div className="prl-rdesc">
                  {gate ? (
                    <span className="pk-tag acc" title="Every role carries one of the stored words underneath. The server still checks that word on some routes, so a custom role behaves like its parent there.">
                      Behaves as <span className="prl-mono">{gate}</span>
                    </span>
                  ) : null}
                  {reach ? (
                    <span>
                      <b>{reach.n}</b> — {reach.d}.
                    </span>
                  ) : null}
                </div>
                <p className="prl-hint">
                  Reach is not part of a role: which locations or groups a location or group admin covers is
                  set <b>per person</b> on Admin scope.
                </p>
              </div>
            ) : null}
          </div>
        }
      />

      <PrlModal
        open={preview}
        onClose={() => setPreview(false)}
        title="Before you save"
        wide
        testId="preview-modal"
        footer={
          <>
            <button type="button" className="pk-btn" onClick={() => setPreview(false)}>
              Back to editing
            </button>
            <button
              type="button"
              className="pk-btn primary"
              disabled={Boolean(errors.name || errors.description) || saving}
              onClick={confirmSave}
            >
              <Check aria-hidden="true" />
              Save role
            </button>
          </>
        }
      >
        <ChangeSummary
          data={data}
          errors={errors}
          empty={!set.size}
          outside={outside.length}
          duplicate={sameName(data.roles, name, id)}
          lead={
            count
              ? `${count} ${count === 1 ? 'person' : 'people'}${holders.length ? ` (${holders.slice(0, 5).map((p) => p.name).join(', ')}${holders.length > 5 ? '…' : ''})` : ''} see this the next time they open the app. Nobody is told, so anything you remove simply stops being there for them.`
              : 'Nobody holds this role yet, so nothing changes for anyone today.'
          }
          details={[
            ...(name !== openedName ? [['Name', `${openedName || '—'} → ${name}`] as [string, string]] : []),
            ...(description !== String(role.description || '').slice(0, ROLE_DESCRIPTION_MAX_LENGTH)
              ? [['Description', 'changed'] as [string, string]]
              : []),
          ]}
          added={diff.added}
          removed={diff.removed}
        />
      </PrlModal>

      <HoldersModal open={holdersOpen} onClose={() => setHoldersOpen(false)} role={role} data={data} />
      <DeleteRoleModal
        role={deleting ? role : null}
        data={data}
        onClose={() => setDeleting(false)}
        onDeleted={() => {
          release();
          navigate(ROLES_PATH);
        }}
      />
      <DiscardModal blocker={blocker} changes={changeCount} />
    </PkPage>
  );
};

/** The preview's body: warnings, who is affected, and the switches that
    change, grouped by area. */
const ChangeSummary = ({
  data,
  errors,
  empty,
  outside,
  duplicate,
  lead,
  details,
  added,
  removed,
}: {
  data: RolesData;
  errors: Errors;
  empty: boolean;
  outside: number;
  duplicate: boolean;
  lead: string;
  details: [string, string][];
  added: string[];
  removed: string[];
}) => (
  <>
    {errors.name || errors.description ? (
      <div className="pk-note bad" role="alert">
        <AlertTriangle aria-hidden="true" />
        <div>
          <b>{errors.name || errors.description}</b> Fix it in Role setup.
        </div>
      </div>
    ) : null}
    {empty ? (
      <div className="pk-note warn" role="note">
        <AlertTriangle aria-hidden="true" />
        <div>
          <b>This role can’t do anything yet.</b> Every switch is off, so someone given it gets only the
          parts of the app no switch controls.
        </div>
      </div>
    ) : null}
    {outside ? (
      <div className="pk-note warn" role="note">
        <AlertTriangle aria-hidden="true" />
        <div>
          <b>
            {outside} {outside === 1 ? 'switch is' : 'switches are'} on that your plan has off.
          </b>{' '}
          They do nothing until the plan includes them.
        </div>
      </div>
    ) : null}
    {duplicate ? (
      <div className="pk-note warn" role="note">
        <AlertTriangle aria-hidden="true" />
        <div>
          <b>Another role already has this name.</b> Two roles with one name are hard to tell apart in
          every list.
        </div>
      </div>
    ) : null}
    <p className="prl-p">{lead}</p>
    {details.length ? (
      <>
        <div className="prl-diffh">Details</div>
        <div className="prl-diffbox">
          {details.map(([k, v]) => (
            <div key={k} className="prl-dl">
              <span>{k}</span>
              <span>{v}</span>
            </div>
          ))}
        </div>
      </>
    ) : null}
    {added.length ? (
      <>
        <div className="prl-diffh plus">Turned on ({added.length})</div>
        {groupByArea(data.model, added).map(([area, leaves]) => (
          <div key={area} className="prl-diffbox">
            <div className="prl-diffarea">{area}</div>
            {leaves.map((leaf) => (
              <div key={leaf.path} className="prl-dl">
                <span title={leaf.path}>
                  {data.model.sectionOf.get(leaf.path)?.label} › {leaf.label}
                </span>
                <span className="prl-plus">Off → On</span>
              </div>
            ))}
          </div>
        ))}
      </>
    ) : null}
    {removed.length ? (
      <>
        <div className="prl-diffh minus">Turned off ({removed.length})</div>
        {groupByArea(data.model, removed).map(([area, leaves]) => (
          <div key={area} className="prl-diffbox">
            <div className="prl-diffarea">{area}</div>
            {leaves.map((leaf) => (
              <div key={leaf.path} className="prl-dl">
                <span title={leaf.path}>
                  {data.model.sectionOf.get(leaf.path)?.label} › {leaf.label}
                </span>
                <span className="prl-minus">On → Off</span>
              </div>
            ))}
          </div>
        ))}
      </>
    ) : null}
    {!added.length && !removed.length ? <p className="prl-p prl-dim">No switches changed.</p> : null}
    <p className="prl-hint">What the server enforces is listed under Role rules › What the server checks.</p>
  </>
);

const HoldersModal = ({
  open,
  onClose,
  role,
  data,
}: {
  open: boolean;
  onClose: () => void;
  role: Role;
  data: RolesData;
}) => {
  const navigate = useNavigate();
  const holders = data.holdersOf(role);
  return (
    <PrlModal open={open} onClose={onClose} title={`Who holds ${roleName(role)}`} testId="holders-modal">
      {holders.length ? (
        <ul className="prl-holders">
          {holders.map((p) => (
            <li key={p.uuid}>
              <span className="pk-av">{p.initials || initialsOf(p.name)}</span>
              <span className="prl-holder-n">
                <b>{p.name}</b>
                <span>{p.email}</span>
              </span>
              <button
                type="button"
                className="pk-btn sm"
                onClick={() => navigate(`${ROLES_PATH}/check?person=${encodeURIComponent(p.uuid)}`)}
              >
                Check access
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="prl-p">
          {data.peopleLoading ? 'Loading people…' : data.rosterComplete ? 'Nobody holds this role.' : 'Nobody among the people loaded here holds this role.'}
        </p>
      )}
      {!data.rosterComplete && !data.peopleLoading ? (
        <p className="prl-hint">Only the first {data.people.length} people are loaded on this screen.</p>
      ) : null}
    </PrlModal>
  );
};

/* ------------------------------------------------------------------ */
/* New role / copy: the 4-step wizard                                  */
/* ------------------------------------------------------------------ */

const STEPS: [number, string][] = [
  [1, 'Role setup'],
  [2, 'Permissions'],
  [3, 'Assign users'],
  [4, 'Summary'],
];

const RoleWizard = ({ source, data }: { source: Role | null; data: RolesData }) => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { model, roles } = data;

  const builtIns = useMemo(
    () =>
      START_FROM_ORDER.map((key) => roles.find((r) => isSystemRow(r) && normaliseRoleKey(r.name) === key)).filter(
        (r): r is Role => Boolean(r?.role_uuid),
      ),
    [roles],
  );

  const sourceId = source ? roleIdOf(source) : '';
  const initialFrom = source ? sourceId : BLANK;
  const treeForFrom = (from: string): Tree => {
    if (from === BLANK) return {};
    const row = roles.find((r) => roleIdOf(r) === from);
    return row ? structuredClone(extractPlanFeatures(row.permission)) : {};
  };

  const [step, setStep] = useState(1);
  const [maxStep, setMaxStep] = useState(1);
  const copyName = source ? copyableName(`Copy of ${roleName(source)}`) : '';
  const [name, setName] = useState(copyName);
  const [description, setDescription] = useState(
    source ? copyableDescription(roleDisplayDescription(source.name, source.description) || '') : '',
  );
  const [from, setFrom] = useState(initialFrom);
  const [tree, setTree] = useState<Tree>(() => treeForFrom(initialFrom));
  const keyForFrom = (value: string): string => {
    const row = value === BLANK ? null : roles.find((r) => roleIdOf(r) === value) || null;
    return row ? parentKeyOf(row, roles) : BLANK_PARENT;
  };
  const initialReachKey = keyForFrom(initialFrom);
  const [reachKey, setReachKey] = useState<string>(initialReachKey);
  /* Once somebody picks a reach, changing the starting point no longer moves it. */
  const [reachPicked, setReachPicked] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [presetAsk, setPresetAsk] = useState<string | null>(null);
  const [assignIds, setAssignIds] = useState<Set<string>>(new Set());
  const [assignQ, setAssignQ] = useState('');
  const [creating, setCreating] = useState(false);

  const fromRow = from === BLANK ? null : roles.find((r) => roleIdOf(r) === from) || null;
  const gate = reachKey || (fromRow ? parentKeyOf(fromRow, roles) : BLANK_PARENT);
  const reach = reachOfKey(gate);
  const set = useMemo(() => onSet(model, tree), [model, tree]);
  const fromSet = useMemo(() => onSet(model, treeForFrom(from)), [model, from, roles]);
  const switchesChanged = diffSets(model, fromSet, set);
  const dirty =
    Boolean(name.trim() && name !== copyName) ||
    Boolean(!source && description.trim()) ||
    from !== initialFrom ||
    reachKey !== initialReachKey ||
    switchesChanged.added.length + switchesChanged.removed.length > 0 ||
    assignIds.size > 0;
  const { blocker, release } = useLeaveGuard(dirty && !creating);

  /* Owners are never offered: the assign dialog refuses ADMIN too. */
  const candidates = data.people.filter((p) => normaliseRoleKey(p.role) !== 'ADMIN');
  const needle = assignQ.trim().toLowerCase();
  const shownPeople = candidates.filter(
    (p) => !needle || `${p.name} ${p.email} ${p.extension} ${p.roleLabel}`.toLowerCase().includes(needle),
  );

  /* The parent is the built-in role of the chosen reach. A copied role whose
     parent this screen can't name keeps the parent it has. */
  const parentUuid = (): string => {
    const chosen = reachKey ? systemRoleUuid(roles as any, reachKey as any) : '';
    if (chosen) return chosen;
    if (fromRow?.role_uuid) return String(fromRow.role_uuid);
    return systemRoleUuid(roles as any, BLANK_PARENT);
  };
  const builtInName = (key: string): string => {
    const row = roles.find((r) => isSystemRow(r) && normaliseRoleKey(r.name) === key);
    return row ? roleName(row) : key;
  };
  /* A reach this list doesn't offer (a copy saved under Supervisor, say) is
     shown as its own first choice, so the screen never claims a different one. */
  const reachChoices: ReachChoice[] =
    reachKey && !REACH_CHOICES.some((c) => c.key === reachKey)
      ? [{ id: 'kept', label: reachOfKey(reachKey)?.n || 'As the copied role', icon: Lock, key: reachKey }, ...REACH_CHOICES]
      : REACH_CHOICES;

  const goTo = async (n: number) => {
    if (n > 1) {
      const result = await validate({ name, description });
      setErrors(result.errors);
      if (!result.values) {
        setStep(1);
        return;
      }
    }
    setStep(n);
    setMaxStep((m) => Math.max(m, n));
    document.querySelector('.prl-editing')?.scrollTo?.({ top: 0 });
  };

  const changeFrom = (value: string) => {
    if (value === from) return;
    if (switchesChanged.added.length + switchesChanged.removed.length > 0) {
      setPresetAsk(value);
      return;
    }
    setFrom(value);
    setTree(treeForFrom(value));
    if (!reachPicked) setReachKey(keyForFrom(value));
  };

  const create = async () => {
    const result = await validate({ name, description });
    if (!result.values) {
      setErrors(result.errors);
      setStep(1);
      return;
    }
    const role_uuid = parentUuid();
    if (!role_uuid) {
      handleAlert({
        text: 'This company has no built-in role to base a new one on, so the role cannot be saved.',
        type: 'error',
      });
      return;
    }
    setCreating(true);
    try {
      const res: any = await upsertCustomRole({
        name: result.values.name,
        description: result.values.description,
        permission: { plan_features: tree },
        role_uuid,
      });
      handleAlert({ text: res?.data?.data?.message || 'Custom role updated successfully!', type: 'success' });
      invalidateRoleLists(queryClient);
      queryClient.invalidateQueries({ queryKey: ['rolesAuditLog'] });

      if (assignIds.size) {
        /* The new role's id: from the reply if the server sends it, else the
           one custom role in the fresh list with exactly this name. If that is
           not certain, nobody is assigned rather than the wrong role. */
        const reply = res?.data?.data?.result ?? res?.data?.result ?? {};
        let newId = String(reply?.uuid || reply?.role?.uuid || '');
        if (!newId) {
          const fresh: any = await userRolesList({ page: 1, limit: 200 });
          const rows: Role[] = fresh?.data?.data?.result?.rows || [];
          const matches = rows.filter((r) => !isSystemRow(r) && String(r.name || '') === result.values!.name);
          newId = matches.length === 1 ? String(matches[0].uuid || '') : '';
        }
        if (newId) {
          await assignRoleBulkUsers({ role_uuid: newId, users: [...assignIds] });
          invalidateGlobalUsersDirectory(queryClient);
          queryClient.invalidateQueries({ queryKey: ['directoryPeople'] });
          handleAlert({
            text: `${assignIds.size} ${assignIds.size === 1 ? 'person gets' : 'people get'} it the next time they open the app.`,
            type: 'success',
          });
        } else {
          handleAlert({
            text: 'The role was created, but its id did not come back, so nobody was assigned. Use Assign people on the Roles list.',
            type: 'error',
          });
        }
      }
      release();
      navigate(ROLES_PATH);
    } catch (error: any) {
      handleAlert({
        text: error?.response?.data?.message || 'The role could not be created.',
        type: 'error',
      });
    } finally {
      setCreating(false);
    }
  };

  const fromName = fromRow ? roleName(fromRow) : 'Nothing — start empty';
  const assigned = data.people.filter((p) => assignIds.has(p.uuid));
  const startDesc = fromRow
    ? roleDisplayDescription(fromRow.name, fromRow.description)
    : 'Every switch your plan has, all off. Tick only what this role should hold.';

  const header = (
    <div className="prl-edhead">
      <button type="button" className="pk-ib" aria-label="Back to roles" title="Back to roles" onClick={() => navigate(ROLES_PATH)}>
        <ChevronLeft aria-hidden="true" />
      </button>
      <div className="prl-edt">
        <p className="prl-eyebrow">{source ? 'Copy of a role' : 'New custom role'}</p>
        <h1>{name || (source ? 'Copy' : 'New role')}</h1>
      </div>
      <ol className="prl-stepper" aria-label="Steps">
        {STEPS.map(([n, label], i) => {
          const state = step === n ? 'on' : step > n ? 'done' : '';
          return [
            <li key={n}>
              <button
                type="button"
                className={state}
                aria-current={step === n ? 'step' : undefined}
                aria-disabled={(n > maxStep && n !== step) || undefined}
                onClick={() => (n <= maxStep || n === step) && goTo(n)}
              >
                <span className="prl-n">{state === 'done' ? <Check aria-hidden="true" /> : n}</span>
                <span className="prl-sl">{label}</span>
              </button>
            </li>,
            i < STEPS.length - 1 ? <li key={`${n}-bar`} className={`prl-bar${step > n ? ' done' : ''}`} aria-hidden="true" /> : null,
          ];
        })}
      </ol>
      {/* Back and Next in the bar that stays at the top, so they are always in
          reach without a footer pinned over the step's own content. */}
      <div className="prl-edact">
        <button type="button" className="pk-btn" onClick={() => navigate(ROLES_PATH)}>
          Cancel
        </button>
        {step > 1 ? (
          <button type="button" className="pk-btn" aria-label="Previous step" onClick={() => goTo(step - 1)}>
            <ChevronLeft aria-hidden="true" />
            Back
          </button>
        ) : null}
        {step < 4 ? (
          <button
            type="button"
            className="pk-btn primary"
            aria-label={`Next step: ${STEPS[step][1]}`}
            onClick={() => goTo(step + 1)}
          >
            Next
            <ChevronRight aria-hidden="true" />
          </button>
        ) : (
          <button type="button" className="pk-btn primary" aria-label="Create this role" disabled={creating} onClick={create}>
            <Check aria-hidden="true" />
            {creating ? 'Creating…' : 'Create'}
          </button>
        )}
      </div>
    </div>
  );

  let body: ReactNode = null;
  if (step === 1) {
    body = (
      <div className="pk-card prl-stepcard">
        <div className="prl-stepcard-h">
          <h2>Set up the role</h2>
          <p>Name it and pick a starting point. You choose the permissions on the next step.</p>
        </div>
        <div className="prl-stepcard-b">
          <div className="prl-stepgrid">
            <div>
              <h3>Basics</h3>
              <Field id="prl-rn" label="Role name" required error={errors.name}>
                <input
                  id="prl-rn"
                  className={`prl-inp${errors.name ? ' bad' : ''}`}
                  value={name}
                  maxLength={ROLE_NAME_MAX_LENGTH}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="For example: Night shift lead"
                />
                {sameName(roles, name) ? <div className="prl-hint warn">Another role already has this name.</div> : null}
              </Field>
              <Field
                id="prl-rd"
                label="Description"
                required
                counter={`${description.length}/${ROLE_DESCRIPTION_MAX_LENGTH}`}
                error={errors.description}
              >
                <textarea
                  id="prl-rd"
                  className={`prl-inp${errors.description ? ' bad' : ''}`}
                  value={description}
                  maxLength={ROLE_DESCRIPTION_MAX_LENGTH}
                  rows={4}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="What is this role for?"
                />
              </Field>
              <Field id="prl-from" label="Start from">
                <select id="prl-from" className="prl-inp" value={from} onChange={(e) => changeFrom(e.target.value)}>
                  {source && !builtIns.some((r) => roleIdOf(r) === sourceId) ? (
                    <optgroup label="Copied from">
                      <option value={sourceId}>{roleName(source)}</option>
                    </optgroup>
                  ) : null}
                  <optgroup label="Copy a built-in role">
                    {builtIns.map((r) => (
                      <option key={roleIdOf(r)} value={roleIdOf(r)}>
                        {roleName(r)}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Or build it yourself">
                    <option value={BLANK}>Nothing — start empty</option>
                  </optgroup>
                </select>
                <div className="prl-hint">
                  {startDesc ? `${startDesc} ` : ''}Changing this replaces the switches on the next step. The
                  role you copy is not changed.
                </div>
              </Field>
            </div>
            <div>
              <h3>Reach — whose records this role covers</h3>
              <div className="prl-rlist" role="radiogroup" aria-label="Reach">
                {reachChoices.map((choice) => {
                  const Icon = choice.icon;
                  const available = Boolean(choice.key && systemRoleUuid(roles as any, choice.key as any));
                  const selected = Boolean(choice.key) && choice.key === reachKey;
                  const words = choice.key ? reachOfKey(choice.key) : null;
                  const why = choice.key
                    ? available
                      ? ''
                      : `This plan has no ${builtInName(choice.key)} role to save it under.`
                    : choice.why || '';
                  return (
                    <button
                      key={choice.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      aria-disabled={!available || undefined}
                      className={`prl-rchoice${selected ? ' on' : ''}${available ? '' : ' off'}`}
                      onClick={() => {
                        if (!available || !choice.key) return;
                        setReachKey(choice.key);
                        setReachPicked(true);
                      }}
                    >
                      <span className="prl-ri">
                        <Icon aria-hidden="true" />
                      </span>
                      <span className="prl-rt2">
                        <b>
                          {choice.label}
                          {choice.id === 'company' ? <span className="pk-tag warn">Widest reach</span> : null}
                          {!available ? <span className="pk-ro soon">{choice.key ? 'Not on this plan' : 'Not available'}</span> : null}
                        </b>
                        <span className="prl-rd2">
                          {available && words ? `${words.d}. Saved under ${builtInName(choice.key!)}.` : why}
                        </span>
                      </span>
                      <span className="prl-rdot" aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
              <p className="prl-hint">
                Which locations or groups is chosen <b>per person</b> on Admin scope. Behaves as{' '}
                <span className="prl-mono">{gate}</span> on the server: wherever it checks the stored word rather
                than the switches, this role is treated as {gate}.
              </p>
            </div>
          </div>
        </div>
        <div className="prl-stepcard-f">
          <button type="button" className="pk-btn" onClick={() => navigate(ROLES_PATH)}>
            Cancel
          </button>
          <button type="button" className="pk-btn primary" onClick={() => goTo(2)}>
            Continue to permissions
            <ChevronRight aria-hidden="true" />
          </button>
        </div>
      </div>
    );
  } else if (step === 2) {
    body = (
      <PermissionBoard
        model={model}
        tree={tree}
        onChange={setTree}
        summary={{ gate, reach: reach?.n }}
        emptyHint={
          <>
            <b>Nothing is on yet.</b> Go back and pick a starting point, or turn on areas below.
          </>
        }
        bottom={
          <div className="prl-wizf">
            <button type="button" className="pk-btn" onClick={() => goTo(1)}>
              <ChevronLeft aria-hidden="true" />
              Back
            </button>
            <button type="button" className="pk-btn primary" onClick={() => goTo(3)}>
              Continue to assign users
              <ChevronRight aria-hidden="true" />
            </button>
          </div>
        }
      />
    );
  } else if (step === 3) {
    const allShown = shownPeople.length > 0 && shownPeople.every((p) => assignIds.has(p.uuid));
    body = (
      <div className="pk-card prl-stepcard">
        <div className="prl-stepcard-h">
          <h2>Assign users</h2>
          <p>
            Optional — choose who gets this role the moment it is created. You can always assign it to more
            people later from the Roles list.
          </p>
        </div>
        <div className="prl-stepcard-b">
          <div className="prl-etb">
            <label className="pk-sbox">
              <Search aria-hidden="true" />
              <input value={assignQ} onChange={(e) => setAssignQ(e.target.value)} placeholder="Search people" aria-label="Search people" />
            </label>
            <span className="prl-sp" />
            <label className="prl-pc selall">
              <input
                type="checkbox"
                checked={allShown}
                disabled={!shownPeople.length}
                onChange={(e) =>
                  setAssignIds((cur) => {
                    const next = new Set(cur);
                    shownPeople.forEach((p) => (e.target.checked ? next.add(p.uuid) : next.delete(p.uuid)));
                    return next;
                  })
                }
              />
              Select all{needle ? ` (${shownPeople.length} shown)` : ''}
            </label>
          </div>
          <div className="prl-assignlist">
            {data.peopleLoading ? (
              <div className="pk-empty">Loading people…</div>
            ) : shownPeople.length ? (
              shownPeople.map((p) => (
                <label key={p.uuid} className="prl-assignrow">
                  <input
                    type="checkbox"
                    checked={assignIds.has(p.uuid)}
                    onChange={(e) =>
                      setAssignIds((cur) => {
                        const next = new Set(cur);
                        if (e.target.checked) next.add(p.uuid);
                        else next.delete(p.uuid);
                        return next;
                      })
                    }
                  />
                  <span className="pk-av">{p.initials}</span>
                  <span className="prl-holder-n">
                    <b>{p.name}</b>
                    <span>
                      Currently {p.roleLabel}
                      {p.extension ? ` · Ext ${p.extension}` : ''}
                    </span>
                  </span>
                </label>
              ))
            ) : (
              <div className="pk-empty">No matches.</div>
            )}
          </div>
          <div className="pk-note info prl-mt" role="note">
            <Info aria-hidden="true" />
            <div>
              {assignIds.size ? (
                <>
                  <b>
                    {assignIds.size} {assignIds.size === 1 ? 'person' : 'people'} selected.
                  </b>{' '}
                  They get this role the next time they open the app. The account owner is not listed: that
                  role isn’t changed from here.
                </>
              ) : (
                <>
                  <b>Nobody selected.</b> That is fine — the role is still created, just unused until you assign
                  it.
                </>
              )}
            </div>
          </div>
        </div>
        <div className="prl-stepcard-f">
          <button type="button" className="pk-btn" onClick={() => goTo(2)}>
            <ChevronLeft aria-hidden="true" />
            Back
          </button>
          <button type="button" className="pk-btn primary" onClick={() => goTo(4)}>
            Continue to summary
            <ChevronRight aria-hidden="true" />
          </button>
        </div>
      </div>
    );
  } else {
    body = (
      <div className="pk-card prl-stepcard">
        <div className="prl-stepcard-h">
          <h2>Summary</h2>
          <p>Review before creating “{name}”.</p>
        </div>
        <div className="prl-stepcard-b">
          <div className="prl-diffh">Role</div>
          <div className="prl-diffbox">
            <div className="prl-dl">
              <span>Name</span>
              <span>
                <b>{name}</b>
              </span>
            </div>
            {description ? (
              <div className="prl-dl">
                <span>Description</span>
                <span>{description}</span>
              </div>
            ) : null}
            <div className="prl-dl">
              <span>Starts from</span>
              <span>{fromName}</span>
            </div>
            <div className="prl-dl">
              <span>Behaves as</span>
              <span className="prl-mono">{gate}</span>
            </div>
            {reach ? (
              <div className="prl-dl">
                <span>Reach</span>
                <span>{reach.n}</span>
              </div>
            ) : null}
          </div>
          <div className="prl-diffh">Permissions</div>
          <div className="prl-diffbox">
            <div className="prl-dl">
              <span>Switches on</span>
              <span>
                <b>{set.size}</b> of {model.leaves.length}
              </span>
            </div>
            {set.size ? (
              <div className="prl-permscroll">
                {groupByArea(model, [...set]).map(([area, leaves]) => (
                  <div key={area} className="prl-sumarea">
                    <div className="prl-diffarea">{area}</div>
                    <div className="prl-acts2 flat">
                      {leaves.map((leaf) => (
                        <span key={leaf.path} className="prl-pc on ro" title={`Stored as ${leaf.path}`}>
                          <Check aria-hidden="true" className="prl-tick" />
                          {model.sectionOf.get(leaf.path)?.label} › {leaf.label}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="prl-dl">
                <span className="prl-dim">None yet — the role starts with no permissions.</span>
              </div>
            )}
          </div>
          {outsidePlan(model, set).length ? (
            <div className="pk-note warn" role="note">
              <AlertTriangle aria-hidden="true" />
              <div>
                <b>{outsidePlan(model, set).length} switches are on that your plan has off.</b> They do nothing
                until the plan includes them.
              </div>
            </div>
          ) : null}
          <div className="prl-diffh">Assigned to</div>
          <div className="prl-diffbox">
            {assigned.length ? (
              assigned.map((p) => (
                <div key={p.uuid} className="prl-dl">
                  <span>{p.name}</span>
                  <span>
                    {p.roleLabel} → <b>{name}</b>
                  </span>
                </div>
              ))
            ) : (
              <div className="prl-dl">
                <span className="prl-dim">Nobody — the role is created unused.</span>
              </div>
            )}
          </div>
        </div>
        <div className="prl-stepcard-f">
          <button type="button" className="pk-btn" onClick={() => goTo(3)}>
            <ChevronLeft aria-hidden="true" />
            Back
          </button>
          <button type="button" className="pk-btn primary" disabled={creating} onClick={create}>
            <Check aria-hidden="true" />
            {creating ? 'Creating…' : 'Create role'}
          </button>
        </div>
      </div>
    );
  }

  const changes = switchesChanged.added.length + switchesChanged.removed.length + (name ? 1 : 0) + assignIds.size;

  return (
    <PkPage className="prl-editing" testId="role-wizard">
      {header}
      {step === 2 ? body : <div className="prl-one">{body}</div>}
      <PrlModal
        open={Boolean(presetAsk)}
        onClose={() => setPresetAsk(null)}
        title={`Start again from ${presetAsk === BLANK ? 'Nothing' : roleName(roles.find((r) => roleIdOf(r) === presetAsk))}?`}
        testId="preset-modal"
        footer={
          <>
            <button type="button" className="pk-btn" onClick={() => setPresetAsk(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="pk-btn primary"
              onClick={() => {
                if (presetAsk) {
                  setFrom(presetAsk);
                  setTree(treeForFrom(presetAsk));
                  if (!reachPicked) setReachKey(keyForFrom(presetAsk));
                }
                setPresetAsk(null);
              }}
            >
              Replace the switches
            </button>
          </>
        }
      >
        <p className="prl-p">This replaces every switch you have set so far.</p>
      </PrlModal>
      <DiscardModal blocker={blocker} changes={changes} />
    </PkPage>
  );
};

/* ------------------------------------------------------------------ */
/* Route                                                               */
/* ------------------------------------------------------------------ */

const Loading = ({ text }: { text: string }) => (
  <PkPage>
    <div className="pk-empty">{text}</div>
  </PkPage>
);

const RoleEditorPage = () => {
  const { roleId = '' } = useParams();
  const [params] = useSearchParams();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const data = useRolesData();
  const isNew = pathname.replace(/\/+$/, '').endsWith('/roles/new');
  const fromId = params.get('from') || '';

  const findRole = (id: string) =>
    data.roles.find((r) => roleIdOf(r) === id || r.uuid === id || r.role_uuid === id) ||
    (id === OWNER_ROW_ID ? data.roles.find(isOwnerRow) : undefined);

  if (data.isPending) return <Loading text="Loading roles…" />;

  if (isNew) {
    const source = fromId ? findRole(fromId) || null : null;
    if (source && isOwnerRow(source)) {
      return (
        <PkPage>
          <div className="pk-empty">
            <b>The owner role can’t be copied.</b>
            <button type="button" className="pk-btn" onClick={() => navigate(ROLES_PATH)}>
              Back to roles
            </button>
          </div>
        </PkPage>
      );
    }
    return <RoleWizard key={`new-${fromId}`} source={source} data={data} />;
  }

  const role = findRole(decodeURIComponent(roleId));
  if (!role) {
    return (
      <PkPage>
        <div className="pk-empty">
          <b>This role isn’t in your company’s list.</b>
          <span>It may have been deleted.</span>
          <button type="button" className="pk-btn" onClick={() => navigate(ROLES_PATH)}>
            Back to roles
          </button>
        </div>
      </PkPage>
    );
  }
  return <RoleEdit key={roleIdOf(role)} role={role} data={data} />;
};

export default RoleEditorPage;
