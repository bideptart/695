import type { MouseEvent, ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';

/* The My Account look for the settings editor (3 Oct 2026 redesign).
 *
 * Only drawn when CommonSettingPermission is given `variant="account"`, which
 * the person's own Preferences page alone passes. The `acct-*` classes are
 * scoped under `.mcm-account` (src/pages/settings/account-shell/account.css),
 * so nothing here can reach the admin screens that share the editor.
 *
 * Presentation only: every row is handed the same open handler, the same
 * "may this be edited" answer and the same lock notes the classic rows use.
 */

export type AccountChipTone = 'on' | 'warn' | 'accent' | 'plain';

/** A heading and one line above a group of rows. */
export const AccountGroup = ({
  title,
  description,
  tag,
  children,
}: {
  title: string;
  description: string;
  /** A small pill beside the heading, e.g. "Saved, not applied yet". */
  tag?: ReactNode;
  children: ReactNode;
}) => (
  <section>
    <div className="acct-group-h">
      <h3>
        {title}
        {tag}
      </h3>
      <p>{description}</p>
    </div>
    <div className="acct-list">{children}</div>
  </section>
);

/* A row a person can click anywhere on, as a shortcut for the chevron. The
   chevron is the real control - a labelled, focusable button that is disabled
   exactly when the classic "Select" button was - so keyboard and screen-reader
   users reach the same dialog through one tab stop, and the row is never a
   button wrapped around other buttons (the error tooltip, the chevron). */
const isInsideControl = (event: MouseEvent<HTMLElement>): boolean => {
  const target = event.target as HTMLElement | null;
  const control = target?.closest?.('button, a, input, select, textarea, [role="switch"], [role="button"]');
  return !!control && control !== event.currentTarget;
};

export const AccountSettingRow = ({
  title,
  titleError,
  hint,
  description,
  notes,
  dotOn,
  chip,
  chipTone = 'plain',
  canOpen,
  onOpen,
  control,
}: {
  title: string;
  /** Shown beside the title, and turns it red, e.g. a validation tooltip. */
  titleError?: ReactNode;
  hint: string;
  /** Today's summary of the saved value. */
  description?: ReactNode;
  /** Lock notes and any other sentence that belongs under the summary. */
  notes?: ReactNode;
  dotOn: boolean;
  chip: string;
  chipTone?: AccountChipTone;
  /** For dialog rows: whether the setting may be changed (not locked). */
  canOpen?: boolean;
  /** For dialog rows: opens the setting's dialog. */
  onOpen?: () => void;
  /** For switch rows: the control itself. Replaces the chevron. */
  control?: ReactNode;
}) => {
  const clickable = !control && !!onOpen && !!canOpen;
  return (
    <div
      className={`acct-row${clickable ? ' clickable' : ''}`}
      onClick={
        clickable
          ? (event) => {
              if (isInsideControl(event)) return;
              onOpen?.();
            }
          : undefined
      }
    >
      <div className="acct-row-text">
        <h4 className={titleError ? 'is-error' : undefined}>
          <span className={`acct-dot${dotOn ? ' on' : ''}`} aria-hidden="true" />
          {title}
          {titleError}
        </h4>
        <p className="acct-row-hint">{hint}</p>
        {description ? <p className="acct-row-desc">{description}</p> : null}
        {notes ? <div className="acct-row-notes">{notes}</div> : null}
      </div>
      <div className="acct-row-ctl">
        <span className={`acct-chip${chipTone === 'plain' ? '' : ` ${chipTone}`}`}>{chip}</span>
        {control ??
          (onOpen ? (
            <button
              type="button"
              className="acct-chev"
              aria-label={`Change ${title}`}
              disabled={!canOpen}
              onClick={(event) => {
                event.stopPropagation();
                if (!canOpen) return;
                onOpen();
              }}
            >
              <ChevronRight aria-hidden="true" />
            </button>
          ) : null)}
      </div>
    </div>
  );
};
