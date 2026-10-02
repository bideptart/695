/* Pages used of pages included, as a small bar with its sentence.
 *
 * A line whose usage could not be asked, or that has no allowance, gets no
 * bar: a bar at nought would read as "nothing used". The words say which.
 */
import { memo } from "react";
import { Pill } from "../BackOffice/Pill";
import type { UnderTheMeter, UsageMeterState } from "./faxLines";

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
   * For the folded table, where one cell carries the pages and the licence:
   * the licence goes under the meter, the first line is the compact one
   * (usage.line), and a line with no bar prints its pages (usage.figures).
   * Whatever is said there in fewer words is whole in the tooltip.
   */
  under?: UnderTheMeter;
  /** On a card: every sentence in full, on as many lines as it takes. In a table cell each is one line. */
  wrap?: boolean;
}

const ALERT_TONE = { ending: "amber", ended: "red" } as const;

const UsageMeter = ({ usage, under, wrap = false }: UsageMeterProps) => {
  const folded = under !== undefined;
  const note = usage.warning ?? usage.detail;
  /* Only a warning is coloured. What else the server counted is a plain note, whatever the bar's colour. */
  const noteTone = !usage.warning ? "text-grey-700" : usage.tone === "full" ? "text-[#9c1f15]" : usage.tone === "warn" ? "text-[#8a5f0b]" : "text-grey-700";
  const title = [usage.text, usage.warning, usage.detail, under?.title].filter(Boolean).join(" — ");
  const line = wrap ? "whitespace-normal break-words" : "truncate";
  const hasBar = usage.percent !== null;
  return (
    <div className="min-w-0" title={wrap ? undefined : title} data-usage-tone={usage.tone}>
      {/* Folded and with no bar there are three lines of words in the row's height: the first is set a little closer. */}
      <div className={`${line} text-[13px] ${folded && !hasBar ? "leading-[17px]" : "leading-5"} ${hasBar ? "text-secondary" : "font-medium text-grey-800"}`}>
        {folded ? usage.line : usage.text}
      </div>
      {hasBar ? (
        <div
          role="meter"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={usage.percent ?? 0}
          aria-label={usage.text}
          className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[#eef1f5]"
        >
          <div className={`h-full rounded-full ${FILL[usage.tone]}`} style={{ width: `${usage.percent}%` }} />
        </div>
      ) : null}
      {folded ? (
        <>
          {usage.figures ? <div className="truncate text-[12px] leading-4 text-grey-800">{usage.figures}</div> : null}
          <div className={`flex min-w-0 items-center gap-1.5 text-[12px] leading-4 text-grey-700 ${hasBar ? "mt-0.5" : ""}`} data-licence-alert={under.alert ?? undefined}>
            {under.alert ? (
              /* Cancelled, ending or ended: coloured, and first on the line. */
              <Pill tone={ALERT_TONE[under.alert]} dense>
                {under.licence}
              </Pill>
            ) : (
              <span className="shrink-0">{under.licence}</span>
            )}
            {under.rest ? <span className="min-w-0 truncate">&middot; {under.rest}</span> : null}
          </div>
        </>
      ) : (
        <>
          {note ? <div className={`mt-0.5 ${line} text-[12px] leading-4 ${noteTone}`}>{note}</div> : null}
          {/* On a card both are said: the warning, and what else the server counted. */}
          {wrap && usage.warning && usage.detail ? <div className="whitespace-normal break-words text-[12px] leading-4 text-grey-700">{usage.detail}</div> : null}
        </>
      )}
    </div>
  );
};

export default memo(UsageMeter);
