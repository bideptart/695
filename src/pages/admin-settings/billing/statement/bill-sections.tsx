/* The bill's sections, rendered. Shared by the Statement (a whole period) and
 * the Invoice (one charge), so the two documents read identically: the same
 * columns, the same nesting of add-ons under their licence, the same subtotal
 * row, the same words for a settled, pending or failed line. One place to
 * change the shape of a bill; both screens follow.
 */
import { Fragment } from 'react';
import moment from 'moment';
import { moneyOrUnavailable } from '@/lib/billing-money';
import { allowanceMeter } from '@/lib/allowance-meter';
import type { AllowanceLine, BillLine, BillSection } from '@/lib/statement';

const badge = (status?: BillLine['status']) =>
  status === 'settled' ? 'tag pos' : status === 'failed' ? 'tag neg' : status === 'pending' ? 'tag warn' : 'tag';
export const statusWord = (status?: BillLine['status']) =>
  status === 'settled' ? 'Paid' : status === 'failed' ? 'Failed' : status === 'pending' ? 'Owing' : '—';

const EMPTY_WORDS: Record<BillSection['id'], string> = {
  licences: 'No licence charge in this period.',
  other: 'No numbers, storage or other services charged in this period.',
  beyond: 'Nothing used beyond the plan in this period.',
  changes: 'No seats added or removed in this period.',
  taxes: 'No tax recorded in this period.',
  payments: 'No payments or credits in this period.',
};

const Row = ({ line, nested }: { line: BillLine; nested?: boolean }) => (
  <tr className={nested ? 'mcm-soa-nested' : undefined}>
    <td>{line.date ? moment(line.date).format('D MMM') : '—'}</td>
    <td className="num">{line.ref || '—'}</td>
    <td>
      <span className={nested ? 'mcm-soa-nested-l' : 'font-medium'}>{line.label}</span>
      {line.detail ? <span className="block text-xs text-gray-600">{line.detail}</span> : null}
    </td>
    <td className="num">
      {line.qty !== undefined && line.qty !== null && line.rate !== undefined && line.rate !== null
        ? `${line.qty} × ${moneyOrUnavailable(line.rate)}`
        : ''}
    </td>
    <td>
      <span className={badge(line.status)}>{statusWord(line.status)}</span>
    </td>
    <td className={`num${line.kind === 'credit' ? ' text-green-700' : ''}`}>
      {line.kind === 'credit' ? '+ ' : ''}
      {moneyOrUnavailable(line.amount)}
    </td>
  </tr>
);

/* One section of a bill as a table. `hideEmpty` drops sections with nothing in
   them — right for a single invoice, wrong for a statement, where "nothing
   beyond the plan" is itself information. */
export const BillSectionTable = ({ section, hideEmpty }: { section: BillSection; hideEmpty?: boolean }) => {
  if (hideEmpty && section.lines.length === 0) return null;
  return (
    <section className="mcm-soa-card">
      <div className="mcm-soa-card-h">
        <div>
          <h2>{section.title}</h2>
          <p>{section.blurb}</p>
        </div>
      </div>
      <div className="tbl-wrap">
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Reference</th>
              <th>Description</th>
              <th className="num">Quantity × rate</th>
              <th>Status</th>
              <th className="num">Amount</th>
            </tr>
          </thead>
          <tbody>
            {section.lines.length ? (
              section.lines.map((line, i) => (
                <Fragment key={`${line.ref ?? 'l'}-${i}`}>
                  <Row line={line} />
                  {(line.children ?? []).map((child, j) => (
                    <Row key={`${line.ref ?? 'l'}-${i}-${j}`} line={child} nested />
                  ))}
                </Fragment>
              ))
            ) : (
              <tr>
                <td colSpan={6}>
                  <p className="mcm-soa-note">{EMPTY_WORDS[section.id]}</p>
                </td>
              </tr>
            )}
            {section.lines.length ? (
              <tr className="mcm-soa-subtotal">
                <td colSpan={5}>{section.id === 'payments' ? 'Received, completed' : 'Subtotal, completed charges'}</td>
                <td className="num">{moneyOrUnavailable(section.subtotal)}</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </section>
  );
};

/* One allowance with its bar. Everything it prints is decided by
   `allowance-meter`, so this cannot disagree with Plan or Usage about the same
   allowance, and the unlimited sentinel is never printed as a number. */
export const AllowanceMeter = ({ line }: { line: AllowanceLine }) => {
  const meter = allowanceMeter(line.included, line.used, line.unit);
  const pct = meter.percent;
  return (
    <div className="mcm-soa-meter">
      <div className="mcm-soa-meter-h">
        <span className="mcm-soa-meter-l">{line.label}</span>
        <span className={`mcm-soa-meter-v${meter.over ? ' over' : ''}`}>
          {meter.kind === 'metered' ? `${meter.usedText} of ${meter.includedText}` : meter.usedText}
        </span>
      </div>
      {pct === null ? (
        <p className="mcm-soa-note">
          {line.note
            ? line.note
            : meter.kind === 'unlimited'
              ? `Unlimited ${line.unit} on this plan — there is nothing to count down.`
              : meter.kind === 'none'
                ? 'Not bundled on this plan — charged as used.'
                : 'Not available yet — this figure did not come back with your plan.'}
        </p>
      ) : (
        <>
          <div className="mcm-soa-bar">
            <span className={`mcm-soa-bar-fill${pct >= 90 ? ' hot' : pct >= 75 ? ' warm' : ''}`} style={{ width: `${Math.min(100, pct)}%` }} />
          </div>
          <p className="mcm-soa-note">
            {pct}% used{meter.over ? ' — over the included allowance, the rest is charged' : ''}
            {line.note ? ` · ${line.note}` : ''}
          </p>
        </>
      )}
    </div>
  );
};
