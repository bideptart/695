/* Default permissions — what a person should be able to do on their first day.
 *
 * Adding somebody today asks for a role and nothing else, and whatever that role
 * happens to hold is what they get. Nothing in the product ever decided what a
 * role *should* hold, so the roles that ship grant almost the same thing to
 * everybody: an agent's role and an administrator's role differ by two tick
 * boxes out of a hundred and forty, both about call logs. Every other tick box,
 * billing included, is on for both.
 *
 * This screen is where that gets decided. For each kind of person it works out
 * the permissions they should start with, says why each group of capabilities
 * sits where it does, shows how far the company's current role is from that, and
 * offers to write it down as a role that can then be picked when adding people.
 *
 * The rules and the reasoning live in `lib/role-permission-defaults.ts` with
 * their own tests. This file is only the part somebody touches.
 *
 * Two things it is careful to be honest about, because an administrator who
 * believes otherwise would find out the wrong way:
 *
 *   How far a permission really reaches. This page used to deny the server
 *   check outright — the exact wording is kept as `WITHDRAWN_APP_ONLY_CLAIM` in
 *   `lib/server-enforcement-truth.ts`, in one place so a search for it finds
 *   the correction rather than a copy. The server does check, for fifty-one
 *   keys, and saying otherwise made a tighter role look like decoration. The
 *   card's sentence now comes from that same module, measured on the live host
 *   and dated, because both of these are server settings that can move without
 *   a website release.
 *
 *   A permission applies to the whole company. There is no column saying which
 *   office or team somebody looks after, so "manager" here means the routing of
 *   every team rather than of theirs. See Admin scope next door, which records
 *   the missing half.
 */

import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, KeyRound, LayoutGrid, ShieldCheck, User } from 'lucide-react';

import Loader from '@/components/custom/loader';
import { PkHead, PkNote, PkPage } from '@/components/mcm/people-kit';
import { PERMISSIONS_ARE_CHECKED_NOTE } from '@/lib/server-enforcement-truth';
import { AreaNav } from '@/pages/admin-settings/roles/area-nav';
import { EnforcementNote, PaxCard, PaxRow } from '@/pages/admin-settings/roles/access-control/access-parts';
import { extractPlanFeatures, useCompanyFeatures } from '@/hooks/rbac';
import { handleAlert } from '@/lib/utils';
import {
  COMPANY_DEFAULTS_QUERY_KEY,
  fetchCompanyDefaults,
  saveCompanyDefaults,
} from '@/lib/company-defaults';
import { buildCompanySectionSave, companySaveGate } from '@/lib/company-settings-save';
import { templateList, upsertCustomRole, userRolesList } from '@/services/api';
import {
  ROLE_TEMPLATES_KEY,
  readRoleTemplates,
  setRoleTemplate,
  type RoleTemplateMap,
  type StarterTemplate,
} from '@/lib/role-templates';
import { invalidateRoleLists } from '@/lib/role-list-cache';
import { withWorkdayGroup } from '@/lib/workday-permissions';
import {
  NEW_PERSON_ROLE_KEY,
  PER_PERSON_GAPS,
  TIER_ORDER,
  buildDefaultPermission,
  comparePermissions,
  readNewPersonRole,
  tierForRoleName,
  tierInfo,
  type RoleTier,
} from '@/lib/role-permission-defaults';

/** A role as the platform's list hands it back. */
interface PlatformRole {
  uuid?: string;
  role_uuid?: string;
  name?: string;
  description?: string;
  company_uuid?: string;
  type?: string;
  permission?: unknown;
}

const isSystemRole = (role: PlatformRole) => role?.company_uuid === 'PREDEFINED';

/* The id a role travels under. A custom role is identified by its own uuid and a
   system role by its `role_uuid`, and the two role pickers already in the
   product both branch on `type` — so this one does too, or the id saved here
   would not match the one the Add person form looks for. */
const roleIdOf = (role: PlatformRole): string =>
  String((String(role?.type || '').toLowerCase() === 'custom' ? role?.uuid : role?.role_uuid) || '');

/* The name the recommended role is written down under. It is deliberately not
   the system role's own name: a company that already has "MANAGER" should end up
   with a second, tighter role beside it rather than a silent replacement they
   cannot undo. */
const suggestedName = (tier: RoleTier) => tierInfo(tier).label;

const DefaultPermissionsPage = () => {
  const queryClient: any = useQueryClient();
  const { companyPlanFeatures } = useCompanyFeatures();
  const [chosenRole, setChosenRole] = useState<string>('');
  const [openTier, setOpenTier] = useState<RoleTier | null>(null);

  const { data: roles = [], isLoading: rolesLoading } = useQuery({
    queryKey: ['useRolesListQueryFn'],
    queryFn: () => userRolesList({}),
    select: (res: any) => (res?.data?.data?.result?.rows || []) as PlatformRole[],
  });

  const {
    data: stored,
    isLoading: storedLoading,
    isError: storedFailed,
  } = useQuery({
    queryKey: COMPANY_DEFAULTS_QUERY_KEY,
    queryFn: fetchCompanyDefaults,
  });

  useEffect(() => {
    setChosenRole(readNewPersonRole((stored as any)?.settings?.[NEW_PERSON_ROLE_KEY]));
    setRoleTemplates(readRoleTemplates((stored as any)?.settings?.[ROLE_TEMPLATES_KEY]));
  }, [stored]);

  /* Which settings template a person on each role starts with (audit row 9.6).
     Stored beside the role choice above; read by the Add person form, which
     sends the template's settings along for each person whose role has one. */
  const [roleTemplates, setRoleTemplates] = useState<RoleTemplateMap>({});
  const { data: starterTemplates = [] } = useQuery({
    queryKey: ['templateListQuery'],
    queryFn: () => templateList({ page: 1, limit: 1000, filters: [], search: '' }),
    select: (res: any) => (res?.data?.data?.result?.rows || []) as StarterTemplate[],
  });
  const templateOptions = useMemo(
    () => (starterTemplates as StarterTemplate[]).map((tpl) => ({ label: tpl.name || 'Unnamed template', value: tpl.uuid })),
    [starterTemplates],
  );

  /* Every default is measured against the company's own plan, so a company that
     has not bought a feature never sees a recommendation that claims to grant
     it. */
  const plan = useMemo(
    () => withWorkdayGroup(extractPlanFeatures(companyPlanFeatures)),
    [companyPlanFeatures],
  );

  const defaults = useMemo(
    () =>
      TIER_ORDER.map((tier) => ({
        tier,
        info: tierInfo(tier),
        result: buildDefaultPermission(plan, tier),
      })),
    [plan],
  );

  /* The company's own role for each kind of person, matched on the name the
     platform uses. A company role with a name of its own is left alone — a wrong
     guess here would propose the wrong permissions for real people. */
  const roleForTier = useMemo(() => {
    const map = new Map<RoleTier, PlatformRole>();
    (roles as PlatformRole[]).forEach((role) => {
      // A role already written down by this screen wins over the system one.
      const tier = tierForRoleName(role?.name);
      if (!tier) return;
      const existing = map.get(tier);
      if (!existing || (isSystemRole(existing) && !isSystemRole(role))) map.set(tier, role);
    });
    return map;
  }, [roles]);

  const roleOptions = useMemo(
    () =>
      (roles as PlatformRole[]).map((role) => ({
        label: `${role?.name || 'Unnamed role'}${isSystemRole(role) ? ' (system)' : ''}`,
        value: roleIdOf(role),
      })),
    [roles],
  );

  const chosen = roleOptions.find((option) => option.value === chosenRole) || null;

  const { mutate: saveCompany, isPending: savingCompany } = useMutation({
    mutationFn: saveCompanyDefaults,
    onSuccess: () => {
      handleAlert({ text: 'Saved. New people will start on this role.', type: 'success' });
      queryClient.invalidateQueries({ queryKey: COMPANY_DEFAULTS_QUERY_KEY });
    },
  });

  /* Both saves below go through `buildCompanySectionSave`, which refuses to
     build a payload at all when the company record failed to load, and which
     names the one key being written.

     Spreading the loaded settings and sending them back was not enough. Without
     an `only` list `saveCompanyDefaults` writes the WHOLE blob from this
     screen's copy of it, so an admin with Holidays open in another tab had each
     save undo the other. And when the read errored, `stored` was undefined, the
     spread was empty, and one click sent a company record consisting of this
     single key — which on the template store replaces everything a company had
     saved. This screen had no error state, so nothing stopped that. */
  const gate = companySaveGate({
    loading: storedLoading,
    loadFailed: storedFailed,
    saving: savingCompany,
  });

  const persistSection = (key: string, value: unknown) => {
    const built = buildCompanySectionSave({
      loaded: stored as any,
      loadFailed: storedFailed,
      only: [key],
      values: { [key]: value },
    });
    if (!built.ok) {
      handleAlert({ text: built.reason, type: 'error' });
      return;
    }
    saveCompany(built.payload);
  };

  const persistRoleTemplates = () => persistSection(ROLE_TEMPLATES_KEY, roleTemplates);

  const persistChosenRole = (next: string) => persistSection(NEW_PERSON_ROLE_KEY, next);

  const { mutate: writeRole, isPending: writingRole } = useMutation({
    mutationFn: upsertCustomRole,
    onSuccess: () => {
      handleAlert({ text: 'Role saved. It can now be picked when adding people.', type: 'success' });
      invalidateRoleLists(queryClient);
    },
  });

  /* Writing a recommendation down needs a system role to base it on, which is
     what the platform's own upsert expects. The one whose name matches this kind
     of person is used where there is one, and the first system role otherwise. */
  const baseRoleUuid = (tier: RoleTier): string => {
    const system = (roles as PlatformRole[]).find(
      (role) => isSystemRole(role) && tierForRoleName(role?.name) === tier,
    );
    const fallback = (roles as PlatformRole[]).find(isSystemRole);
    return String(system?.role_uuid || fallback?.role_uuid || '');
  };

  const applyDefault = (tier: RoleTier) => {
    const entry = defaults.find((item) => item.tier === tier);
    const base = baseRoleUuid(tier);
    if (!entry || !base) {
      handleAlert({
        text: 'This company has no system role to base a new one on, so it cannot be written down here.',
        type: 'error',
      });
      return;
    }

    const existing = roleForTier.get(tier);
    const target = existing && !isSystemRole(existing) ? existing : null;

    writeRole({
      name: target?.name || suggestedName(tier),
      description: entry.info.description,
      permission: { plan_features: entry.result.permission },
      role_uuid: base,
      ...(target?.uuid ? { uuid: target.uuid } : {}),
    });
  };

  const loading = rolesLoading || storedLoading;

  /* The line under the picker: what the chosen role is for. Taken from the
     kind of person its name means where it means one, otherwise from the
     role's own description; nothing is said about a role we cannot read. */
  const chosenPlatformRole = (roles as PlatformRole[]).find((role) => roleIdOf(role) === chosenRole) || null;
  const chosenTier = chosenPlatformRole ? tierForRoleName(chosenPlatformRole.name) : null;
  const chosenReason = chosenTier
    ? `${tierInfo(chosenTier).label}: ${tierInfo(chosenTier).description}`
    : String(chosenPlatformRole?.description || '').trim();

  return (
    <PkPage testId="default-permissions-page">
      <PkHead
        eyebrow="People"
        title="Default permissions"
        sub="Step 3 of three. What each kind of person should be able to do on their first day, and why. Write a recommendation down as a role, then pick it when adding people."
        actions={<AreaNav current="/admin-settings/default-permissions" />}
      />

      {loading ? (
        <div className="pax-loading">
          <Loader />
        </div>
      ) : (
        <>
          {/* Said outright rather than left to the greyed-out buttons. With
              the read failed, both pickers below are showing their empty
              defaults — no role chosen, no templates — and an admin who
              cannot tell that from "nothing is set up yet" would reasonably
              set them again. */}
          {storedFailed ? (
            <PkNote tone="bad" testId="default-permissions-load-failed">
              <b>Your company settings could not be loaded.</b> Nothing has been changed or lost.
              Reload the page and your choices will appear. Saving is switched off until it loads
              {gate.reason ? <> — {gate.reason}</> : '.'}
            </PkNote>
          ) : null}

          <PaxCard
            icon={<User aria-hidden="true" />}
            title="Which role a new person starts on"
            sub="Choose one here and it is filled in on the Add person form, with your reason shown beside it. Leave it empty and the form falls back to the narrowest role on the account rather than to nothing — but a fallback is a guess, and this is the answer."
            aside={
              <button
                type="button"
                className="pk-btn primary sm"
                disabled={gate.disabled}
                title={gate.reason ?? undefined}
                onClick={() => persistChosenRole(chosenRole)}
              >
                {savingCompany ? 'Saving…' : 'Save'}
              </button>
            }
          >
            <div className="pax-row">
              <label className="pax-label" htmlFor="pax-new-person-role">
                Role for a new person
              </label>
              <p className="pax-hint pax-hint-above">
                Filled in on the Add person form, along with a line saying what that role allows and a
                caution when it reaches past the person holding it. Whoever is adding somebody can still
                change it before saving, so this is a starting point rather than a restriction. An
                administrator is never filled in automatically — that is always a decision somebody
                makes on purpose.
              </p>
              <select
                id="pax-new-person-role"
                className="pax-inp"
                value={chosen ? chosenRole : ''}
                onChange={(event) => setChosenRole(event.target.value)}
              >
                <option value="">Not chosen — the form falls back to the narrowest role</option>
                {roleOptions.map((option) => (
                  <option key={option.value || option.label} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              {chosen && chosenReason ? <p className="pax-hint">{chosenReason}</p> : null}
            </div>
          </PaxCard>

          <PaxCard
            icon={<LayoutGrid aria-hidden="true" />}
            title="Which settings template a role starts with"
            sub="Pick a template for a role and every person added on that role starts with its settings — call recording, hours, display number and the rest — instead of the platform defaults. Templates are made under People › User settings templates. A person's own settings can still be changed afterwards."
            aside={
              <button
                type="button"
                className="pk-btn primary sm"
                disabled={gate.disabled}
                title={gate.reason ?? undefined}
                onClick={persistRoleTemplates}
              >
                {savingCompany ? 'Saving…' : 'Save templates'}
              </button>
            }
          >
            {templateOptions.length === 0 ? (
              <PkNote tone="warn" icon={<AlertTriangle aria-hidden="true" />}>
                No templates yet. Make one under People › User settings templates and it can be chosen here.
              </PkNote>
            ) : (
              (roles as PlatformRole[]).map((role) => {
                const id = roleIdOf(role);
                const name = `${role?.name || 'Unnamed role'}${isSystemRole(role) ? ' (system)' : ''}`;
                const current = templateOptions.find((option) => option.value === roleTemplates[id]) || null;
                return (
                  <PaxRow
                    key={id}
                    label={name}
                    desc={current ? `New people on this role start with "${current.label}".` : 'No template: new people on this role get the platform defaults.'}
                    control={
                      <select
                        className="pax-inp pax-tpl"
                        aria-label={`Settings template for ${name}`}
                        value={current ? current.value : ''}
                        onChange={(event) =>
                          setRoleTemplates((prev) => setRoleTemplate(prev, id, event.target.value ? String(event.target.value) : ''))
                        }
                      >
                        <option value="">No template</option>
                        {templateOptions.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    }
                  />
                );
              })
            )}
          </PaxCard>

          <PaxCard
            icon={<ShieldCheck aria-hidden="true" />}
            title="What each kind of person should get"
            badge="active"
            sub="Six kinds of person, worked out from your plan. Each one lists what it is given and what is deliberately held back, with the reason."
          >
            {defaults.map(({ tier, info, result }) => {
              const existing = roleForTier.get(tier);
              const differences = existing
                ? comparePermissions(extractPlanFeatures(existing.permission), result.permission)
                : [];
              const extra = differences.filter((item) => item.kind === 'extra').length;
              const missing = differences.filter((item) => item.kind === 'missing').length;
              const isOpen = openTier === tier;

              return (
                <PaxRow
                  key={tier}
                  label={info.label}
                  desc={
                    <>
                      <p>
                        {info.description} <strong>{info.boundary}</strong>
                      </p>
                      <p>
                        {result.granted} of {result.total} things your plan offers.{' '}
                        {existing ? (
                          differences.length === 0 ? (
                            <>Your &ldquo;{existing.name}&rdquo; role already matches this.</>
                          ) : (
                            <>
                              Your &ldquo;{existing.name}&rdquo; role grants {extra} thing
                              {extra === 1 ? '' : 's'} this would take away
                              {missing > 0 ? <> and is missing {missing}</> : null}.
                              {isSystemRole(existing) ? (
                                <> It is a system role, so it is left as it is.</>
                              ) : null}
                            </>
                          )
                        ) : (
                          <>You have no role for this kind of person yet.</>
                        )}
                      </p>
                    </>
                  }
                  control={
                    <>
                      <button
                        type="button"
                        className="pk-btn sm"
                        aria-expanded={isOpen}
                        onClick={() => setOpenTier(isOpen ? null : tier)}
                      >
                        {isOpen ? 'Hide the reasons' : 'Why this split'}
                      </button>
                      <button
                        type="button"
                        className="pk-btn primary sm"
                        disabled={writingRole || result.total === 0}
                        onClick={() => applyDefault(tier)}
                      >
                        {existing && !isSystemRole(existing) ? 'Update this role' : 'Create role'}
                      </button>
                    </>
                  }
                >
                  {isOpen ? (
                    <div className="pax-reasons">
                      <div>
                        <h4>What they are given</h4>
                        {result.allowed.map((rule) => (
                          <p key={rule.id}>
                            <b>{rule.title}.</b> {rule.why}
                          </p>
                        ))}
                      </div>

                      {result.withheld.length > 0 ? (
                        <div>
                          <h4>What is held back, and why</h4>
                          {result.withheld.map((rule) => (
                            <p key={rule.id}>
                              <b>{rule.title}.</b> {rule.why}
                            </p>
                          ))}
                        </div>
                      ) : null}

                      {result.undecided.length > 0 ? (
                        <div>
                          <h4>Not decided here</h4>
                          <p>
                            Your plan includes {result.undecided.length} thing
                            {result.undecided.length === 1 ? '' : 's'} these rules do not
                            recognise, so {result.undecided.length === 1 ? 'it is' : 'they are'}{' '}
                            switched off rather than guessed at. Turn{' '}
                            {result.undecided.length === 1 ? 'it' : 'them'} on by hand on the
                            Roles screen if this kind of person needs{' '}
                            {result.undecided.length === 1 ? 'it' : 'them'}:{' '}
                            {result.undecided.join(', ')}.
                          </p>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </PaxRow>
              );
            })}
          </PaxCard>

          <EnforcementNote
            note={PERMISSIONS_ARE_CHECKED_NOTE}
            tail={
              <>
                A permission still applies to the whole company: there is no column here for which
                office or team somebody looks after, so a manager&rsquo;s permissions reach every team.
                Admin scope, next door, is where that half lives.
              </>
            }
          />

          <PaxCard
            icon={<KeyRound aria-hidden="true" />}
            title="What a role cannot say here"
            badge="soon"
            sub="Some things belong to one named person rather than to their role, because one person needs them and the rest of the team does not. A person record here has nowhere to keep them."
            foot="Coming soon. They are listed here so nobody spends an afternoon looking for a switch that is not there. Each one needs a place on the person record before it can be set at all."
          >
            {PER_PERSON_GAPS.map((gap) => (
              <PaxRow key={gap.id} label={gap.label} badge="soon" desc={gap.why} />
            ))}
          </PaxCard>
        </>
      )}
    </PkPage>
  );
};

export default DefaultPermissionsPage;
