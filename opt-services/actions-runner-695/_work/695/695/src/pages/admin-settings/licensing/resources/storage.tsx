/* License Assignment › Storage: recording and file storage used against what the
   plan allows, and extra gigabytes bought by card. The numbers come from
   GET billing/storage; the price of a gigabyte is the plan's own row
   (per_gb_price), never typed here. No price = no buy button. */

import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import PaymentScreen from '@/components/payment';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useGetMyPlanDetails, useGetPlans } from '@/hooks/common';
import { useUser } from '@/hooks/use-user';
import { formatMoney, knownNumber, moneyOrUnavailable } from '@/lib/billing-money';
import { handleAlert } from '@/lib/utils';
import { billingStorage, buyExtraStorage, getProratedCost } from '@/services/api';

import type { TabProps } from '../tab-props';
import { Card, Kpi, KpiRow, Note } from '../parts-b/kit';

export default function StorageResource({ s }: TabProps) {
  const { user } = useUser();
  const queryClient = useQueryClient();
  const isTrial = user?.company_info?.is_trial === 'Y';
  const owner = s.me.role === 'owner';
  const { data: planList } = useGetPlans();
  const { data: myPlan } = useGetMyPlanDetails();
  const [extraGb, setExtraGb] = useState(1);
  const [open, setOpen] = useState(false);
  const [prorated, setProrated] = useState<any>(null);
  const paymentRef = useRef<any>(null);

  const plan = planList?.find((p: any) => p?.uuid === myPlan?.current_plan_details?.plan_uuid);
  /* Read before it is converted: Number(null) is 0, and a price of zero would offer space for nothing. */
  const perGb = knownNumber(plan?.per_gb_price);
  const priced = perGb !== null && perGb > 0;
  const totalPrice = priced ? Number((extraGb * perGb).toFixed(2)) : null;

  const q = useQuery({ queryKey: ['billingStorage'], queryFn: billingStorage, retry: 1 });
  const result = q.data?.data?.data?.result;
  const used = Number(result?.used_storage?.total_size_gb || 0);
  const total = Number(result?.total_allowed_storage_gb || 0);
  const pct = total > 0 ? Math.round((used / total) * 100) : 0;

  const { mutate: buy, isPending: buying } = useMutation({ mutationFn: buyExtraStorage });
  const { mutate: quote, isPending: quoting } = useMutation({ mutationFn: getProratedCost });

  const done = (message = 'Storage purchased successfully. It will be updated in a few minutes.') => {
    paymentRef.current?.resetPaymentState();
    handleAlert({ text: message, type: 'success' });
    setOpen(false);
    setExtraGb(1);
    setProrated(null);
    setTimeout(() => queryClient.invalidateQueries({ queryKey: ['billingStorage'] }), 5000);
  };

  const onPay = (data: any) => {
    const isNew = data?.paymentType === 'NEW_CARD';
    const setLoader = data?.setLoader;
    buy(
      { extra_storage_space: extraGb, ...(isNew ? { payment_method_id: data?.id } : { card_id: data?.uuid }) },
      {
        onSuccess: (res: any) => {
          const out = res?.data?.data?.result;
          if (out?.requires_action) {
            paymentRef.current.handle3DSPayment(out?.payment_intent_id);
            return;
          }
          setLoader(false);
          done(res?.data?.data?.message || undefined);
        },
        onError: (err: any) => {
          handleAlert({ text: err?.response?.data?.message || 'Purchase failed', type: 'error' });
          setLoader(false);
        },
      },
    );
  };

  const startBuy = () => {
    if (totalPrice === null) return;
    quote(
      { cost: totalPrice },
      {
        onSuccess: (res: any) => {
          setProrated(res?.data?.data?.result);
          setOpen(true);
        },
        onError: (err: any) => handleAlert({ text: err?.response?.data?.message || 'Failed to get the prorated cost', type: 'error' }),
      },
    );
  };

  const tone = pct > 90 ? 'bg-red-500' : pct > 75 ? 'bg-amber-500' : 'bg-primary';

  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
      <Card title="Storage">
        {q.isPending ? (
          <div className="p-4 text-sm text-gray-500">Reading your storage…</div>
        ) : q.isError || !result ? (
          <div className="p-4">
            <Note tone="warn">Storage could not be read just now. Nothing about your storage has changed.</Note>
          </div>
        ) : (
          <>
            <KpiRow>
              <Kpi label="Used" value={`${used} GB`} sub={`of ${total} GB allowed`} meter={Math.min(100, pct)} />
              <Kpi label="Included in plan" value={`${result.plan_free_storage_gb ?? 0} GB`} />
              <Kpi label="Extra bought" value={`${result.extra_storage_space_gb ?? 0} GB`} />
              <Kpi label="Files" value={Number(result.used_storage?.total_objects ?? 0).toLocaleString()} sub={`${result.used_storage?.total_size_mb ?? 0} MB`} />
            </KpiRow>
            <div className="px-4 pb-4">
              <div className="flex items-center justify-between text-xs text-gray-600">
                <span>{pct}% used</span>
                <span>{Math.max(0, total - used).toFixed(2)} GB free</span>
              </div>
              <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-gray-100" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, pct)} aria-label="Storage used">
                <i className={`block h-full rounded-full ${tone}`} style={{ width: `${Math.min(100, pct)}%` }} />
              </div>
              {pct > 90 ? <Note tone="warn">Storage is almost full. New recordings and files may stop saving; add more below.</Note> : null}
            </div>
          </>
        )}
      </Card>

      {!isTrial ? (
        <Card title="Need more space?">
          <div className="grid gap-3 p-4">
            <p className="text-sm text-gray-600">
              {priced ? (
                <>
                  Extra storage is <b>{moneyOrUnavailable(perGb)} per GB</b>, charged to your card for the rest of this billing period, then with your bill.
                </>
              ) : (
                'The price per GB is not available yet, so extra storage cannot be bought here. Speak to your account manager.'
              )}
            </p>
            {!owner ? (
              <Note>Only the Account Owner can buy extra storage.</Note>
            ) : (
              <div className="flex flex-wrap items-center gap-3">
                <div className="inline-flex h-10 items-center overflow-hidden rounded-lg border border-gray-300 bg-white">
                  <button type="button" aria-label="One less GB" className="h-full w-10 text-lg text-gray-700 hover:bg-gray-100" onClick={() => setExtraGb((n) => Math.max(1, n - 1))}>
                    −
                  </button>
                  <input
                    type="number"
                    min={1}
                    aria-label="Extra gigabytes"
                    value={extraGb}
                    onChange={(e) => setExtraGb(Math.max(1, parseInt(e.target.value, 10) || 1))}
                    className="h-full w-16 border-x border-gray-200 text-center text-sm font-semibold outline-none"
                  />
                  <button type="button" aria-label="One more GB" className="h-full w-10 text-lg text-gray-700 hover:bg-gray-100" onClick={() => setExtraGb((n) => n + 1)}>
                    +
                  </button>
                </div>
                <span className="text-sm text-gray-700">GB</span>
                <Button type="button" variant="primary" disabled={quoting || !priced} onClick={startBuy}>
                  {quoting ? 'Fetching cost…' : priced ? `Buy ${extraGb} GB · ${formatMoney(totalPrice)}` : 'Price not available'}
                </Button>
              </div>
            )}
          </div>
        </Card>
      ) : null}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-[500px]">
          <DialogHeader>
            <DialogTitle>Complete purchase</DialogTitle>
          </DialogHeader>
          <div className="mt-2 space-y-3">
            <p className="text-sm text-gray-600">
              You are buying <b>{extraGb} GB</b> of extra storage for <b>{moneyOrUnavailable(totalPrice)}</b>.
            </p>
            {prorated ? (
              <Note>
                Prorated for the remaining <b>{knownNumber(prorated.remainingDays) ?? '—'}</b> days: <b>{moneyOrUnavailable(prorated.proratedCost)}</b>
              </Note>
            ) : null}
            <PaymentScreen
              ref={paymentRef}
              onSuccessPayment={onPay}
              isSavedPaymentCard={false}
              onSuccess3dsPayment={() => done()}
              onFailure3dsPayment={() => setOpen(false)}
              isApiLoad={buying}
              submitButtonText={formatMoney(prorated?.proratedCost ?? totalPrice) ? `Pay ${formatMoney(prorated?.proratedCost ?? totalPrice)}` : 'Pay'}
            />
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
