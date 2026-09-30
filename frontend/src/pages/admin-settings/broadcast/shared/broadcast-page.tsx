import type { ReactNode } from 'react';

/**
 * The one page shell RCS, Email and WhatsApp broadcasting all render into.
 *
 * Before this, each channel hand-rolled its own header (different tag, size,
 * border/sticky treatment) and its own padding, so the three looked like
 * three different products. This mirrors `/contact` and `/directory`'s own
 * `.page`/`.page-head` classes (see mcm-page.css) — those classes are already
 * in scope here because every broadcasting route is nested under
 * `AdminHubShell`'s `.mcm-page` wrapper, so no extra class needs adding
 * upstream for this to pick up the same tokens/spacing.
 */
export const BroadcastPage = ({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
}) => (
  <div className="page">
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {description ? <p>{description}</p> : null}
      </div>
      {actions ? <div className="ml-auto flex items-center gap-2 shrink-0">{actions}</div> : null}
    </div>
    {children}
  </div>
);

export default BroadcastPage;
