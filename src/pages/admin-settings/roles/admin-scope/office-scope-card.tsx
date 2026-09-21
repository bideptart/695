/* C3 on /admin-scope: the second axis — is_admin, and WHICH offices.
 *
 * The card above this one edits the scope the live server already stores
 * (level + location list). This one edits the two-axis form the role model
 * moves to: an admin flag on the person, and an explicit office list beside it,
 * written to settings.admin_scope.admin_office_ids.
 *
 * IT IS READ-ONLY TODAY, AND SAYS SO. The server half is built and not
 * deployed, so the probe in use-role-model-capability answers "absent" and
 * nothing here can be changed. The moment the probe answers "present" the same
 * controls save for real, optimistically, and roll back if the server refuses.
 *
 * Nobody may grant reach wider than their own: decideAdminFlagGrant is asked
 * before a control is offered, and the server is expected to refuse anyway —
 * a disabled button is a courtesy, never a guard.
 *
 * 375px first: one column of full-width rows, 44px targets.
 */

import { useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Building2 } from 'lucide-react';

import { SettingCard, SettingRow } from '@/components/mcm/setting-card';
import { Button } from '@/components/ui/button';
import OfficeScopePicker, { type OfficeOption } from '@/components/custom/office-scope-picker';
import { useRoleModelCapability } from '@/hooks/use-role-model-capability';
import { setPersonOfficeScope } from '@/services/api';
import {
  ALL_OFFICES,
  decideAdminFlagGrant,
  type OfficeScope,
  type PersonAxes,
} from '@/lib/account-role-model';
import { describeError, UNAVAILABLE_LABEL, WHO_CAN } from '@/lib/role-model-capability';

export interface OfficeScopePerson {
  uuid: string;
  name: string;
  isAdmin: boolean;
  scope: OfficeScope;
}

export interface OfficeScopeCardProps {
  people: OfficeScopePerson[];
  offices: OfficeOption[];
  /** People whose site_uuid is null. No ticked list will ever reach them. */
  peopleWithNoOffice: number;
  /** The person doing the granting, in the two-axis form. */
  me: PersonAxes;
  loading: boolean;
  /** The lists this card draws on could not be fetched. */
  error?: boolean;
  onRetry?: () => void;
}

type Draft = { isAdmin: boolean; scope: OfficeScope };

const sameScope = (a: OfficeScope, b: OfficeScope): boolean =>
  a === ALL_OFFICES || b === ALL_OFFICES
    ? a === b
    : a.length === b.length && a.every((id, index) => id === b[index]);

const OfficeScopeCard = ({
  people,
  offices,
  peopleWithNoOffice,
  me,
  loading,
  error = false,
  onRetry,
}: OfficeScopeCardProps) => {
  const { capability, probing } = useRoleModelCapability();
  const enforced = capability.office_scope;

  const [open, setOpen] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  /* What the screen shows while a save is in flight, and what it falls back
     to when the server refuses. */
  const [optimistic, setOptimistic] = useState<Record<string, Draft>>({});
  const [problem, setProblem] = useState('');

  const shown = useMemo(
    () => people.map((person) => ({ ...person, ...(optimistic[person.uuid] ?? {}) })),
    [people, optimistic],
  );

  const { mutate: save, isPending } = useMutation({
    mutationFn: ({ uuid, next }: { uuid: string; next: Draft }) =>
      setPersonOfficeScope(uuid, { is_admin: next.isAdmin, admin_office_ids: next.scope }),
    onError: (failure: unknown, variables) => {
      /* Roll back to whatever the server last told us, not to the draft. */
      setOptimistic((current) => {
        const { [variables.uuid]: _dropped, ...rest } = current;
        return rest;
      });
      setProblem(describeError(failure, WHO_CAN.office_scope).message);
    },
    onSuccess: () => setProblem(''),
  });

  const close = () => {
    setOpen('');
    setDraft(null);
  };

  const apply = (uuid: string, next: Draft) => {
    setProblem('');
    setOptimistic((current) => ({ ...current, [uuid]: next }));
    save({ uuid, next });
    close();
  };

  const describe = (person: OfficeScopePerson): string => {
    if (!person.isAdmin) return 'Administers nobody.';
    if (person.scope === ALL_OFFICES) return 'Every office, now and in future.';
    if (person.scope.length === 0) return 'Covers nobody — no office is ticked.';
    const names = person.scope
      .map((id) => offices.find((office) => office.uuid === id)?.name || 'an office that no longer exists')
      .join(', ');
    return person.scope.length === 1 ? `One office: ${names}.` : `${person.scope.length} offices: ${names}.`;
  };

  return (
    <SettingCard
      title="Which offices each administrator covers"
      icon={<Building2 className="h-4 w-4" />}
      description="An admin flag on the person, and the offices it reaches. An empty list covers nobody, and “All offices” is a choice somebody makes rather than something that happens by leaving the list blank."
      status={enforced ? undefined : 'coming-soon'}
      note={
        enforced ? undefined : (
          <>
            <strong>{UNAVAILABLE_LABEL}.</strong> This is the office list the role model moves to,
            and the live server does not store or read it yet, so it is shown here and cannot be
            changed. The card above it edits the scope the live server does store. Nothing on this
            card will pretend to save until the server can obey it.
          </>
        )
      }
    >
      {loading || probing ? (
        <SettingRow label="Loading" description="Reading the people and the offices…" />
      ) : error ? (
        <SettingRow
          label="That did not load"
          description="The people or the offices could not be fetched, so this list is incomplete."
          control={
            onRetry ? (
              <Button type="button" variant="outline" onClick={onRetry}>
                Try again
              </Button>
            ) : undefined
          }
        />
      ) : shown.length === 0 ? (
        <SettingRow
          label="Nobody administers anybody yet"
          description="Give somebody an admin role under Roles, and they will appear here with an office list to set."
        />
      ) : (
        shown.map((person) => {
          const grant = decideAdminFlagGrant({
            caller: me,
            wants: { is_admin: person.isAdmin, admin_office_ids: person.scope },
          });
          const mayChange = enforced && grant.ok;
          const reason = !enforced
            ? `${UNAVAILABLE_LABEL}.`
            : grant.ok
              ? ''
              : grant.message;

          return (
            <SettingRow
              key={person.uuid}
              label={person.name}
              description={
                <>
                  {describe(person)}
                  {reason ? <> — {reason}</> : null}
                </>
              }
              control={
                <Button
                  type="button"
                  variant={open === person.uuid ? 'primary' : 'outline'}
                  disabled={!mayChange || isPending}
                  title={reason || undefined}
                  aria-label={`Change which offices ${person.name} covers`}
                  onClick={() => {
                    setOpen(person.uuid);
                    setDraft({ isAdmin: person.isAdmin, scope: person.scope });
                  }}
                >
                  {open === person.uuid ? 'Editing' : 'Change'}
                </Button>
              }
            >
              {open === person.uuid && draft ? (
                <div className="flex w-full flex-col gap-3 pt-2">
                  <OfficeScopePicker
                    isAdmin={draft.isAdmin}
                    onIsAdminChange={(isAdmin) => setDraft((current) => (current ? { ...current, isAdmin } : current))}
                    value={draft.scope}
                    onChange={(scope) => setDraft((current) => (current ? { ...current, scope } : current))}
                    offices={offices}
                    peopleWithNoOffice={peopleWithNoOffice}
                    enforced={enforced}
                  />

                  {(() => {
                    const asked = decideAdminFlagGrant({
                      caller: me,
                      wants: { is_admin: draft.isAdmin, admin_office_ids: draft.scope },
                    });
                    const unchanged = draft.isAdmin === person.isAdmin && sameScope(draft.scope, person.scope);
                    return (
                      <>
                        {asked.ok ? null : (
                          <p role="alert" className="text-[12px]">
                            {asked.message}
                          </p>
                        )}
                        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                          <Button type="button" variant="transparent" onClick={close}>
                            Cancel
                          </Button>
                          <Button
                            type="button"
                            variant="primary"
                            disabled={!asked.ok || unchanged || isPending}
                            onClick={() => apply(person.uuid, draft)}
                          >
                            {isPending ? 'Saving…' : 'Save offices'}
                          </Button>
                        </div>
                      </>
                    );
                  })()}
                </div>
              ) : null}
            </SettingRow>
          );
        })
      )}

      {problem ? (
        <SettingRow label="Not saved" description={<span role="alert">{problem}</span>} />
      ) : null}
    </SettingCard>
  );
};

export default OfficeScopeCard;
