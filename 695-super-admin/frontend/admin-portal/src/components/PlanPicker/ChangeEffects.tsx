/* "What this change does", shown before a plan change is saved: a sentence per
 * thing it touches, and - first, in red - whatever stops it.
 *
 * The sentences are lib/planChange's, held there to what the server does.
 */
import type { PlanChangeEffects } from "@/lib/planChange";

const ChangeEffects = ({ lines, blockers = [] }: { lines: PlanChangeEffects["lines"]; blockers?: string[] }) => {
  if (!lines.length && !blockers.length) return null;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {blockers.length ? (
        <ul role="alert" className="flex flex-col gap-1 rounded-lg border border-red/30 bg-red/5 px-3 py-2 text-[13px] text-red">
          {blockers.map((blocker) => (
            <li key={blocker}>{blocker}</li>
          ))}
        </ul>
      ) : null}
      {lines.length ? (
        <section aria-label="What this change does" className="rounded-lg border border-grey-300 bg-grey-100 px-3 py-2">
          <h4 className="text-[12px]! font-semibold uppercase tracking-wide text-grey-800">What this change does</h4>
          <dl className="mt-1 flex flex-col gap-2">
            {lines.map((line) => (
              <div key={line.about} className="min-w-0">
                <dt className="text-[12px] font-semibold text-grey-900">{line.about}</dt>
                <dd className={`break-words text-[13px] leading-snug ${line.tone === "warning" ? "font-medium text-red" : "text-grey-900"}`}>{line.text}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}
    </div>
  );
};

export default ChangeEffects;
