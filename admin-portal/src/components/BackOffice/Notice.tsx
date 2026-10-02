/* The states a list can be in when it has no rows to show: refused, waiting
 * for the server update, failed, or simply empty. Each is drawn where the rows
 * would be, in the same box, so nothing on the page moves when one replaces
 * another. A refusal and a missing route are not errors and are not dressed as
 * one: no red, and no "Try again" that could not change the answer.
 *
 * Everything printed here is text. A sentence from the server is rendered as
 * text by React, never as markup.
 */
import type { ReactNode } from "react";
import { CircleAlert, Inbox, Lock, ServerCog } from "lucide-react";
import { deniedCopy } from "./access";
import { failureWords, type Failure } from "./failure";

type Tone = "refused" | "update" | "failed" | "empty";

const ICON = { refused: Lock, update: ServerCog, failed: CircleAlert, empty: Inbox } as const;
const ICON_TONE: Record<Tone, string> = {
  refused: "bg-[#eef1f5] text-[#475467]",
  update: "bg-[#eef4ff] text-[#2b5fb8]",
  failed: "bg-[#fdf1f0] text-[#b42318]",
  empty: "bg-[#f2f4f7] text-[#667085]",
};

export const StateNotice = ({
  tone,
  title,
  children,
  action,
  compact = false,
  testId,
}: {
  tone: Tone;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  compact?: boolean;
  testId?: string;
}) => {
  const Icon = ICON[tone];
  return (
    <div
      role={tone === "failed" ? "alert" : "status"}
      data-testid={testId ?? `notice-${tone}`}
      className={`flex w-full min-w-0 items-start gap-3 text-left ${compact ? "py-3" : "mx-auto max-w-[560px] px-4 py-10"}`}
    >
      <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${ICON_TONE[tone]}`}>
        <Icon className="h-[18px] w-[18px]" strokeWidth={1.9} aria-hidden="true" />
      </span>
      <div className="min-w-0 whitespace-normal">
        <div className="text-[14px] font-semibold leading-5 text-secondary">{title}</div>
        {children ? <div className="mt-1 text-[13px] leading-5 text-grey-800">{children}</div> : null}
        {action ? <div className="mt-3">{action}</div> : null}
      </div>
    </div>
  );
};

export const RetryButton = ({ onClick, label = "Try again" }: { onClick: () => void; label?: string }) => (
  <button
    type="button"
    onClick={onClick}
    className="rounded-lg border border-grey-400 bg-white px-3 py-1.5 text-[13px] font-medium text-secondary hover:border-primary hover:text-primary"
  >
    {label}
  </button>
);

/** A failure, said as what it is. `what` names the thing mid-sentence: "fax lines". */
export const FailureNotice = ({
  failure,
  what,
  permission,
  onRetry,
  compact,
}: {
  failure: Failure;
  what: string;
  permission?: string | null;
  onRetry?: () => void;
  compact?: boolean;
}) => {
  const words = failureWords(failure, what, permission);
  const tone: Tone = failure.kind === "refused" ? "refused" : failure.kind === "needs-update" ? "update" : "failed";
  return (
    <StateNotice
      tone={tone}
      title={words.title}
      compact={compact}
      testId={`notice-${failure.kind}`}
      action={words.canRetry && onRetry ? <RetryButton onClick={onRetry} /> : undefined}
    >
      {words.body}
    </StateNotice>
  );
};

/** A whole screen the administrator may not open. */
export const AccessDenied = ({ permission }: { permission?: string | null }) => (
  <section className="flex h-full w-full min-w-0 items-start justify-center overflow-y-auto bg-white">
    <StateNotice tone="refused" title="No access" testId="access-denied">
      {deniedCopy(permission)}
    </StateNotice>
  </section>
);
