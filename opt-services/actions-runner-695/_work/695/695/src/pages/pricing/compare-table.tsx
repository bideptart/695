/* "Compare plan features", built from the plan records for whichever product
   tab is open. The columns are that product's visible plans, in the same
   order as the cards; the rows are read off the records. Every decision is in
   src/lib/plan-parity.ts, which mirrors the reference comparison's sections
   and resolves each row against the plan records. The last section, "Add-ons",
   is what each plan sells as an add-on - included, at a price, or not at all -
   from the `addons` list each plan row carries (src/lib/plan-addons.ts); a
   server that sends none gets a sentence in its place, not a list of ours.

   It is a real <table>: the plan names are column headers and the feature
   names are row headers, so a screen reader announces which plan a tick
   belongs to instead of reading a field of ticks. The first column sticks
   while the rest scrolls sideways inside its own container - the page body
   never scrolls horizontally. */
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check } from '@/assets/icons';
import { type CompareCell } from '@/lib/plan-compare';
import { buildParity } from '@/lib/plan-parity';
import {
  PRODUCT_NAME,
  TALK_TO_SALES_PATH,
  plansForProduct,
  popularUuid,
  type Cycle,
  type PricingPlan,
  type ProductLine,
  withEnterprise,
} from '@/lib/pricing-cards';

/* A cell with something more to say - why a dash is a dash, where something
   with a price is bought. The sentence shows on hover and, because the mark
   can be focused, from the keyboard; it is in the markup, so a screen reader
   reads it without either. */
const Hinted = ({ hint, children }: { hint: string; children: ReactNode }) => (
  <span className="pp-hinted" tabIndex={0} data-hint={hint}>
    {children}
    <span className="sr-only"> {hint}</span>
  </span>
);

const Cell = ({ cell }: { cell: CompareCell }) => {
  if (cell.kind === 'check')
    return (
      <span className="pp-tick">
        <Check />
        <span className="sr-only">Included</span>
      </span>
    );
  if (cell.kind === 'none') {
    if (cell.hint)
      return (
        <Hinted hint={cell.hint}>
          <span className="pp-dash" aria-hidden="true">&ndash;</span>
        </Hinted>
      );
    return (
      <span className="pp-dash" aria-hidden="true">
        &ndash;<span className="sr-only">Not included</span>
      </span>
    );
  }
  const body = (
    <>
      <span>{cell.text}</span>
      {cell.sub ? <span className="pp-cellsub">{cell.sub}</span> : null}
    </>
  );
  return cell.hint ? (
    <Hinted hint={cell.hint}>
      {body}
      <span className="pp-hintmark" aria-hidden="true">i</span>
    </Hinted>
  ) : (
    body
  );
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
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const found = plansForProduct(plans || [], product);
  /* The quoted rung is a column here too, the way the cards show it. */
  const shown = withEnterprise(found, product);
  /* Signed out, always: this table is only drawn on the public pricing page.
     An add-on a plan does not sell is explained by the plan, not by the
     server's sentence about a signed-in company's own plan. */
  const table = buildParity(shown, cycle, popularUuid(found), product, false);
  /* "Only show what differs" hides rows every plan answers the same way. */
  const sections = table.sections
    .map((sec) => ({
      ...sec,
      rows: diffOnly
        ? sec.rows.filter((r) => new Set(r.cells.map((c) => (c.kind === 'text' ? `t:${c.text}|${c.sub ?? ''}` : c.kind))).size > 1)
        : sec.rows,
    }))
    .filter((sec) => sec.rows.length);
  const rows = sections.reduce((n, sec) => n + sec.rows.length, 0);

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
            const open = !closed[section.key];
            return (
              <tbody key={section.key}>
                <tr className="pp-grouprow">
                  <th scope="colgroup" colSpan={table.columns.length + 1}>
                    <button
                      type="button"
                      className="pp-groupbtn"
                      aria-expanded={open}
                      onClick={() => setClosed((c) => ({ ...c, [section.key]: open }))}
                    >
                      <span className="pp-groupname">{section.title}</span>
                      <span className="pp-groupcount">
                        {section.have} of {section.total}
                      </span>
                      <span className="pp-groupmark" aria-hidden="true">
                        {open ? '−' : '+'}
                      </span>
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
      {/* The plan rows carry what each plan sells as an add-on. Where they do
          not, the table has no add-on rows, and this says where they are - in
          words, with no list and no price of the page's own. */}
      {table.addOnsWords ? (
        <p className="pp-compare-note" data-testid="pp-addons-words">
          <strong>Add-ons.</strong> {table.addOnsWords}
        </p>
      ) : null}
    </div>
  );
};

export default CompareTable;
