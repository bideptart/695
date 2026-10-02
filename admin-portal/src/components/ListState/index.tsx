/* The states a list can be in when it has no rows to draw: still loading,
 * nothing to show, refused, or failed.
 *
 * A REFUSAL IS NOT A BREAKAGE. When the server answers 403 the administrator
 * has not been let in, and "Unable to load - Try again" in red is wrong twice:
 * trying again will be refused again, and nothing is broken. So a refusal gets
 * its own words and no retry button; only a failure that might pass the second
 * time is offered one.
 *
 * Everything shown here is rendered as text. The server's message, when there
 * is one, goes on the page as a string - never as markup.
 */
import { ReactNode } from "react";
import Spinner from "../Spinner";
import { NotFoundNew } from "../../assets/Icons";

interface HttpFailure {
  response?: { status?: number; data?: { message?: unknown; data?: { message?: unknown } } };
  message?: unknown;
}

/** What a failed request was: a refusal (403), or something else. */
export const failureKind = (error: unknown): "refused" | "failed" => ((error as HttpFailure | null)?.response?.status === 403 ? "refused" : "failed");

/** The server's own sentence for a failure, as text, or "". */
export const failureMessage = (error: unknown): string => {
  const failure = (error ?? {}) as HttpFailure;
  const said = failure.response?.data?.data?.message ?? failure.response?.data?.message ?? failure.message;
  return typeof said === "string" ? said : "";
};

const Frame = ({ children, compact }: { children: ReactNode; compact: boolean }) => (
  <div className={`flex w-full flex-col items-center justify-center gap-2 px-4 text-center ${compact ? "py-6" : "min-h-[14rem] py-10"}`}>{children}</div>
);

export const ListLoading = ({ what = "", compact = false }: { what?: string; compact?: boolean }) => (
  <Frame compact={compact}>
    <div role="status" aria-live="polite" className="flex flex-col items-center gap-3">
      <Spinner />
      <p className="text-sm text-grey-700">{what ? `Loading ${what}…` : "Loading…"}</p>
    </div>
  </Frame>
);

export const ListEmpty = ({ title, detail = "", action = null, compact = false }: { title: string; detail?: string; action?: ReactNode; compact?: boolean }) => (
  <Frame compact={compact}>
    {compact ? null : <NotFoundNew className="h-auto w-28" />}
    <p className="text-sm font-semibold text-grey-900">{title}</p>
    {detail ? <p className="max-w-[60ch] text-[13px] text-grey-700">{detail}</p> : null}
    {action}
  </Frame>
);

export const ListRefused = ({ what, compact = false }: { what: string; compact?: boolean }) => (
  <Frame compact={compact}>
    <div role="alert" className="max-w-[60ch] rounded-lg border border-grey-400 bg-grey-100 px-5 py-4">
      <p className="text-sm font-semibold text-grey-900">You do not have access to {what}.</p>
      <p className="mt-1 text-[13px] text-grey-700">The server refused this request for your account. Nothing is broken, and trying again will not change it - ask an administrator who manages access.</p>
    </div>
  </Frame>
);

export const ListFailed = ({ what, error, onRetry, compact = false }: { what: string; error?: unknown; onRetry?: () => void; compact?: boolean }) => {
  const said = failureMessage(error);
  return (
    <Frame compact={compact}>
      <div role="alert" className="max-w-[60ch] rounded-lg border border-red/30 bg-red/5 px-5 py-4">
        <p className="text-sm font-semibold text-red">{what} could not be loaded.</p>
        {said ? <p className="mt-1 break-words text-[13px] text-grey-800">{said}</p> : null}
        {onRetry ? (
          <button type="button" onClick={onRetry} className="mt-3 rounded-lg border border-red/40 bg-white px-3 py-1.5 text-sm font-semibold text-red hover:bg-red/5">
            Try again
          </button>
        ) : null}
      </div>
    </Frame>
  );
};

/** The right one of the four for a query, or null when there are rows to
    draw. `what` names the list in the plural, lower case: "plans". */
export const listStateFor = ({
  what,
  isLoading,
  error,
  isEmpty,
  onRetry,
  empty,
  compact = false,
}: {
  what: string;
  isLoading: boolean;
  error: unknown;
  isEmpty: boolean;
  onRetry?: () => void;
  empty: { title: string; detail?: string; action?: ReactNode };
  compact?: boolean;
}): ReactNode => {
  if (isLoading) return <ListLoading what={what} compact={compact} />;
  if (error) {
    return failureKind(error) === "refused" ? (
      <ListRefused what={what} compact={compact} />
    ) : (
      <ListFailed what={`The ${what}`} error={error} onRetry={onRetry} compact={compact} />
    );
  }
  if (isEmpty) return <ListEmpty title={empty.title} detail={empty.detail} action={empty.action} compact={compact} />;
  return null;
};
