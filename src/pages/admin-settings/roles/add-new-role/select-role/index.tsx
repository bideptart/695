import { useIsRequiredField } from '@/components/ui/required-fields';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { getObjectLength } from '@/lib/utils';
import { FC, useEffect, useMemo } from 'react';
import { useFormContext } from 'react-hook-form';
import { Input } from '@/components/ui/input';
import ErrorTooltip from '@/components/custom/error-tooltip';
import { PermissionsAccordion } from '../role-permissions';
import { ROLE_DESCRIPTION_MAX_LENGTH, ROLE_NAME_MAX_LENGTH } from '../schema';
import { sanitizePlainTextInput } from '@/lib/utils';
import { BLANK_PARENT, isSystemRoleRow, normaliseRoleKey } from '../role-parent';
import { roleDisplayDescription, roleDisplayName } from '../../role-names';
import { extractPlanFeatures } from '@/hooks/rbac';

/* Chosen as the value for "start empty". It is never sent to the API — the
   save strips it, because it names no real role. */
const BLANK_ROLE = '__blank__';

/* The built-in roles offered as starting points, most access first.
 *
 * ALWAYS THIS ORDER. The list endpoint returns the rows in whatever order it
 * likes, and a set of choices that reshuffles between visits is a set nobody
 * learns.
 *
 * THE OWNER IS NOT IN IT. Copying a role here also copies its parent, and the
 * parent is the authorisation gate on the server — so "start from Account
 * owner" would not be a starting point, it would be a second account owner,
 * created by somebody who thought they were picking a template. Only the
 * server decides who is ADMIN. (The list endpoint does not return the owner
 * row either, because the platform writes role_features only for MANAGER,
 * SUB-ADMIN and AGENT; this does not rely on that staying true.)
 */
const START_FROM_ORDER = ['MANAGER', 'SUB-ADMIN', 'AGENT'] as const;

const SelectRole: FC<any> = ({
  rolesListData,
  isRolesLoading,
  setSelectedRole,
  selectedRole,
  companyJson,
  roleData,
  viewPermission,
}) => {
  const {
    setValue,
    register,
    watch,
    formState: { errors },
  } = useFormContext();
  const descriptionValue = String(watch('description') || '');
  const descriptionLength = Math.min(descriptionValue.length, ROLE_DESCRIPTION_MAX_LENGTH);
  /* Hand-built, so it does not get the asterisk the shared Input works out for
     itself - asked of the same schema the Save button obeys. */
  const descriptionRequired = useIsRequiredField('description');

  useEffect(() => {
    /* A new role starts empty, not pre-copied from whichever role happened to be
       first in the list. Copying by default is how an administrator ends up with
       an Assistant that quietly holds everything ADMIN holds, having never
       chosen any of it. Starting empty makes every permission on the new role
       something somebody decided to grant. */
    if (rolesListData?.length && !roleData) {
      setSelectedRole({
        role_uuid: BLANK_ROLE,
        name: 'Nothing',
        parent: BLANK_PARENT,
        permission: { plan_features: {} },
      });
      setValue('permission', {});
    }
  }, [rolesListData, setValue]);

  const handleRoleChange = (role_uuid: string) => {
    /* Starting from nothing.
    
       Every new role had to be copied from ADMIN, SUB-ADMIN, MANAGER or AGENT,
       which meant an administrator could not build a category of their own --
       an Assistant, a Billing clerk -- without first inheriting somebody else's
       permissions and then hunting through them for what to take away. That is
       backwards: the point of a custom role is deciding what it holds, not
       editing what it inherited.
    
       The whole menu comes from the company's own plan, not from the role being
       copied, so nothing is lost by starting empty: every permission the company
       has is listed, all of it unticked. */
    if (role_uuid === BLANK_ROLE) {
      setSelectedRole({
        role_uuid: BLANK_ROLE,
        name: 'Nothing',
        parent: BLANK_PARENT,
        permission: { plan_features: {} },
      });
      setValue('permission', {});
      return;
    }
    const findRoleObj = rolesListData?.find((item: any) => item?.role_uuid === role_uuid);
    if (getObjectLength(findRoleObj)) {
      /* A copied built-in carries its own role_uuid, and the save uses that
         directly as the parent - so the new role becomes the same kind of
         person on the server as the one it was copied from. That is what
         "start from Agent" has to mean for the tick boxes and the server to
         agree. */
      setSelectedRole(findRoleObj);
      setValue('permission', extractPlanFeatures(findRoleObj?.permission));
    }
  };

  /* The built-in rows the server actually returned, in the fixed order above.
     Nothing is invented: a role missing from the platform is simply not
     offered, rather than offered and then resolved to something else. */
  const startingRoles = useMemo(() => {
    const rows: any[] = Array.isArray(rolesListData) ? rolesListData : [];
    return START_FROM_ORDER.map((key) =>
      rows.find((row) => isSystemRoleRow(row) && normaliseRoleKey(row?.name) === key),
    ).filter((row: any) => Boolean(row?.role_uuid));
  }, [rolesListData]);

  return (
    <div className="flex w-full flex-col gap-4">
      {viewPermission ? (
        <div className="flex flex-col gap-2 rounded-xl border border-gray-200 bg-gray-50 p-4">
          <div className="flex flex-col gap-1 text-sm sm:flex-row sm:items-start">
            <span className="font-medium text-gray-900">Description:</span>
            <div className="font-normal text-gray-700 break-words">
              {sanitizePlainTextInput(selectedRole?.description, ROLE_DESCRIPTION_MAX_LENGTH)}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4 rounded-xl border border-gray-200 bg-gray-50 p-4 sm:p-5">
          {/* <div className="flex flex-col gap-1">
          <h5 className="font-semibold text-gray-900 text-md">Describe User Role</h5>
          <p className="text-gray-800 text-sm">Describe your user role here.</p>
        </div> */}
          <div className="w-full flex items-center gap-3">
            <div className="flex gap-4 w-full">
              <div className="flex w-full gap-1 relative">
                <Input
                  {...register(`name`)}
                  placeholder={'Enter Name'}
                  label="Enter Role Name"
                  error={errors?.name?.message}
                  maxLength={ROLE_NAME_MAX_LENGTH}
                />
              </div>
            </div>
          </div>
          <div className="w-full flex items-center gap-3">
            <div className="flex gap-4 w-full">
              <div className="flex w-full gap-1 relative">
                <div className="flex flex-col gap-1.5 w-full">
                  <div className="flex items-center justify-between">
                    <Label required={descriptionRequired}>Description</Label>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-medium text-gray-500">
                        {descriptionLength}/{ROLE_DESCRIPTION_MAX_LENGTH}
                      </span>
                      {errors?.description?.message && (
                        <div className="flex items-start ">
                          <ErrorTooltip text={errors?.description?.message} />
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="relative w-full">
                    <div className="flex">
                      <textarea
                        className={`border normal-case focus:outline-none
  disabled:bg-gray-300 disabled:text-slate-500 disabled:border-gray-200 disabled:shadow-none
  text-gray-700 placeholder:text-gray-700 bg-white text-sm
  rounded-xl w-full p-3 min-h-10 resize-none
  ${
    errors?.description
      ? 'border-red-500 focus:border-red-500 focus:ring-red-500'
      : 'border-gray-300 focus:border-primary hover:border-primary'
  }
`}
                        placeholder="What is this role for?"
                        /* Six rows for a sentence: the box filled the window
                           and pushed the permissions - the actual point of the
                           form - below the fold, so a new role looked like two
                           empty fields and nothing else. */
                        rows={2}
                        maxLength={ROLE_DESCRIPTION_MAX_LENGTH}
                        aria-invalid={errors?.description ? true : undefined}
                        {...register(`description`)}
                      />
                    </div>
                    {/* The reason, in words, under the field. This is a
                        hand-built textarea rather than the shared Input, and
                        it carried the message only in the tooltip on that red
                        icon up beside the character count - so "Description is
                        required" was never on screen, and the field just went
                        red for no stated reason. */}
                    {errors?.description?.message ? (
                      <p className="mt-1.5 text-xs leading-snug text-red-600">
                        {String(errors.description.message)}
                      </p>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
      {!viewPermission && (
        <div className="flex w-full flex-col gap-3 rounded-xl border border-gray-200 bg-white p-4 sm:p-5">
          <div className="flex w-full flex-col gap-3">
            {/* This list sits directly under a free-text name box, so it reads
                as "which of these is this person" rather than "which one shall
                I copy". The role being built does not have to be one of them:
                the name above is the role, and this only decides what it
                starts with. The heading and the sentence both say so.

                WHAT THIS LIST IS (20 Sep 2026)

                The built-in roles, under the names the Roles table shows, and
                nothing else. It briefly held six invented starting points -
                Full access, People admin, Reports and monitoring, Call flow
                builder, Contact centre agent, Group supervisor - which meant
                the sentence "copy an existing role" sat above a list with no
                existing role in it, and the same handful of jobs had one set
                of names on the Roles table and a different set one click away.
                An administrator could not match a row here to a row there. */}
            <h5 className="font-semibold text-gray-900 text-md">
              Which role should this one start from?
            </h5>
            <p className="text-sm text-gray-600">
              Copy one of the built-in roles and adjust it, or pick <b>Nothing</b> and choose
              every permission yourself. Either way the role you copy is not changed, and your
              new role keeps the name you typed above. To copy a role your company made, use
              <b> Duplicate</b> on the Roles list instead.
            </p>
            {/* One option per line, always. This was a wrapping row on wider
                screens, and two-line options — a name above a description —
                wrapped around the single-line ones into three different
                heights with "Nothing" stranded mid-row. A list of things you
                pick exactly one of reads down, not across. */}
            <RadioGroup
              className="flex flex-col gap-1"
              value={selectedRole?.role_uuid}
              onValueChange={(value) => handleRoleChange(value)}
              disabled={selectedRole?.type === 'custom' && roleData}
            >
              {startingRoles.map((role: any) => (
                <label
                  key={role.role_uuid}
                  htmlFor={role.role_uuid}
                  className="flex cursor-pointer items-start gap-3 rounded-lg border border-transparent px-2 py-2 hover:border-gray-200 hover:bg-gray-50"
                >
                  <RadioGroupItem
                    value={role.role_uuid}
                    id={role.role_uuid}
                    className="mt-0.5 shrink-0 cursor-pointer"
                  />
                  <span className="min-w-0">
                    {/* The stored name is an authorisation gate — the platform
                        compares role strings directly — so only the label
                        changes here, and it is the same label the Roles table
                        and the People list use. */}
                    <span className="block text-sm font-semibold text-gray-900">
                      {roleDisplayName(role?.name)}
                    </span>
                    <span className="block text-xs text-gray-600">
                      {roleDisplayDescription(role?.name, role?.description) ||
                        'No description.'}
                    </span>
                  </span>
                </label>
              ))}

              {/* The roles come from the server. If the request has not landed,
                  or the plan returns no built-in rows at all, saying so beats a
                  gap where the choices should be. */}
              {!startingRoles.length ? (
                <p className="px-2 py-2 text-sm text-gray-600">
                  {isRolesLoading
                    ? 'Loading the built-in roles…'
                    : 'No built-in roles came back for this company, so there is nothing to copy. Start empty below.'}
                </p>
              ) : null}

              <div className="my-2 border-t border-gray-200 pt-2">
                <p className="px-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Or build it yourself
                </p>
              </div>

              <label
                htmlFor={BLANK_ROLE}
                className="flex cursor-pointer items-start gap-3 rounded-lg border border-transparent px-2 py-2 hover:border-gray-200 hover:bg-gray-50"
              >
                <RadioGroupItem
                  value={BLANK_ROLE}
                  id={BLANK_ROLE}
                  className="mt-0.5 shrink-0 cursor-pointer"
                />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-gray-900">
                    Nothing — start empty
                  </span>
                  <span className="block text-xs text-gray-600">
                    Every permission your plan has, all switched off. Tick only what this role
                    should hold. On the server it counts as an agent: their own calls and numbers
                    only.
                  </span>
                </span>
              </label>

              {/* A company's own custom roles are not offered here on purpose.
                  Duplicate on the Roles list does that job from where you are
                  already looking at the role you want to copy, and listing
                  them here as well would grow this back into the long jumbled
                  list it used to be. */}
            </RadioGroup>
          </div>
        </div>
      )}
      <div className="flex w-full rounded-xl border border-gray-200 bg-white">
        <div className="flex w-full flex-col gap-4 p-3 sm:p-4">
          {/* Nothing was shown here until a starting point had been chosen — no
              list, no message, just an empty white box. A new role therefore
              looked like a form with no permissions in it, and the reasonable
              conclusion was that nothing could be ticked. The step above is
              required; it now says so here, where the missing thing is. */}
          {!selectedRole?.permission && !viewPermission && (
            <div className="rounded-lg border border-dashed border-gray-300 bg-gray-50 p-4">
              <p className="text-sm font-semibold text-gray-900">
                Choose a starting point above first
              </p>
              <p className="mt-1 text-sm text-gray-600">
                Choose <b>Nothing</b> to start empty and tick only what this role should have,
                or copy one of the built-in roles and adjust it.
              </p>
            </div>
          )}
          {selectedRole?.permission && (
            // <RolePsermisions
            //   companyJson={companyJson}
            //   userJson={selectedRole?.permission?.plan_features}
            //   isRolesViewOnly={viewPermission}
            // />
            <>
              {!viewPermission && (
                /* The tree disables every other box in a group until that
                   group's own "view" is ticked, which reads as half the list
                   being broken unless somebody says why. */
                <p className="mb-2 text-xs text-gray-600">
                  Tick <b>view</b> in a section first — the rest of that section stays greyed out
                  until somebody can see it at all.
                </p>
              )}
              <PermissionsAccordion
                companyJson={companyJson}
                userJson={extractPlanFeatures(selectedRole.permission)}
                readOnly={viewPermission}
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default SelectRole;
