/* C3 on /admin-scope: the second axis — is_admin, and WHICH offices.
 *
 * The card above this one edits the scope the live server already stores
 * (level + location list). This one edits the two-axis form the role model
 * moves to: an admin flag on the person, and an explicit office list beside it,
 * written to settings.admin_scope.admin_office_ids.
 *
 * THE ADMIN FLAG IS SHOWN HERE, NEVER SET HERE. Being an administrator is a
 * grant, and grants come from the person's role through the role guard. The
 * server refuses an `is_admin` field in the body of a scope write for exactly
 * that reason, so this screen does not send one: it reads the flag off the
 * role it already resolves, says what that means, and points at the screen
 * where a role is actually changed. A scope only ever NARROWS an administrator.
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
 *
 * Drawn as the prototype's card (9 Oct 2026): the "not yet" sentence is the
 * strip along the bottom of the card, as on the card above it.
 */

import { useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Building2 } from 'lucide-react';

import { PaxCard, PaxRow } from '@/pages/admin-settings/roles/access-control/access-parts';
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
  /** Derived from their ROLE. Read here, changed on the Roles screen. */
  isAdmin: boolean;
  /** The role as a person reads it, for the sentence explaining the flag. */
  roleLabel?: string;
  scope: OfficeScope;
}

/** Where somebody is actually made an administrator. */
export const ROLE_CHANGE_PATH = '/admin-settings/people';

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

/** Only the office list is editable. The admin flag is not a draft because it
    is not this screen's to change. */
type Draft = { scope: OfficeScope };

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
    /* The office list, and nothing else. No admin flag travels with it. */
    mutationFn: ({ uuid, next }: { uuid: string; next: Draft }) =>
      setPersonOfficeScope(uuid, { admin_office_ids: next.scope }),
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
    if (!person.isAdmin) {
      return `Not an administrator${person.roleLabel ? ` — their role is ${person.roleLabel}` : ''}, so an office list would narrow nothing.`;
    }
    if (person.scope === ALL_OFFICES) return 'Every office, now and in future.';
    if (person.scope.length === 0) return 'Covers nobody — no office is ticked.';
    const names = person.scope
      .map((id) => offices.find((office) => office.uuid === id)?.name || 'an office that no longer exists')
      .join(', ');
    return person.scope.length === 1 ? `One office: ${names}.` : `${person.scope.length} offices: ${names}.`;
  };

  return (
    <PaxCard
      title="Which offices each administrator covers"
      icon={<Building2 aria-hidden="true" />}
      testId="office-scope-card"
      sub="Which offices an administrator covers. An empty list covers nobody, and “All offices” is a choice somebody makes rather than something that happens by leaving the list blank."
      badge={enforced ? undefined : 'soon'}
      foot={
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
        <PaxRow label="Loading" desc="Reading the people and the offices…" />
      ) : error ? (
        <PaxRow
          label="That did not load"
          desc="The people or the offices could not be fetched, so this list is incomplete."
          control={
            onRetry ? (
              <button type="button" className="pk-btn sm" onClick={onRetry}>
                Try again
              </button>
            ) : undefined
          }
        />
      ) : shown.length === 0 ? (
        <PaxRow
          label="Nobody administers anybody yet"
          desc="Give somebody an admin role under Roles, and they will appear here with an office list to set."
        />
      ) : (
        shown.map((person) => {
          const grant = decideAdminFlagGrant({
            caller: me,
            wants: { admin_office_ids: person.scope },
          });
          /* A scope narrows an administrator. There is nothing to narrow on
             somebody who is not one, and this screen cannot make them one. */
          const mayChange = enforced && grant.ok && person.isAdmin;
          const reason = !enforced
            ? `${UNAVAILABLE_LABEL}.`
            : grant.ok
              ? ''
              : grant.message;

          return (
            <PaxRow
              key={person.uuid}
              label={person.name}
              desc={
                <>
                  {describe(person)}
                  {reason ? <> — {reason}</> : null}
                </>
              }
              control={
                <button
                  type="button"
                  className={`pk-btn sm${open === person.uuid ? ' primary' : ''}`}
                  disabled={!mayChange || isPending}
                  title={reason || undefined}
                  aria-label={`Change which offices ${person.name} covers`}
                  onClick={() => {
                    setOpen(person.uuid);
                    setDraft({ scope: person.scope });
                  }}
                >
                  {open === person.uuid ? 'Editing' : 'Change'}
                </button>
              }
            >
              {open === person.uuid && draft ? (
                <div className="flex w-full flex-col gap-3 pt-2">
                  {/* The flag is fixed here and shown as a fact, because the
                      picker's own tick box would be a grant this screen may
                      not make. */}
                  <OfficeScopePicker
                    isAdmin={person.isAdmin}
                    onIsAdminChange={() => {}}
                    value={draft.scope}
                    onChange={(scope) => setDraft({ scope })}
                    offices={offices}
                    peopleWithNoOffice={peopleWithNoOffice}
                    enforced={enforced}
                    adminFlagReadOnly
                    adminFlagNote={
                      <>
                        Set by their role{person.roleLabel ? ` (${person.roleLabel})` : ''}. A scope only
                        narrows an administrator &mdash; to make somebody an administrator, or stop them
                        being one, change their role under{' '}
                        <Link className="underline" to={ROLE_CHANGE_PATH}>
                          People
                        </Link>
                        .
                      </>
                    }
                  />

                  {(() => {
                    const asked = decideAdminFlagGrant({
                      caller: me,
                      wants: { admin_office_ids: draft.scope },
                    });
                    const unchanged = sameScope(draft.scope, person.scope);
                    return (
                      <>
                        {asked.ok ? null : (
                          <p role="alert" className="pax-err">
                            {asked.message}
                          </p>
                        )}
                        <div className="pax-actions">
                          <button type="button" className="pk-btn sm" onClick={close}>
                            Cancel
                          </button>
                          <button
                            type="button"
                            className="pk-btn primary sm"
                            disabled={!asked.ok || unchanged || isPending}
                            onClick={() => apply(person.uuid, draft)}
                          >
                            {isPending ? 'Saving…' : 'Save offices'}
                          </button>
                        </div>
                      </>
                    );
                  })()}
                </div>
              ) : null}
            </PaxRow>
          );
        })
      )}

      {problem ? (
        <PaxRow label="Not saved" desc={<span role="alert">{problem}</span>} />
      ) : null}
    </PaxCard>
  );
};

export default OfficeScopeCard;
