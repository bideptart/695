import { Skeleton } from '@/components/ui/skeleton';
import { useUser } from '@/hooks/use-user';
import { getTaxesAndFees } from '@/services/api';
import { useQuery } from '@tanstack/react-query';
import moment from 'moment';
import { useEffect } from 'react';
import { ReceiptText } from 'lucide-react';

const OrderSummary = ({
  orderSummary = {},
  customClass = 'w-1/2',
  mainCustomClass = '',
  dataGetMyPlanDetails,
  onCalculationChange,
}: any) => {
  const { totalPayableUnit } = orderSummary || {};
  const { user: userInfo } = useUser();

  const { data: getTaxes = {}, isLoading } = useQuery({
    queryKey: ['getDepartmentAndCallLogs', totalPayableUnit],
    queryFn: () =>
      getTaxesAndFees({
        company_uuid: userInfo?.company_info?.uuid,
        licenses: totalPayableUnit,
      }),
    select: (data) => data?.data?.data?.result || {},
    enabled: totalPayableUnit > 0,
  });

  useEffect(() => {
    if (!getTaxes?.total_amount || !onCalculationChange) return;

    onCalculationChange({
      total_amount: Number(getTaxes.total_amount),
      tax_calculation_id: getTaxes.tax_calculation_id,
    });
  }, [getTaxes?.total_amount, getTaxes?.tax_calculation_id]);

  // const planCost = dataGetMyPlanDetails?.current_plan_details?.discount_enabled
  //   ? dataGetMyPlanDetails?.current_plan_details?.discount_price
  //   : dataGetMyPlanDetails?.current_plan_details?.original_price;

  const planExpiration = dataGetMyPlanDetails?.current_plan_details?.plan_expiration_date;

  // const proratedCost = getLicenseCalculatedPlanCost({
  //   planCost,
  //   plan_expiration_date: planExpiration,
  // });

  // const totalAmountPayable = totalPayableUnit * +proratedCost;
  // const taxPercentage = Number(dataGetMyPlanDetails?.last_billing?.tax_detail?.tax_percentage ?? 0);
  // const totalTax = (taxPercentage * (totalAmountPayable ?? 0)) / 100;

  /* Days counted the way the server counts them when it prices the charge
     (default-api CommonHelper.calculateRemainingAndPlanDays): both ends at the
     start of the day, whole months as 30 days each, plus the calendar days left
     over, and never less than 1. The server does not send its count back, so
     this has to match its rule rather than invent one.
     The old sum - diff(now, 'days') + 1 - used the current time of day, and
     only agreed with the charge because the "+ 1" happened to cancel the
     rounding; at midnight it came out a day high.
     The range ends on the last day actually charged, the day before expiry:
     "Sep 16 - Sep 26: 10 days" read as eleven. One caveat stays - the browser
     and the server can disagree about what "today" is across timezones in the
     hours around midnight. Only the server returning its own count removes
     that. */
  const today = moment().startOf('day');
  const expirationDate = moment(planExpiration, 'YYYY-MM-DD').startOf('day');
  const remainingDays = (() => {
    if (!expirationDate.isValid() || expirationDate.isSameOrBefore(today)) return 0;
    const fullMonths = expirationDate.diff(today, 'months');
    const leftover = expirationDate.diff(today.clone().add(fullMonths, 'months'), 'days');
    const days = fullMonths * 30 + leftover;
    return days > 0 ? days : 1;
  })();
  const lastChargedDay = expirationDate.clone().subtract(1, 'day');
  const nextCycleStart = expirationDate.clone().add(1, 'day');
  const money = (value: any) => `$${value ?? 0}`;
  const row = 'flex items-center justify-between gap-4 py-2';
  const label = 'text-gray-600';
  const value = 'font-medium tabular-nums text-gray-900';
  /* A card of its own, not another block of form. It sat in the same thin
     border as the fields round it, with every label in bold, so it read as
     part of whatever section was next to it. Now: a tinted header with a
     receipt icon, quiet labels with right-aligned figures, and the total on
     its own shaded line - the one number that matters is the loudest. */
  return (
    <section
      aria-label="Order summary"
      className={`flex justify-end gap-4 ${mainCustomClass}`}
    >
      <div
        className={`overflow-hidden rounded-xl border border-gray-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] ${customClass}`}
      >
        {/* The currency, said once. The platform only ever charges in US
            dollars - the payment code has `currency: 'usd'` and no other. */}
        <header className="flex items-center justify-between gap-2 border-b border-gray-200 bg-gray-50 px-4 py-2.5">
          <span className="flex min-w-0 items-center gap-2">
            <span
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white text-primary ring-1 ring-gray-200"
              aria-hidden="true"
            >
              <ReceiptText className="h-3.5 w-3.5" />
            </span>
            <span className="truncate text-[13.5px] font-semibold text-gray-900">
              Order summary
            </span>
          </span>
          <span className="shrink-0 text-[11px] font-medium text-gray-500">All amounts in USD</span>
        </header>

        <dl className="divide-y divide-gray-100 px-4 text-[13px]">
          <div className={row}>
            {/* "seat", as the rest of this flow says. */}
            <dt className={label}>Monthly cost per seat</dt>
            <dd className={value}>
              {isLoading ? <Skeleton className="h-3 w-[60px] bg-gray-200" /> : money(getTaxes?.plan_cost)}
            </dd>
          </div>
          <div className={row}>
            <dt className={label}>
              Prorated period
              <span className="ml-1 text-gray-400">
                (
                {remainingDays > 1
                  ? `${today.format('MMM D')} – ${lastChargedDay.format('MMM D')}`
                  : today.format('MMM D')}
                )
              </span>
            </dt>
            <dd className={value}>
              {remainingDays} {remainingDays === 1 ? 'day' : 'days'}
            </dd>
          </div>
          <div className={row}>
            <dt className={label}>
              Prorated charge for {totalPayableUnit} seat{totalPayableUnit === 1 ? '' : 's'}
            </dt>
            <dd className={value}>
              {isLoading ? (
                <Skeleton className="h-3 w-[150px] bg-gray-200" />
              ) : (
                <>
                  <span className="font-normal text-gray-500">
                    {money(getTaxes?.per_license_cost || 0)} × {totalPayableUnit} ={' '}
                  </span>
                  {money(getTaxes?.sub_total || 0)}
                </>
              )}
            </dd>
          </div>
          <div className={row}>
            <dt className={label}>Tax</dt>
            <dd className={value}>
              {isLoading ? (
                <Skeleton className="h-3 w-[90px] bg-gray-200" />
              ) : (
                <>
                  {money(getTaxes?.tax_amount || 0)}
                  <span className="ml-1 font-normal text-gray-500">
                    ({Number(getTaxes?.tax_percentage ?? 0) || 0}%)
                  </span>
                </>
              )}
            </dd>
          </div>
        </dl>

        <div className="flex items-center justify-between gap-4 border-t border-gray-200 bg-primary/5 px-4 py-3">
          <span className="text-[13.5px] font-semibold text-gray-900">Total due today</span>
          <span className="text-[15px] font-semibold tabular-nums text-gray-900">
            {isLoading ? (
              <Skeleton className="h-4 w-[70px] bg-gray-200" />
            ) : (
              <>
                {money(getTaxes?.total_amount || 0)}{' '}
                <span className="text-[11px] font-medium text-gray-500">USD</span>
              </>
            )}
          </span>
        </div>

        {/* Today's figure is only the prorated top-up; say what recurs. */}
        {!isLoading && getTaxes?.plan_cost ? (
          <p className="border-t border-gray-100 px-4 py-2 text-xs text-gray-500">
            Then ${getTaxes.plan_cost}/month per seat, starting {nextCycleStart.format('MMM D')}
            {totalPayableUnit > 1
              ? ` ($${(Number(getTaxes.plan_cost) * totalPayableUnit).toFixed(2)}/month total for ${totalPayableUnit} seats)`
              : ''}
            .
          </p>
        ) : null}
      </div>
    </section>
  );
};

export default OrderSummary;
