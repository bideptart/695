import { useState } from 'react';

/* Every "add new X" popup audited across the product had the same gap:
   Cancel, the drawer's X, Escape and an outside click all discarded typed
   or recorded content with zero warning. A handful of screens (Blocked
   numbers, Coaching Teams' delete step) already asked first; this hook is
   that pattern pulled out once, so it stops getting hand-rolled - and
   sometimes half-rolled - screen by screen.

   `isDirty` is the caller's job on purpose: what counts as "the user typed
   something" is different on every screen (a plain react-hook-form
   `formState.isDirty`, or a hand-written check that excludes an
   auto-filled field the way Invite People's extension number is excluded).
   This hook does not guess at that - it only turns "yes, something would be
   lost" into "ask before closing", once. */

interface UseDiscardConfirmOptions {
  /** True when closing right now would throw away something real. */
  isDirty: boolean;
  /** What actually closes the screen once the user is sure. */
  onClose: () => void;
  /** Defaults read fine on their own but rarely say what's actually lost -
      pass a message naming the real thing (a recording, a typed token, a
      half-built role) whenever one is easy to name. */
  headerText?: string;
  message?: string;
}

export function useDiscardConfirm({
  isDirty,
  onClose,
  headerText = 'Discard your changes?',
  message = "What you've entered hasn't been saved.",
}: UseDiscardConfirmOptions) {
  const [open, setOpen] = useState(false);

  /* The one thing every caller wires to Cancel / the X / onOpenChange(false)
     instead of onClose itself. */
  const attemptClose = () => {
    if (isDirty) {
      setOpen(true);
      return;
    }
    onClose();
  };

  const discardConfirmProps = {
    open,
    setOpen,
    headerText,
    descriptionTextComp: <span>{message}</span>,
    closeBtnText: 'Keep editing',
    confirmBtnText: 'Discard',
    onCancel: () => setOpen(false),
    onClose: () => setOpen(false),
    onConfirm: () => {
      setOpen(false);
      onClose();
    },
  };

  return { attemptClose, discardConfirmProps };
}
