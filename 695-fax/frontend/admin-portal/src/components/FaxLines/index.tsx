/* Fax lines.
 *
 * Every fax line on the platform: the number, the company that holds it, whose
 * it is, when it was added, the licence behind it, the pages it has used of
 * the pages it includes this month, and whether it is live, released and
 * waiting, or gone - and, when asked, what the carrier says about it.
 *
 * A view. Assigning and releasing a line stay in the company's own portal.
 * No fax document, file name or content appears here.
 */
import { AccessDenied } from "../BackOffice/Notice";
import { useAccess } from "../BackOffice/useAccess";
import FaxLinesPanel, { FAX_PERMISSION } from "./FaxLinesPanel";

const FaxLines = () => {
  const { can } = useAccess();
  if (!can(FAX_PERMISSION)) return <AccessDenied permission={FAX_PERMISSION} />;

  return (
    <section
      className="flex h-full min-h-0 w-full min-w-0 flex-col gap-2.5 overflow-y-auto overflow-x-hidden bg-white p-3 lg:p-4"
      data-testid="fax-lines"
    >
      <header className="flex shrink-0 flex-wrap items-baseline gap-x-4 gap-y-0.5">
        <h1 className="text-[18px]! font-semibold leading-[26px] tracking-tight text-secondary">Fax lines</h1>
        <div
          className="min-w-0 text-[12.5px] leading-5 text-grey-800 lg:flex-1 lg:truncate"
          title="Every fax line on the platform. A view: assigning and releasing a line stay in the company’s own portal. No fax document, file name or content is shown here — only what the company’s own Billing shows."
        >
          Every fax line on the platform, to look at only. No fax document, file name or content is shown.
        </div>
      </header>
      <FaxLinesPanel />
    </section>
  );
};

export default FaxLines;
