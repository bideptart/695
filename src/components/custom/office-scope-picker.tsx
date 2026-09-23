/* C3 on the /admin-scope screen: is_admin, and WHICH offices.
 *
 * Three things this control has to get right, because each one is a way an
 * administrator ends up editing somebody in another city:
 *
 *   1. "All offices" is a CHOICE somebody makes, shown as a choice. It is
 *      never what happens because the list below was left empty.
 *   2. An empty list says "covers nobody", loudly, while they are looking at
 *      it — not after they save and wonder why nothing works.
 *   3. People with no office at all are flagged, because no office list will
 *      ever reach them and that surprises everybody the first time.
 *
 * 375px first: the office list is a single column of full-width rows with
 * 44px touch targets, and nothing here needs horizontal room.
 */

import { type ReactNode } from 'react';

import { ALL_OFFICES, cleanIdList, isOfficeIdLike, OfficeScope } from '@/lib/account-role-model';

export interface OfficeOption {
  uuid: string;
  name: string;
  /** How many people sit there, when we know. */
  people?: number;
}

export interface OfficeScopePickerProps {
  isAdmin: boolean;
  onIsAdminChange: (next: boolean) => void;
  value: OfficeScope;
  onChange: (next: OfficeScope) => void;
  offices: OfficeOption[];
  /** People with no office. They are reachable by "All offices" only. */
  peopleWithNoOffice?: number;
  disabled?: boolean;
  /** True only once the server refuses live. Ships false — see ADMIN_SCOPE_ENFORCE. */
  enforced?: boolean;
  /** Being an administrator is a grant and comes from the role, so a screen
      that may not change roles shows the flag instead of offering it. The
      server refuses an is_admin field in a scope write for the same reason. */
  adminFlagReadOnly?: boolean;
  /** Where the flag really comes from, and where to go to change it. */
  adminFlagNote?: ReactNode;
}

export function OfficeScopePicker({
  isAdmin,
  onIsAdminChange,
  value,
  onChange,
  offices,
  peopleWithNoOffice = 0,
  disabled = false,
  enforced = false,
  adminFlagReadOnly = false,
  adminFlagNote,
}: OfficeScopePickerProps) {
  const all = value === ALL_OFFICES;
  const chosen = all ? [] : cleanIdList(value, isOfficeIdLike);
  const coversNobody = isAdmin && !all && chosen.length === 0;
  const everyOfficeTicked = !all && offices.length > 0 && chosen.length === offices.length;

  const toggle = (uuid: string) => {
    if (all) return;
    onChange(chosen.includes(uuid) ? chosen.filter((id) => id !== uuid) : [...chosen, uuid]);
  };

  return (
    <div className="flex w-full flex-col gap-3">
      {adminFlagReadOnly ? (
        <div className="flex min-h-[44px] flex-col justify-center gap-0.5">
          <p className="text-[14px]">
            {isAdmin
              ? 'This person administers other people.'
              : 'This person administers nobody.'}
          </p>
          {adminFlagNote ? (
            <p className="text-[12px] text-[var(--ink-4)]">{adminFlagNote}</p>
          ) : null}
        </div>
      ) : (
        <label className="flex min-h-[44px] items-center gap-2 text-[14px]">
          <input
            type="checkbox"
            checked={isAdmin}
            disabled={disabled}
            onChange={(event) => onIsAdminChange(event.target.checked)}
          />
          This person administers other people
        </label>
      )}

      {!isAdmin ? (
        <p className="text-[12px] text-[var(--ink-4)]">
          They can change their own settings and nobody else&rsquo;s.
        </p>
      ) : (
        <>
          <fieldset className="flex flex-col gap-2 border-0 p-0" disabled={disabled}>
            <legend className="mb-1 text-[12px] font-medium text-[var(--ink-3)]">Which offices?</legend>

            <label className="flex min-h-[44px] items-center gap-2 rounded-md border border-[var(--line-2)] px-3 text-[14px]">
              <input
                type="radio"
                name="office-scope-kind"
                checked={all}
                onChange={() => onChange(ALL_OFFICES)}
              />
              <span>
                All offices
                <span className="block text-[11px] text-[var(--ink-4)]">
                  Every office you have now, and every office you open later.
                </span>
              </span>
            </label>

            <label className="flex min-h-[44px] items-center gap-2 rounded-md border border-[var(--line-2)] px-3 text-[14px]">
              <input
                type="radio"
                name="office-scope-kind"
                checked={!all}
                onChange={() => onChange(chosen)}
              />
              <span>
                Only the offices I tick
                <span className="block text-[11px] text-[var(--ink-4)]">
                  Tick one for an office admin, several for somebody covering a region.
                </span>
              </span>
            </label>
          </fieldset>

          {!all ? (
            <ul className="flex list-none flex-col gap-1 p-0">
              {offices.map((office) => (
                <li key={office.uuid}>
                  <label className="flex min-h-[44px] w-full items-center gap-2 rounded-md px-2 text-[14px]">
                    <input
                      type="checkbox"
                      checked={chosen.includes(office.uuid)}
                      disabled={disabled}
                      onChange={() => toggle(office.uuid)}
                    />
                    <span className="flex-1">{office.name}</span>
                    {typeof office.people === 'number' ? (
                      <span className="text-[11px] text-[var(--ink-4)]">{office.people} people</span>
                    ) : null}
                  </label>
                </li>
              ))}
              {offices.length === 0 ? (
                <li className="px-2 py-2 text-[12px] text-[var(--ink-4)]">
                  You have no offices yet, so there is nothing to tick. Add an office first.
                </li>
              ) : null}
            </ul>
          ) : null}

          {coversNobody ? (
            <p role="alert" className="rounded-md border border-[var(--warn-2,#d97706)] px-3 py-2 text-[12px]">
              <strong>This covers nobody.</strong> With no office ticked, this person administers
              no one at all. Tick at least one office, or choose &ldquo;All offices&rdquo;.
            </p>
          ) : null}

          {everyOfficeTicked ? (
            <p className="text-[12px] text-[var(--ink-4)]">
              You have ticked every office you have today. That is not the same as
              &ldquo;All offices&rdquo; &mdash; the next office you open would not be covered.
            </p>
          ) : null}

          {peopleWithNoOffice > 0 && !all ? (
            <p className="text-[12px] text-[var(--ink-4)]">
              {peopleWithNoOffice === 1
                ? '1 person has no office set, so no ticked list will reach them.'
                : `${peopleWithNoOffice} people have no office set, so no ticked list will reach them.`}{' '}
              Give them an office, or choose &ldquo;All offices&rdquo;.
            </p>
          ) : null}
        </>
      )}

      {!enforced ? (
        <p className="text-[12px] text-[var(--ink-4)]">
          Saved now, and <strong>not yet enforced</strong>. The live server runs this check in
          watch-only mode, so it writes down what it would have refused and lets the request
          through. Takes effect after the next release turns it on.
        </p>
      ) : null}
    </div>
  );
}

export default OfficeScopePicker;
