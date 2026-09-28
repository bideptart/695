//@ts-nocheck
/* The four billing periods of a plan, side by side.
 *
 * Read as a table, not as four grey boxes: the question an operator brings
 * here is "what does a customer pay, per month, on each term" - so the
 * effective monthly price is the number that gets the weight, and a discount
 * that is higher than the price it discounts is flagged rather than printed
 * as if it were fine (Ultimate's yearly row in production is exactly that).
 */

const PERIODS = [
  { type: "MONTHLY", label: "Monthly", months: 1 },
  { type: "QUARTERLY", label: "Quarterly", months: 3 },
  { type: "SIX_MONTH", label: "6 months", months: 6 },
  { type: "YEARLY", label: "Yearly", months: 12 },
];

const money = (n) => `$${Number(n || 0).toFixed(2)}`;

const CostDetails = ({ pricingDetails }: { pricingDetails?: any[] }) => {
  const byType = Object.fromEntries((Array.isArray(pricingDetails) ? pricingDetails : []).map((item) => [item?.type, item]));

  return (
    <div className="flex flex-col gap-4">
      <div className="overflow-x-auto rounded-xl border border-hairline">
        <table className="w-full min-w-[520px] text-left text-sm">
          <thead>
            <tr className="bg-grey-100 text-[11px] uppercase tracking-[0.08em] text-grey-600">
              <th className="px-4 py-2.5 font-medium">Term</th>
              <th className="px-4 py-2.5 text-right font-medium">Full price</th>
              <th className="px-4 py-2.5 text-right font-medium">Discount</th>
              <th className="px-4 py-2.5 text-right font-medium">Customer pays</th>
              <th className="px-4 py-2.5 text-right font-medium">Per month</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-hairline">
            {PERIODS.map((period) => {
              const row = byType[period.type];
              const full = Number(row?.original_price || 0);
              const enabled = Boolean(row?.discount_enabled) && Number(row?.discount_price) > 0;
              const discounted = enabled ? Number(row?.discount_price) : full;
              const broken = enabled && discounted >= full && full > 0;
              const pays = broken ? full : discounted;
              const pct = enabled && !broken && full > 0 ? Math.round(((full - discounted) / full) * 100) : 0;

              return (
                <tr key={period.type} className={row ? "" : "text-grey-500"}>
                  <td className="px-4 py-3 font-medium text-secondary">
                    {period.label}
                    {period.months > 1 ? <span className="ml-1.5 text-[11px] font-normal text-grey-600">{period.months} × monthly</span> : null}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{row ? money(full) : "—"}</td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {!row ? "—" : broken ? (
                      <span className="rounded-md bg-red/10 px-1.5 py-0.5 text-[11px] font-semibold text-red" title={`The discounted price (${money(discounted)}) is not lower than the full price. It is ignored until it is corrected.`}>
                        invalid · {money(discounted)}
                      </span>
                    ) : enabled ? (
                      <span className="text-green">−{pct}%</span>
                    ) : (
                      <span className="text-grey-500">none</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums text-secondary">{row ? money(pays) : "—"}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{row ? money(pays / period.months) : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-[12px] text-grey-600">
        &ldquo;Per month&rdquo; is what the customer effectively pays each month on that term. A discount is only applied when it is switched on and lower than the full price.
      </p>
    </div>
  );
};

export default CostDetails;
