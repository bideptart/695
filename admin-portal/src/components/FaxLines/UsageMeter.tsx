/* Pages used of pages included, as a small bar with its sentence.
 *
 * A line whose usage could not be asked, or that has no allowance, gets no
 * bar: a bar at nought would read as "nothing used". The words say which.
 */
import { memo } from "react";
import type { UsageMeterState } from "./faxLines";

const FILL: Record<UsageMeterState["tone"], string> = {
  ok: "bg-[#12805c]",
  warn: "bg-[#b07d18]",
  full: "bg-[#b42318]",
  none: "",
  unknown: "",
};

interface UsageMeterProps {
  usage: UsageMeterState;
  /**
   * The line under the meter, in place of the usage's own note - for a cell
   * that carries the licence as well. The note it replaces stays in the tooltip.
   */
  under?: string;
  /** On a card: every sentence in full, on as many lines as it takes. In a table cell each is one line. */
  wrap?: boolean;
}

const UsageMeter = ({ usage, under, wrap = false }: UsageMeterProps) => {
  const note = under ?? usage.warning ?? usage.detail;
  /* Only a warning is coloured. What else the server counted is a plain note, whatever the bar's colour. */
  const warned = under === undefined && Boolean(usage.warning);
  const noteTone = !warned ? "text-grey-700" : usage.tone === "full" ? "text-[#9c1f15]" : usage.tone === "warn" ? "text-[#8a5f0b]" : "text-grey-700";
  const title = [usage.text, usage.warning, usage.detail, under].filter(Boolean).join(" — ");
  const line = wrap ? "whitespace-normal break-words" : "truncate";
  return (
    <div className="min-w-0" title={wrap ? undefined : title} data-usage-tone={usage.tone}>
      <div className={`${line} text-[13px] leading-5 ${usage.percent === null ? "font-medium text-grey-800" : "text-secondary"}`}>{usage.text}</div>
      {usage.percent !== null ? (
        <div
          role="meter"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={usage.percent}
          aria-label={usage.text}
          className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[#eef1f5]"
        >
          <div className={`h-full rounded-full ${FILL[usage.tone]}`} style={{ width: `${usage.percent}%` }} />
        </div>
      ) : null}
      {note ? <div className={`mt-0.5 ${line} text-[12px] leading-4 ${noteTone}`}>{note}</div> : null}
      {/* On a card both are said: the warning, and what else the server counted. */}
      {wrap && usage.warning && usage.detail ? <div className="whitespace-normal break-words text-[12px] leading-4 text-grey-700">{usage.detail}</div> : null}
    </div>
  );
};

export default memo(UsageMeter);
