/* "Who does this apply to?" — asked when a company or office default changes.
 *
 * §5 of the handover pack describes this and calls it already built. The audit
 * proved it is not live and not in `main`. This is the screen half; the
 * decisions are all in `src/lib/company-apply-scope.ts`, which is pure and
 * tested, so nothing here decides anything.
 *
 * WHAT IT REFUSES TO DO
 *
 * It never offers an answer the platform cannot deliver. Until
 * `POST /api/company/apply-scope` is deployed the only honest answer is the
 * middle one — which is what the resolver already does at read time — so that
 * is the only one shown, with a sentence saying what WILL happen rather than a
 * greyed radio with no explanation.
 *
 * Laid out to work at 375px: one column, no fixed widths, the count sentence
 * wraps, and the confirmation box is full width.
 */

import { useEffect, useMemo, useState, type FC } from 'react';
import AlertConfirm from '@/components/custom/alert-confirm';
import {
  APPLY_SCOPE_CHOICES,
  APPLY_SCOPE_DEFAULT,
  availableScopes,
  confirmationAccepted,
  confirmationRequired,
  describeCounts,
  fieldLabel,
  planApplyScope,
  unavailableNote,
  type ApplyLevel,
  type ApplyScope,
  type ScopePlan,
} from '@/lib/company-apply-scope';
import type { ApplyPushField } from '@/lib/company-apply-push';

export interface ApplyScopeDialogProps {
  open: boolean;
  setOpen: (open: boolean) => void;
  /** Which level is saving. Both ask the same question. */
  level: ApplyLevel;
  /** The settings about to be saved. */
  companySettings: unknown;
  /** The settings as they are now, for "only new people". */
  previousCompanySettings: unknown;
  /** The people in scope, as the user list hands them back. */
  people: any[];
  /** The rules this save is changing. */
  fields: ApplyPushField[];
  /** Whether the server can run anything but the middle answer. */
  endpointPresent: boolean;
  /** Called with the chosen answer and its plan. The caller saves and runs. */
  onConfirm: (scope: ApplyScope, plan: ScopePlan) => void;
  /** True while the save is in flight. */
  saving?: boolean;
}

const ApplyScopeDialog: FC<ApplyScopeDialogProps> = ({
  open,
  setOpen,
  level,
  companySettings,
  previousCompanySettings,
  people,
  fields,
  endpointPresent,
  onConfirm,
  saving = false,
}) => {
  const offered = useMemo(() => availableScopes(endpointPresent), [endpointPresent]);
  const [scope, setScope] = useState<ApplyScope>(APPLY_SCOPE_DEFAULT);
  const [typed, setTyped] = useState('');

  /* Reopening asks the question again from the top. A dialog that remembers
     "everyone" from last time is a dialog that applies it by muscle memory. */
  useEffect(() => {
    if (open) {
      setScope(APPLY_SCOPE_DEFAULT);
      setTyped('');
    }
  }, [open]);

  const plan = useMemo(
    () =>
      planApplyScope({
        scope,
        companySettings,
        previousCompanySettings,
        people,
        fields,
        level,
      }),
    [scope, companySettings, previousCompanySettings, people, fields, level],
  );

  const required = confirmationRequired(plan);
  const accepted = confirmationAccepted(plan, typed);
  const note = unavailableNote(endpointPresent);

  const body = (
    <div className="flex flex-col gap-3 text-left">
      <p className="text-sm text-gray-700">
        You are changing {fields.length === 1 ? 'one setting' : `${fields.length} settings`}
        {fields.length ? `: ${fields.map(fieldLabel).join(', ').toLowerCase()}.` : '.'}
      </p>

      {/* THE LIVE COUNT. Counted from the people this save can reach, through
          the same resolver the save uses, so the preview cannot say one thing
          and the save do another. */}
      <p className="rounded-md bg-gray-50 px-3 py-2 text-sm text-gray-900">
        {describeCounts(plan.counts)}
      </p>

      <fieldset className="flex flex-col gap-2">
        <legend className="sr-only">Who this applies to</legend>
        {APPLY_SCOPE_CHOICES.filter((choice) => offered.includes(choice.scope)).map((choice) => (
          <label
            key={choice.scope}
            className="flex items-start gap-2 rounded-md border border-gray-200 p-2.5"
          >
            <input
              type="radio"
              name="apply-scope"
              className="mt-0.5 flex-none"
              checked={scope === choice.scope}
              onChange={() => {
                setScope(choice.scope);
                setTyped('');
              }}
            />
            <span className="min-w-0">
              <span className="block text-sm font-medium text-gray-900">{choice.label}</span>
              <span className="block text-xs leading-relaxed text-gray-600">{choice.detail}</span>
            </span>
          </label>
        ))}
      </fieldset>

      {note ? (
        <p role="note" tabIndex={0} className="rounded-md bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900">
          {note}
        </p>
      ) : null}

      <p className="text-xs text-gray-600">{plan.summary}</p>

      {/* The one that overrules people's own choices says whose, by name. */}
      {plan.recordingOverrides.length > 0 ? (
        <p className="rounded-md bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900">
          {plan.recordingOverrides.length === 1 ? 'One person' : `${plan.recordingOverrides.length} people`} turned call
          recording off for themselves and this turns it back on for them:{' '}
          {plan.recordingOverrides.map((row) => row.name).join(', ')}. That is recorded against your
          name.
        </p>
      ) : null}

      {required ? (
        <label className="flex flex-col gap-1">
          <span className="text-xs text-gray-700">
            Type <strong>{required}</strong> to confirm you are changing {required}{' '}
            {required === '1' ? 'person’s' : 'people’s'} own setting.
          </span>
          <input
            type="text"
            inputMode="numeric"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            className="w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm"
            aria-label={`Type ${required} to confirm`}
          />
        </label>
      ) : null}
    </div>
  );

  return (
    <AlertConfirm
      open={open}
      setOpen={setOpen}
      headerText="Who does this apply to?"
      descriptionTextComp={body}
      closeBtnText="Cancel"
      confirmBtnText={plan.nothingToWrite ? 'Save' : 'Save and apply'}
      confirmBtnDisabled={!accepted || saving}
      apiLoading={saving}
      onConfirm={() => onConfirm(scope, plan)}
    />
  );
};

export default ApplyScopeDialog;
