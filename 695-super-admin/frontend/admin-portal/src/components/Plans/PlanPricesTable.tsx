/* A plan's prices, cycle by cycle: the list price, the discounted price when a
 * discount is switched on, and what a company is charged.
 *
 * The Plans list used to open CostDetails for this, which prints
 * `Number(x || 0).toFixed(2)` in every box - so a cycle the plan has no price
 * for read "$0.00", a claim that it is free. Here a price that is not there
 * reads "not set", and a quoted plan says it is quoted. A row that holds 0
 * for a cycle nobody priced is "not set" too, in the list-price column as in
 * the charged one - it is $0.00 nowhere. (CostDetails itself is still what the
 * number-cost and custom-plan screens open, and is unchanged.)
 */
import { cyclePricesOf, money, type PlanState } from "@/lib/planState";
import { PriceText } from "../PlanPicker/PlanBadges";

const PlanPricesTable = ({ plan }: { plan: PlanState }) => {
  const cycles = cyclePricesOf(plan.row);
  const unit = plan.model === "POOL" ? "for the pool" : "a seat";
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[13px] text-grey-700">
        {plan.model === "QUOTE"
          ? "This plan is quoted: no price is published for it, whatever its rows still hold."
          : `Charged ${unit}, for each whole cycle. A company is charged the discounted price where a discount is switched on.`}
      </p>
      <div className="overflow-x-auto rounded-lg border border-grey-300">
        <table className="w-full min-w-[22rem] border-collapse text-sm [&_td]:whitespace-normal! [&_th]:whitespace-normal!">
          <thead>
            <tr className="bg-grey-100 text-left text-[12px] text-grey-800">
              <th scope="col" className="px-3 py-2 font-semibold">Cycle</th>
              <th scope="col" className="px-3 py-2 font-semibold">List price</th>
              <th scope="col" className="px-3 py-2 font-semibold">Discounted</th>
              <th scope="col" className="px-3 py-2 font-semibold">Charged</th>
            </tr>
          </thead>
          <tbody>
            {cycles.map((cycle) => (
              <tr key={cycle.label} className="border-t border-grey-300">
                <th scope="row" className="px-3 py-2 text-left font-medium text-grey-900">{cycle.label}</th>
                <td className="px-3 py-2 tabular-nums">{cycle.list === null && cycle.listText !== "Free" ? <span className="italic text-grey-600">{cycle.listText}</span> : cycle.listText}</td>
                <td className="px-3 py-2 tabular-nums">{cycle.discounted === null ? <span className="text-grey-600">no discount</span> : money(cycle.discounted)}</td>
                <td className="px-3 py-2 font-semibold"><PriceText figure={cycle.charged} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default PlanPricesTable;
