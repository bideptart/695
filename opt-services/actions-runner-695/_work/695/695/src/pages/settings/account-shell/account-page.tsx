import { useState, type ReactNode, type UIEvent } from 'react';
import '@/components/mcm/mcm-page.css';
import './account.css';

/**
 * The frame every My Account screen sits in (3 Oct 2026 redesign).
 *
 * One scrolling column with a sticky head: the "MY ACCOUNT" eyebrow, the
 * screen's name, one line saying what it is for, and the screen's main action
 * (usually its Save button) on the right. The head picks up a soft shadow once
 * the body scrolls under it.
 *
 * Presentation only. Each screen keeps its own form, save path and locks; it
 * passes its Save button in as `actions` exactly as it rendered it before, with
 * the same `type`, `form`, `disabled` and `title`.
 */
export const AccountPage = ({
  title,
  description,
  actions,
  children,
  onScroll,
  className,
}: {
  title: string;
  description?: ReactNode;
  /** Right-aligned head controls, e.g. the screen's Save button. */
  actions?: ReactNode;
  children: ReactNode;
  /** Screens that already listened to their own scroll keep doing so. */
  onScroll?: (event: UIEvent<HTMLElement>) => void;
  className?: string;
}) => {
  const [scrolled, setScrolled] = useState(false);
  return (
    <section
      className={`mcm-account${className ? ` ${className}` : ''}`}
      onScroll={(event) => {
        const next = event.currentTarget.scrollTop > 4;
        if (next !== scrolled) setScrolled(next);
        onScroll?.(event);
      }}
    >
      <header className={`acct-top${scrolled ? ' scrolled' : ''}`}>
        <div className="acct-top-text">
          <span className="acct-crumb">My account</span>
          <h1>{title}</h1>
          {description ? <p className="acct-sub">{description}</p> : null}
        </div>
        {actions ? <div className="acct-top-actions">{actions}</div> : null}
      </header>
      {children}
    </section>
  );
};

export default AccountPage;
