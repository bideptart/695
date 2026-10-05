/* The Companies list below 1024 px: a card a company, in place of a table
 * that would scroll sideways and leave its status, plan and wallet off the
 * screen.
 *
 * The same rows the table holds (the page the shared table has just read),
 * the same pieces of each row (CompanyCells), and the same actions: open the
 * company, Manage, the row's menu, and the checkbox that selects it for
 * Manage selected - named as the table names it, so it is the same control.
 * From 1024 px this is not drawn and the table is.
 */
import FormSelect from "@/Widgets/FormSelect";
import type { FormSelectProps } from "@/Widgets/FormSelect/type";
import { Icon } from "@/assets";
import { PeriodCell, PlanCell, SeatsCell, StatusCell, WalletCell } from "./CompanyCells";
import { createdOf } from "./companyRow";

type Row = Record<string, unknown> & { uuid?: string; name?: string };

interface CompanyCardsProps {
  rows: Row[];
  selected: Record<string, Row>;
  allOnPageSelected: boolean;
  onTogglePage: () => void;
  onToggle: (row: Row) => void;
  onManage: (row: Row) => void;
  onOpen: (row: Row) => void;
  /** The row's menu, as the table's Actions column builds it. */
  actions: (row: Row) => NonNullable<FormSelectProps["options"]>;
}

const Label = ({ children }: { children: string }) => <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-grey-700">{children}</span>;

const CompanyCards = ({ rows, selected, allOnPageSelected, onTogglePage, onToggle, onManage, onOpen, actions }: CompanyCardsProps) => {
  if (!rows.length) return null;
  return (
    <div className="flex min-w-0 flex-col gap-2 lg:hidden" data-testid="company-cards">
      <label className="flex w-fit cursor-pointer items-center gap-2 px-1 text-[12.5px] font-medium text-grey-800">
        <input type="checkbox" aria-label="Select all on this page" checked={allOnPageSelected} onChange={onTogglePage} className="h-5 w-5 cursor-pointer rounded border-grey-400" />
        Select all on this page
      </label>
      <ul aria-label="Companies" className="grid min-w-0 grid-cols-1 gap-2.5 sm:grid-cols-2">
        {rows.map((row) => {
          const name = typeof row.name === "string" && row.name ? row.name : "Company";
          const created = createdOf(row);
          const chosen = Boolean(row.uuid && selected[row.uuid]);
          return (
            <li
              key={row.uuid ?? name}
              className={`flex min-w-0 flex-col gap-3 rounded-2xl border bg-white p-3.5 shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition-colors motion-reduce:transition-none ${chosen ? "border-primary ring-1 ring-primary/30" : "border-[#e4e9f1]"}`}
              data-testid="company-card"
            >
              <div className="flex min-w-0 items-start gap-2.5">
                <input
                  type="checkbox"
                  aria-label={`Select ${name}`}
                  checked={chosen}
                  onChange={() => onToggle(row)}
                  className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer rounded border-grey-400"
                />
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => onOpen(row)}
                    className="block max-w-full truncate text-left text-[15px] font-semibold leading-5 text-secondary outline-none hover:text-primary-500 hover:underline focus-visible:ring-2 focus-visible:ring-primary/40"
                    title={name}
                  >
                    {name}
                  </button>
                  <span className="block text-[12px] leading-4 text-grey-700">{created ? `Since ${created}` : "Created: not sent"}</span>
                </div>
                <StatusCell row={row} />
              </div>

              <div className="grid min-w-0 grid-cols-2 gap-x-3 gap-y-2.5">
                <div className="min-w-0">
                  <Label>Plan</Label>
                  <PlanCell row={row} />
                </div>
                <div className="min-w-0">
                  <Label>Plan period</Label>
                  <PeriodCell row={row} />
                </div>
                <div className="min-w-0">
                  <Label>Seats</Label>
                  <SeatsCell row={row} />
                </div>
                <div className="min-w-0">
                  <Label>Wallet</Label>
                  <span className="block [&>span]:text-left">
                    <WalletCell value={row.amount} />
                  </span>
                </div>
              </div>

              <div className="flex min-w-0 items-center justify-between gap-2 border-t border-[#eef1f5] pt-2.5">
                <button
                  type="button"
                  onClick={() => onManage(row)}
                  className="inline-flex h-9 items-center rounded-lg border border-primary/50 bg-white px-3.5 text-[13px] font-semibold text-primary-500 transition-colors hover:border-primary hover:bg-primary hover:text-white motion-reduce:transition-none"
                >
                  Manage
                </button>
                <span className="text-secondary-900">
                  <FormSelect
                    bgClasses="bg-none"
                    extraClasses="border-0 shadow-none"
                    btnMinWidth="min-w-1"
                    padding="p-1.5"
                    icon={<Icon name="MenuDots" className="ml-auto h-4 w-4 rotate-90" />}
                    options={actions(row)}
                    isActionDropdown={true}
                  />
                </span>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
};

export default CompanyCards;
