import { useUser } from '@/hooks/use-user';
import { getFullFormateDate, getEnv, handleAlert } from '@/lib/utils';
import { useOrganization } from '@/hooks/use-organisation';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import Logo from '@/assets/images/Logo.svg';
import { Button } from '@/components/ui/button';
import { useMemo, useRef, useState } from 'react';
import moment from 'moment';
import { downloadAnalyticsSectionAsPdf } from '@/lib/analytics-export';
import { moneyOrUnavailable } from '@/lib/billing-money';
import { invoiceOf } from '@/lib/statement';
import { BillSectionTable } from '@/pages/admin-settings/billing/statement/bill-sections';
import '@/components/mcm/mcm-page.css';

/* This is the document a finance team files, so every figure on it is either a
 * real amount or an admission — never a zero standing in for a blank.
 *
 * It reads the way the statement reads, and the way a phone-system invoice is
 * expected to: a billing summary (total due, due date, credits applied, total
 * tax), then user licences as seats × per-seat price, other services, usage
 * beyond the plan, changes, taxes and fees, and the payment that settled it.
 * `invoiceOf` in lib/statement.ts turns the saved charge into those sections
 * from the figures recorded WITH the charge — never recalculated, because
 * recalculating would quietly "fix" a filed invoice whenever a rate changed.
 *
 * An example invoice (built from the live plan records, flagged `example`)
 * renders through exactly the same path, watermarked.
 */

const InvoiceDetails = ({ info, drawerState, setDrawerState }: any) => {
  const { user } = useUser();
  const { mainSiteInfo } = useOrganization();
  const { company_info } = user || {};
  const hiddenRef = useRef<HTMLDivElement | null>(null);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const mainSiteAddress = typeof mainSiteInfo?.address === 'string' ? mainSiteInfo.address.trim() : '';
  const mainSiteInvoiceEmail = typeof mainSiteInfo?.invoice_email === 'string' ? mainSiteInfo.invoice_email.trim() : '';

  const bill = useMemo(() => invoiceOf(info), [info]);
  const due = bill.summary.dueDate ? moment(bill.summary.dueDate) : null;

  const handleDownload = async () => {
    if (!hiddenRef.current || isExportingPdf) return;
    setIsExportingPdf(true);
    try {
      await downloadAnalyticsSectionAsPdf(hiddenRef.current, `invoice-${info?.bill_no || 'draft'}.pdf`);
    } catch (error) {
      console.error('Failed to export invoice PDF:', error);
      handleAlert({ text: 'Unable to generate the invoice PDF. Please try again.', type: 'error' });
    } finally {
      setIsExportingPdf(false);
    }
  };

  return (
    <Dialog open={drawerState} onOpenChange={(val) => setDrawerState(val)}>
      <DialogContent
        className="lg xs:p-0 sm:p-6 max-w-[1200px] max-h-[92vh] overflow-y-auto"
        onEscapeKeyDown={(e) => e.preventDefault()}
        onPointerDownOutside={(e) => e.preventDefault()}
      >
        {/* A dialog renders outside the page shell, so the design system's
            scope class has to come with it or the bill's tags and tables lose
            their styling. */}
        <div className="mcm-page flex flex-col gap-4 sm:gap-6 p-4 overflow-auto bg-white" ref={hiddenRef}>
          <div className="flex sm:flex-row flex-col gap-4 sm:gap-6">
            <div className="flex flex-col w-1/2 gap-4">
              <img
                src={mainSiteInfo?.large_logo ? `${getEnv().VITE_API_BASE_URL}/${mainSiteInfo?.large_logo}` : Logo}
                alt="Logo"
                className="w-40"
              />
              {mainSiteAddress ? <h6 className="leading-5 text-gray-700 text-sm">{mainSiteAddress}</h6> : null}
              <p className="text-gray-700 text-sm">Email: {mainSiteInvoiceEmail || 'NA'}</p>
            </div>
            <div className="flex flex-col sm:w-1/2 sm:pl-16">
              <h5 className="text-gray-900 text-md sm:pb-5 font-bold">Tax Invoice / Receipt</h5>
              <div className="flex flex-col gap-1">
                <div className="flex gap-5">
                  <p className="text-gray-700 text-sm min-w-[85px]">Invoice #</p>
                  <p className="font-semibold text-gray-900 text-sm">{info?.bill_no || 'NA'}</p>
                </div>
                <div className="flex gap-5">
                  <p className="text-gray-700 text-sm min-w-[85px]">Invoice date</p>
                  <p className="font-semibold text-gray-900 text-sm">{getFullFormateDate(info?.created_at)}</p>
                </div>
                <div className="flex gap-5">
                  <p className="text-gray-700 text-sm min-w-[85px]">Billed to</p>
                  <p className="font-semibold text-gray-900 text-sm">{company_info?.company_name || company_info?.name || 'NA'}</p>
                </div>
              </div>
            </div>
          </div>
          <div className="flex flex-col border border-gray-200 sm:w-1/2 rounded-xl overflow-hidden">
            <h5 className="bg-gray-100 p-2 font-semibold text-gray-900 text-md">Billing address</h5>
            <p className="px-2 py-3 text-gray-800 text-sm">{company_info?.address || 'NA'}</p>
          </div>

          <div className="mcm-soa">
            {bill.example ? (
              <div className="mcm-soa-example" role="status">
                <strong>Example only.</strong> A sample invoice priced from the real plans with invented quantities. Not your charges.
              </div>
            ) : null}

            <section className="mcm-soa-card">
              <div className="mcm-soa-card-h">
                <div>
                  <h2>Billing summary</h2>
                  <p>{bill.plan.name}{bill.plan.seats ? ` · ${bill.plan.seats} seats` : ''}</p>
                </div>
              </div>
              <div className="mcm-soa-figures">
                <div className={`mcm-soa-fig${(bill.summary.totalDue ?? 0) > 0 ? ' warn' : ''}`}>
                  <span className="mcm-soa-fig-l">Total balance due</span>
                  <span className="mcm-soa-fig-v">{bill.summary.totalDue === null ? '$0.00' : moneyOrUnavailable(bill.summary.totalDue)}</span>
                  <span className="mcm-soa-fig-s">{(bill.summary.totalDue ?? 0) > 0 ? 'Not yet taken' : 'Paid in full'}</span>
                </div>
                <div className="mcm-soa-fig">
                  <span className="mcm-soa-fig-l">Due date</span>
                  <span className="mcm-soa-fig-v">{due ? due.format('D MMM YYYY') : '—'}</span>
                  <span className="mcm-soa-fig-s">Invoice date</span>
                </div>
                <div className="mcm-soa-fig">
                  <span className="mcm-soa-fig-l">Credits applied</span>
                  <span className="mcm-soa-fig-v">{bill.summary.creditsApplied === null ? '$0.00' : moneyOrUnavailable(bill.summary.creditsApplied)}</span>
                  <span className="mcm-soa-fig-s">Promotions and refunds</span>
                </div>
                <div className="mcm-soa-fig">
                  <span className="mcm-soa-fig-l">Total tax</span>
                  <span className="mcm-soa-fig-v">{moneyOrUnavailable(bill.summary.totalTax)}</span>
                  <span className="mcm-soa-fig-s">Included in the total</span>
                </div>
              </div>
            </section>

            {bill.sections.map((section) => (
              <BillSectionTable key={section.id} section={section} hideEmpty />
            ))}
          </div>
        </div>
        <div className="w-full flex justify-end gap-2 px-2 pb-2">
          <Button type="button" variant={'transparent'} onClick={() => setDrawerState(false)}>
            Close
          </Button>
          <Button type="button" variant={'outline'} onClick={() => void handleDownload()} disabled={isExportingPdf}>
            {isExportingPdf ? 'Generating PDF...' : 'Download'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default InvoiceDetails;
