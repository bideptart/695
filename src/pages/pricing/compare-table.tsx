/* "Compare plan features", built from the plan records for whichever product
   tab is open. The columns are that product's visible plans, in the same
   order as the cards; the rows are read off the records. Every decision is in
   src/lib/plan-compare.ts and unit-tested in tests/plan-compare-test.cjs.

   It is a real <table>: the plan names are column headers and the feature
   names are row headers, so a screen reader announces which plan a tick
   belongs to instead of reading a field of ticks. The first column sticks
   while the rest scrolls sideways inside its own container - the page body
   never scrolls horizontally. */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check } from '@/assets/icons';
import { buildCompare, compareRowCount, onlyDifferences, type CompareCell } from '@/lib/plan-compare';
import {
  PRODUCT_NAME,
  TALK_TO_SALES_PATH,
  plansForProduct,
  popularUuid,
  type Cycle,
  type PricingPlan,
  type ProductLine,
} from '@/lib/pricing-cards';

const Cell = ({ cell }: { cell: CompareCell }) => {
  if (cell.kind === 'check')
    return (
      <span className="pp-tick">
        <Check />
        <span className="sr-only">Included</span>
      </span>
    );
  if (cell.kind === 'none')
    return (
      <span className="pp-dash" aria-hidden="true">
        &ndash;<span className="sr-only">Not included</span>
      </span>
    );
  return <span>{cell.text}</span>;
};

const CompareTable = ({
  plans,
  product,
  cycle,
}: {
  plans: PricingPlan[] | undefined;
  product: ProductLine;
  cycle: Cycle;
}) => {
  const navigate = useNavigate();
  const [diffOnly, setDiffOnly] = useState(false);
  const shown = plansForProduct(plans || [], product);
  const full = buildCompare(shown, cycle, popularUuid(shown));
  const table = diffOnly ? onlyDifferences(full) : full;
  const rows = compareRowCount(table);

  if (!table.columns.length)
    return (
      <div className="pp-compare">
        <h2 className="pp-compare-title">Compare plan features</h2>
        <p className="pp-sub">The feature comparison loads with the plans. Refresh the page to try again.</p>
      </div>
    );

  return (
    <div className="pp-compare">
      <div className="pp-compare-top">
        <div>
          <h2 className="pp-compare-title">Compare plan features</h2>
          <p className="pp-compare-count">
            {rows} {rows === 1 ? 'line' : 'lines'}, read from the {PRODUCT_NAME[product]} plans themselves.
          </p>
        </div>
        {table.columns.length > 1 && (
          <label className="pp-diff">
            <input type="checkbox" checked={diffOnly} onChange={(e) => setDiffOnly(e.target.checked)} />
            Only show what differs
          </label>
        )}
      </div>

      <div className="pp-compare-scroll">
        <table className="pp-table">
          <caption className="sr-only">
            {PRODUCT_NAME[product]} plans compared, feature by feature
          </caption>
          <thead>
            <tr>
              <th scope="col" className="pp-corner">
                <p className="pp-ask">Have a question?</p>
                <button type="button" className="pp-link" onClick={() => navigate(TALK_TO_SALES_PATH)}>
                  Talk to sales
                </button>
              </th>
              {table.columns.map((col) => (
                <th
                  key={col.uuid}
                  scope="col"
                  className={`pp-colhead${col.popular ? ' pp-colhead--popular' : ''}`}
                >
                  {col.tier && <span className="pp-coltier">{col.tier}</span>}
                  <span className="pp-colname">{col.name}</span>
                  <span className="pp-colprice">{col.priceLine}</span>
                  {col.popular && <span className="sr-only">Most popular</span>}
                  {/* A quoted column has no price and so no "Buy now" either.
                      The action that replaces the price belongs in the column
                      it belongs to, not only in the corner of the table. */}
                  {col.quoted && (
                    <button
                      type="button"
                      className="pp-colcta"
                      onClick={() => navigate(TALK_TO_SALES_PATH)}
                    >
                      Talk to sales
                      <span className="sr-only"> about {col.name}</span>
                    </button>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          {table.groups.map((group) => (
            <tbody key={group.key}>
              <tr className="pp-grouprow">
                <th scope="colgroup" colSpan={table.columns.length + 1}>
                  {group.label}
                </th>
              </tr>
              {group.rows.map((row) => (
                <tr key={row.key}>
                  <th scope="row" className="pp-rowlabel">
                    {row.label}
                  </th>
                  {row.cells.map((cell, i) => (
                    <td
                      key={table.columns[i]?.uuid || i}
                      className={`pp-cell${table.columns[i]?.popular ? ' pp-cell--popular' : ''}`}
                    >
                      <Cell cell={cell} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </div>
  );
};

export default CompareTable;
