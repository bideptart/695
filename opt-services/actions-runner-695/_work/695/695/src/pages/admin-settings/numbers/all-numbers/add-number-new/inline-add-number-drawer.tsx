import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import SideDrawer from '@/components/custom/side-drawer';
import AlertConfirm from '@/components/custom/alert-confirm';
import { useDiscardConfirm } from '@/hooks/use-discard-confirm';
import { useUser } from '@/hooks/use-user';
import { handleAlert } from '@/lib/utils';
import { invalidateNumberLists } from '@/lib/number-list-cache';
import AddNumber from './index';

/* The Add Number drawer, opened from inside another screen.

   "Add Additional Number" on the Assign Caller ID boxes (People, Directory,
   AI Receptionist) used to navigate to /admin-settings/numbers/all with
   ?openAddNumber=1. That took the person off the screen they were working on,
   and for a trial company the Numbers page ignores the flag, so nothing opened
   at all. Admin > People used a different, older picker instead, which
   reserves a number with the carrier before ordering it - an order the carrier
   refuses. This is the one buy flow the Numbers page itself uses, opened in
   place; the caller hides its own dialog while it is up (a modal dialog traps
   clicks) and refreshes its number list when it closes. */

/** Can this company buy a number right now? Says why not, once, when it cannot. */
export const useCanBuyNumbers = () => {
  const { user } = useUser();
  const isTrial = user?.company_info?.is_trial === 'Y';
  const isPlanExpired = user?.company_info?.plan_status === 'EXPIRED';
  return () => {
    if (isTrial) {
      handleAlert({
        text: 'Buying numbers isn’t available on a trial. Upgrade your plan to add numbers.',
        type: 'error',
      });
      return false;
    }
    if (isPlanExpired) {
      handleAlert({
        text: 'You cannot add numbers until your subscription is renewed.',
        type: 'error',
      });
      return false;
    }
    return true;
  };
};

type InlineAddNumberDrawerProps = {
  open: boolean;
  title: string;
  /** Called after the drawer closes, bought or not. */
  onClose: () => void;
  /** Extra query keys to refresh so the caller's list shows the new number. */
  refreshKeys?: unknown[][];
};

const InlineAddNumberDrawer = ({
  open,
  title,
  onClose,
  refreshKeys = [],
}: InlineAddNumberDrawerProps) => {
  const queryClient = useQueryClient();
  const [isDirty, setIsDirty] = useState(false);

  const close = () => {
    setIsDirty(false);
    refreshKeys.forEach((queryKey) => queryClient.invalidateQueries({ queryKey }));
    invalidateNumberLists(queryClient);
    onClose();
  };

  const { attemptClose, discardConfirmProps } = useDiscardConfirm({
    isDirty,
    onClose: close,
    headerText: 'Discard this order?',
    message: "What you've entered hasn't been saved, and no number has been bought yet.",
  });

  return (
    <>
      {open ? (
        <SideDrawer
          width="min(1040px, 84vw)"
          title={title}
          isOpen={open}
          isTab={false}
          enableResponsive
          handleClose={attemptClose}
          content={
            <AddNumber handleClose={close} onCancel={attemptClose} onDirtyChange={setIsDirty} />
          }
        />
      ) : null}
      <AlertConfirm {...discardConfirmProps} />
    </>
  );
};

export default InlineAddNumberDrawer;
