import { useState } from 'react';

/** Drives DiscardConfirmDialog for a template editor: `setIsDirty` is fed
 * from the builder form's own react-hook-form `formState.isDirty` (via an
 * `onDirtyChange` prop), and `requestLeave` is what Back/Cancel/the
 * drawer's close (X) call instead of closing directly — a pristine form
 * closes immediately, a dirty one prompts first. `close` is whatever
 * actually dismisses the editor (closeDrawer, or a view-state setter). */
export const useDiscardConfirm = (close: () => void) => {
  const [isDirty, setIsDirty] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const requestLeave = () => {
    if (isDirty) {
      setShowConfirm(true);
    } else {
      close();
    }
  };

  const discardAndLeave = () => {
    setShowConfirm(false);
    close();
  };

  const continueEditing = () => setShowConfirm(false);

  const reset = () => {
    setIsDirty(false);
    setShowConfirm(false);
  };

  return { isDirty, setIsDirty, showConfirm, requestLeave, discardAndLeave, continueEditing, reset };
};
