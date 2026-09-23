/* "Compare plan features", built from the plan records for whichever product
   tab is open. The columns are that product's visible plans, in the same
   order as the cards; the rows are read off the records. Every decision is in
   src/lib/plan-parity.ts, which mirrors the reference comparison's sections
   and resolves each row against the plan records.

   It is a real <table>: the plan names are column headers and the feature
   names are row headers, so a screen reader announces which plan a tick
   belongs to instead of reading a field of ticks. The first column sticks
   while the rest scrolls sideways inside its own container - the page body
   never scrolls horizontally. */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check } from '@/assets/icons';
import { type CompareCell } from '@/lib/plan-compare';
import { buildParity } from '@/lib/plan-parity';
import {
  PRODUCT_NAME,
  TALK_TO_SALES_PATH,
  plansForProduct,
  popularUuid,
  withEnterprise,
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
  return <span className={cell.text === 'Add-on' ? 'pp-addon' : undefined}>{cell.text}</span>;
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
  /* Only the first section starts open - six open ones buried the plan
     columns, and all six shut left the table looking empty. */
  const [opened, setOpened] = useState<Record<string, boolean>>({});
  const found = plansForProduct(plans || [], product);
  /* The quoted rung is a column here too, the way the reference lays it out. */
  const shown = withEnterprise(found, product);
  const table = buildParity(shown, cycle, popularUuid(found), product);
  /* "Only show what differs" hides rows every plan answers the same way. */
  const sections = table.sections
    .map((sec) => ({
      ...sec,
      rows: diffOnly
        ? sec.rows.filter((r) => new Set(r.cells.map((c) => (c.kind === 'text' ? `t:${c.text}` : c.kind))).size > 1)
        : sec.rows,
    }))
    .filter((sec) => sec.rows.length);
  const rows = sections.reduce((n, sec) => n + sec.rows.length, 0);
  /* Anchored to the real first section, not the filtered one, so ticking
     "only show what differs" does not move which section is open. */
  const firstKey = table.sections[0]?.key;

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
          {sections.map((section) => {
            const open = section.key in opened ? opened[section.key] : section.key === firstKey;
            return (
              <tbody key={section.key}>
                <tr className="pp-grouprow">
                  <th scope="colgroup" colSpan={table.columns.length + 1}>
                    <button
                      type="button"
                      className="pp-groupbtn"
                      aria-expanded={open}
                      onClick={() => setOpened((o) => ({ ...o, [section.key]: !open }))}
                    >
                      <span className="pp-groupname">{section.title}</span>
                      <span className="pp-groupcount">
                        {section.have} of {section.total}
                      </span>
                      <span className="pp-groupmark" data-open={open ? 'yes' : 'no'} aria-hidden="true" />
                    </button>
                  </th>
                </tr>
                {open &&
                  section.rows.map((row) => (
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
            );
          })}
        </table>
      </div>
    </div>
  );
};

export default CompareTable;
