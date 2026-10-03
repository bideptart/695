/* What a card shows for a section that is not ready. */
import type { ReactNode } from "react";
import { FailureNotice, StateNotice } from "../../BackOffice/Notice";
import { deniedCopy } from "../../BackOffice/access";
import type { Section } from "../useDashboardData";

/**
 * What a card shows for a section that is not ready: the skeleton while it is
 * asked, and otherwise a notice in the same room. `null` when the section is
 * ready and the card draws its figures.
 */
export const sectionState = <T,>(
  section: Section<T>,
  { what, permission, skeleton }: { what: string; permission?: string; skeleton: ReactNode },
): ReactNode | null => {
  switch (section.phase) {
    case "loading":
      return <div aria-busy="true" aria-label={`Loading ${what}`} className="flex min-h-0 flex-1 flex-col">{skeleton}</div>;
    case "refused-here":
      return (
        <StateNotice tone="refused" title="No access" compact testId="notice-refused">
          {deniedCopy(permission)}
        </StateNotice>
      );
    case "failed":
      return section.failure ? <FailureNotice failure={section.failure} what={what} permission={permission} onRetry={section.retry} compact /> : null;
    case "unreadable":
      return (
        <StateNotice tone="failed" title={`Could not read ${what}`} compact testId="notice-unreadable">
          The server answered, but not with the figures this card shows. Nothing is shown rather than a guess.
        </StateNotice>
      );
    default:
      return null;
  }
};
