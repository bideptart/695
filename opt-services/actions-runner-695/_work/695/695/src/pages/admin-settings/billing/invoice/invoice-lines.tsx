/* What one charge was actually made up of, opened out under its own row.
 *
 * A single "Amount" column is the commonest cause of a billing support ticket.
 * Somebody sees $327.60, has no idea which part of it was tax, and writes in to
 * ask — or worse, assumes the tax was a price rise. Opening the row answers it
 * without a modal, a page load or a phone call.
 *
 * The row opens into the same sections the invoice dialog and the statement
 * use (`invoiceOf` in lib/statement.ts, rendered by the shared bill sections),
 * so the three views of one charge cannot disagree: seats × per-seat price with
 * their tax beside them, the payment that settled it, any promotion or refund
 * as a credit. Every figure comes from the tax record saved with the charge at
 * the time it was taken — not recalculated now. Recalculating would quietly
 * "fix" historic invoices whenever a rate changed, which is the last thing
 * anybody wants from a document their accountant has already filed.
 */

import { useMemo } from 'react';
import { UNAVAILABLE, dateOrUnavailable, knownNumber } from '@/lib/billing-money';
import { invoiceOf } from '@/lib/statement';
import { BillSectionTable } from '@/pages/admin-settings/billing/statement/bill-sections';

const InvoiceLines = ({ invoice }: { invoice: any }) => {
  const bill = useMemo(() => invoiceOf(invoice), [invoice]);
  const tax = invoice?.tax_detail ?? {};
  const where = tax?.tax_location ?? {};
  const place = [where?.city, where?.state, where?.country].filter(Boolean).join(', ');

  return (
    <div className="mcm-page text-xs">
      <div className="mcm-soa">
        {bill.sections.map((section) => (
          <BillSectionTable key={section.id} section={section} hideEmpty />
        ))}
      </div>

      <dl className="mt-3 flex flex-wrap gap-x-8 gap-y-1.5 text-gray-600">
        <div>
          <dt className="inline font-medium text-gray-700">Tax rate: </dt>
          <dd className="inline tabular-nums">
            {knownNumber(tax?.tax_percentage) === null ? UNAVAILABLE : `${Number(tax.tax_percentage).toFixed(2)}%`}
          </dd>
        </div>
        <div>
          <dt className="inline font-medium text-gray-700">Taxed at: </dt>
          <dd className="inline">{place || UNAVAILABLE}</dd>
        </div>
        <div>
          <dt className="inline font-medium text-gray-700">Paid by: </dt>
          <dd className="inline">
            {invoice?.mode || UNAVAILABLE}
            {invoice?.last_four_digit ? ` ending ${invoice.last_four_digit}` : ''}
          </dd>
        </div>
        <div>
          <dt className="inline font-medium text-gray-700">Charged on: </dt>
          <dd className="inline">{dateOrUnavailable(invoice?.created_at)}</dd>
        </div>
      </dl>

      {/* Said here rather than left to be discovered. The platform has no
          invoice-document service; the Download in the invoice view is a
          rendering of this screen, not a stamped document. */}
      <p className="mt-3 text-[11px] text-gray-500">
        A formal PDF tax invoice is not available yet. These figures are the record of what was
        charged; your accounts team can use them directly.
      </p>
    </div>
  );
};

export default InvoiceLines;
