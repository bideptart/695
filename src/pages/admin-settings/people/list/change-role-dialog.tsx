/* Admin › People › Change role — the prototype's `chrole` and `chroleconfirm`
 * dialogs (9 Oct 2026), on the request the old dialog always sent.
 *
 * Step one lists the roles grouped Built in / Custom, each with what it is for,
 * and greys out the one the viewer may not give with the reason on it. Under
 * the list, the reach that role carries. Step two says the change in one
 * sentence before anything is sent.
 *
 * WHAT IT SENDS: exactly what role-change-modal.tsx sends —
 * `POST /api/user/assign-role-bulk-users { role_uuid, users: [uuid] }`, a
 * built-in role by its role_uuid and a custom one by its own uuid. The server
 * is the judge; a refusal comes back to step one in the server's own words.
 *
 * WHAT IT DOES NOT DO: set a reach. The prototype picks the role and the reach
 * together, but the role-change request carries no scope, and writing a scope
 * is a separate call with its own rules (only the owner or a company-wide
 * account admin, only on an administrator, never on yourself). Sending two
 * requests from one button would leave a half-done change whenever the second
 * was refused, so the reach is shown here and changed on Admin scope, where
 * that request already lives. Directory › People keeps the old dialog.
 */
import { FC, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, Info, Search, X } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { PkNote } from '@/components/mcm/people-kit';
import { handleAlert } from '@/lib/utils';
import { invalidateGlobalUsersDirectory } from '@/lib/invalidate-global-users-directory';
import { invalidateRoleLists } from '@/lib/role-list-cache';
import { assignRoleBulkUsers, getRoleList } from '@/services/api';
import {
  isBuiltInRole,
  isOwnerRole,
  roleDisplayDescription,
  roleDisplayName,
} from '@/pages/admin-settings/roles/role-names';

export interface ChangeRolePerson {
  uuid: string;
  name: string;
  /** The stored role name: what the current role is matched on. */
  role: string;
}

interface ChangeRoleDialogProps {
  open: boolean;
  person: ChangeRolePerson | null;
  /** The account owner may give every role; nobody else may make an owner. */
  viewerIsOwner: boolean;
  onClose: () => void;
}

interface RoleChoice {
  /** What is sent: role_uuid for a built-in role, uuid for a custom one. */
  value: string;
  /** The stored name, an authorisation key. Never swapped for the label. */
  stored: string;
  display: string;
  blurb: string;
  builtIn: boolean;
  /** Why the viewer may not give it, or empty. */
  blocked: string;
}

/** Where a person's reach is actually written. */
const ADMIN_SCOPE_PATH = '/admin-settings/admin-scope';

/** What reach a role carries, in the prototype's words, as the platform applies it today. */
const reachOfRole = (choice: RoleChoice): { heading: string; body: string; scoped: boolean } => {
  const key = String(choice.stored || '').trim().toUpperCase().replace(/[\s_]+/g, '-');
  if (isOwnerRole(choice.stored)) return { heading: 'Whole company', body: 'Covers everyone in the company.', scoped: false };
  if (key === 'MANAGER')
    return {
      heading: 'Location',
      body: 'Their own location until a scope is set for them. The account owner can widen it to the whole company or choose other locations on Admin scope.',
      scoped: true,
    };
  if (key === 'SUB-ADMIN')
    return {
      heading: 'Groups',
      body: 'The groups they run as manager until chosen groups are set for them on Admin scope.',
      scoped: true,
    };
  if (key === 'SUPERVISOR')
    return { heading: 'Groups', body: 'The groups they belong to. Change the groups’ members to change it.', scoped: false };
  if (key === 'AGENT') return { heading: 'Only themselves', body: 'Covers only their own calls and records.', scoped: false };
  return {
    heading: 'Follows the role it is built on',
    body: 'A custom role reaches what its built-in base role reaches. If that is an administrator role, their reach is set on Admin scope.',
    scoped: true,
  };
};

const ChangeRoleDialog: FC<ChangeRoleDialogProps> = ({ open, person, viewerIsOwner, onClose }) => {
  const queryClient: any = useQueryClient();
  const [step, setStep] = useState<'pick' | 'confirm'>('pick');
  const [chosen, setChosen] = useState('');
  const [search, setSearch] = useState('');
  const [refusal, setRefusal] = useState('');

  /* The same key as the old dialog, so both read one cached answer. */
  const { data: roleRows = [], isLoading, isError } = useQuery({
    queryKey: ['useRolesList', false],
    queryFn: () => getRoleList(),
    select: (res: any) => res?.data?.data?.result?.rows || [],
    enabled: open,
  });

  const choices = useMemo<RoleChoice[]>(
    () =>
      (Array.isArray(roleRows) ? roleRows : [])
        .map((role: any) => {
          const custom = String(role?.type || '').toLowerCase() === 'custom';
          const stored = String(role?.name || '');
          return {
            value: String((custom ? role?.uuid : role?.role_uuid) || ''),
            stored,
            display: roleDisplayName(stored),
            blurb: roleDisplayDescription(stored, role?.description),
            builtIn: !custom,
            blocked:
              isOwnerRole(stored) && !viewerIsOwner ? 'Only an Account owner can make another Account owner.' : '',
          };
        })
        .filter((choice: RoleChoice) => choice.value),
    [roleRows, viewerIsOwner],
  );

  const current = useMemo(
    () => choices.find((choice) => choice.stored === person?.role) || null,
    [choices, person?.role],
  );

  /* Opens on the person's current role, as the old dialog did. */
  useEffect(() => {
    if (!open) return;
    setStep('pick');
    setRefusal('');
    setSearch('');
  }, [open, person?.uuid]);
  useEffect(() => {
    if (open && current && !chosen) setChosen(current.value);
  }, [open, current, chosen]);

  const selected = choices.find((choice) => choice.value === chosen) || null;
  const unchanged = Boolean(selected && current && selected.value === current.value);

  const term = search.trim().toLowerCase();
  const shown = term
    ? choices.filter((choice) => [choice.display, choice.stored].some((text) => text.toLowerCase().includes(term)))
    : choices;
  const groups: Array<[string, RoleChoice[]]> = [
    ['Built in', shown.filter((choice) => choice.builtIn)],
    ['Custom', shown.filter((choice) => !choice.builtIn)],
  ];

  const close = () => {
    setChosen('');
    setStep('pick');
    setRefusal('');
    onClose();
  };

  const { mutate: assign, isPending } = useMutation({
    mutationFn: assignRoleBulkUsers,
    onSuccess: (res: any) => {
      handleAlert({ text: res?.data?.data?.message || 'Role assigned successfully.', type: 'success' });
      /* The same lists the old dialog told, so every screen showing a role catches up. */
      queryClient.invalidateQueries({ queryKey: ['fetchUsersList'] });
      queryClient.invalidateQueries({ queryKey: ['directoryPeople'] });
      queryClient.invalidateQueries({ queryKey: ['directoryPersonScopes'] });
      invalidateRoleLists(queryClient);
      invalidateGlobalUsersDirectory(queryClient);
      close();
    },
    onError: (error: any) => {
      const text = error?.response?.data?.message || 'Failed to assign role.';
      handleAlert({ text, type: 'error' });
      /* Back to the list, with the refusal on it, so nothing looks saved. */
      setRefusal(text);
      setStep('pick');
    },
  });

  const submit = () => {
    if (!selected?.value || !person?.uuid) return;
    assign({ role_uuid: selected.value, users: [person.uuid] });
  };

  const reach = selected ? reachOfRole(selected) : null;
  const fromLabel = current?.display || roleDisplayName(person?.role);
  const canContinue = Boolean(selected) && !selected?.blocked && !unchanged;

  return (
    <Dialog open={open} onOpenChange={(value) => (value ? null : close())}>
      <DialogContent
        className="flex w-[640px] max-w-[calc(100%-2rem)] max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0"
        showCloseButton={false}
      >
        <div className="mcm-page ppl-dlg">
          <div className="ppl-dlg-h">
            <DialogTitle asChild>
              <h2>{step === 'pick' ? `Change role — ${person?.name || 'this person'}` : 'Confirm role change'}</h2>
            </DialogTitle>
            <button type="button" className="pk-ib" aria-label="Close" onClick={close}>
              <X aria-hidden="true" />
            </button>
          </div>
          <DialogDescription className="sr-only">
            Choose a new role for {person?.name || 'this person'}, then confirm it.
          </DialogDescription>

          {step === 'pick' ? (
            <div className="ppl-dlg-b">
              {refusal ? (
                <PkNote tone="bad" testId="change-role-refusal">
                  {refusal}
                </PkNote>
              ) : null}
              {choices.length > 6 ? (
                <div className="pk-sbox ppl-dlg-search">
                  <Search aria-hidden="true" />
                  <input
                    aria-label="Search roles"
                    placeholder="Search roles"
                    value={search}
                    onChange={(e) => setSearch(e.target.value.replace(/^\s+/, ''))}
                  />
                </div>
              ) : null}

              {isLoading ? (
                <p className="ppl-dlg-empty">Loading roles…</p>
              ) : isError ? (
                <p className="ppl-dlg-empty">The roles could not be loaded. Close this and try again.</p>
              ) : shown.length === 0 ? (
                <p className="ppl-dlg-empty">No roles found.</p>
              ) : (
                <div role="radiogroup" aria-label="Role" className="ppl-rolepick">
                  {groups.map(([label, list]) =>
                    list.length ? (
                      <div key={label} className="ppl-rolegroup">
                        <div className="ppl-ruleh">{label}</div>
                        {list.map((choice) => {
                          const on = choice.value === chosen;
                          return (
                            <label
                              key={choice.value}
                              className={`ppl-rp${on ? ' on' : ''}${choice.blocked ? ' dis' : ''}`}
                              title={choice.blocked || undefined}
                            >
                              <input
                                type="radio"
                                name="ppl-role"
                                value={choice.value}
                                checked={on}
                                disabled={Boolean(choice.blocked)}
                                onChange={() => setChosen(choice.value)}
                              />
                              <span className="ppl-rp-text">
                                <span className="ppl-rp-name">
                                  <b>{choice.display}</b>
                                  {isBuiltInRole(choice.stored) && choice.stored !== choice.display ? (
                                    <span className="ppl-rp-key">{choice.stored}</span>
                                  ) : null}
                                  {current?.value === choice.value ? <span className="pk-tag">Current</span> : null}
                                </span>
                                {choice.blocked || choice.blurb ? (
                                  <span className="ppl-rp-d">{choice.blocked || choice.blurb}</span>
                                ) : null}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    ) : null,
                  )}
                </div>
              )}

              {reach ? (
                <div className="ppl-reach">
                  <div className="ppl-ruleh">Reach — {reach.heading}</div>
                  <p>{reach.body}</p>
                  {reach.scoped ? (
                    <p className="ppl-reach-link">
                      <Info aria-hidden="true" />
                      <span>
                        This dialog changes the role only.{' '}
                        <Link to={ADMIN_SCOPE_PATH} onClick={close}>
                          Set their reach on Admin scope
                        </Link>
                        .
                      </span>
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : (
            <div className="ppl-dlg-b">
              <p className="ppl-confirm">
                You are changing the role of <b>{person?.name}</b> from <b>{fromLabel}</b> to{' '}
                <b>{selected?.display}</b>.
              </p>
            </div>
          )}

          <div className="ppl-dlg-f">
            {step === 'pick' ? (
              <>
                <p className="ppl-dlg-sel">
                  Selected: <b>{selected?.display || (person?.role ? roleDisplayName(person.role) : 'No role selected')}</b>
                  {unchanged ? <span> (already their role)</span> : null}
                </p>
                <button type="button" className="pk-btn" onClick={close}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="pk-btn primary"
                  disabled={!canContinue}
                  onClick={() => setStep('confirm')}
                >
                  <Check aria-hidden="true" />
                  Change role
                </button>
              </>
            ) : (
              <>
                <span className="ppl-dlg-sel" />
                <button type="button" className="pk-btn" onClick={() => setStep('pick')} disabled={isPending}>
                  <ArrowLeft aria-hidden="true" />
                  Back
                </button>
                <button type="button" className="pk-btn primary" onClick={submit} disabled={isPending}>
                  <Check aria-hidden="true" />
                  {isPending ? 'Changing…' : 'Yes, change role'}
                </button>
              </>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default ChangeRoleDialog;
