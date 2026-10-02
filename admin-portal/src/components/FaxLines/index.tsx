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
      className="flex h-full min-h-0 w-full min-w-0 flex-col gap-4 overflow-y-auto overflow-x-hidden bg-white p-4 sm:p-5"
      data-testid="fax-lines"
    >
      <header className="shrink-0">
        <h1 className="text-[20px]! font-semibold leading-7 tracking-tight text-secondary">Fax lines</h1>
        <div className="mt-0.5 max-w-[84ch] text-[13px] leading-5 text-grey-800">
          Every fax line on the platform. This is a view: assigning and releasing a line stay in the company&rsquo;s own portal.
          No fax document, file name or content is shown here &mdash; only what the company&rsquo;s own Billing shows.
        </div>
      </header>
      <FaxLinesPanel />
    </section>
  );
};

export default FaxLines;
