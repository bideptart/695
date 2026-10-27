/* "Paid from the wallet today" with the balance before and after, and the way
   out when the wallet is short: Top up, or switch on Auto top-up. */

import type { ActionResult, LicensingApi, LicensingSnapshot } from '@/lib/licensing/types';
import type { ChargeKind } from '@/lib/licensing/rules';
import { formatCents } from '@/lib/licensing/rules';
import { newKey, payState, payWords } from '@/lib/licensing/view';
import { Button } from '@/components/ui/button';

import { Note } from './ui';
import { Rows } from './dialog-shell';
import { useAction } from './use-action';

export const PayBox = ({
  s,
  api,
  apply,
  kind,
  totalCents,
  what,
}: {
  s: LicensingSnapshot;
  api: LicensingApi;
  apply: (r: ActionResult) => void;
  kind: ChargeKind;
  totalCents: number;
  /* Short words after the amount, e.g. "tax included". */
  what?: string;
}) => {
  const act = useAction(apply);
  const st = payState(s, kind, totalCents);
  if (totalCents <= 0) return null;
  const w = s.wallet;
  const card = st.pay.cardCents;

  const topUp = () => act.run(() => api.topUp({ idempotencyKey: newKey(), amountCents: st.topUpCents }));
  const autoOn = () =>
    act.run(() => api.setAutoTopUp(true, w.autoTopUp.belowCents || w.topUpSteps[0] || st.topUpCents, w.autoTopUp.addCents || w.topUpSteps[0] || st.topUpCents));

  return (
    <div className="space-y-2">
      <Rows
        rows={[
          [
            st.pay.source === 'card' ? 'Paid by card today' : st.pay.source === 'credits_and_card' ? 'Paid today' : 'Paid from the wallet today',
            <span key="a">
              {formatCents(totalCents)} <span className="text-xs font-normal text-gray-500">{what}</span>
            </span>,
          ],
          ...(st.pay.source === 'card' || st.pay.source === 'credits_and_card'
            ? ([[payWords(st.pay), `${formatCents(st.pay.creditsCents)} credits + ${formatCents(card)} card`]] as [string, string][])
            : []),
          ...(st.pay.source !== 'card'
            ? ([
                [
                  'Wallet balance',
                  st.blocked ? `${formatCents(w.balanceCents)} → not enough` : `${formatCents(w.balanceCents)} → ${formatCents(st.balanceAfterCents ?? w.balanceCents)}`,
                ],
              ] as [string, string][])
            : []),
          ...(st.autoRefillCents
            ? ([['Auto top-up', `${formatCents(st.autoRefillCents)} is added first (from the card on file)`]] as [string, string][])
            : []),
        ]}
      />
      {st.blocked ? (
        <Note tone="bad">
          <b>
            The wallet has {formatCents(w.balanceCents)}; this needs {formatCents(totalCents)}.
          </b>{' '}
          Top up the wallet to go on.
          <div className="mt-2 flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="primary" disabled={act.busy} onClick={topUp}>
              Top up {formatCents(st.topUpCents)} and continue
            </Button>
            <Button type="button" size="sm" variant="outline" disabled={act.busy} onClick={autoOn}>
              Switch on auto top-up
            </Button>
          </div>
        </Note>
      ) : null}
      {act.error ? <Note tone="bad">{act.error}</Note> : null}
    </div>
  );
};
