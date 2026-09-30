import type { FC } from 'react';
import { Button } from '@/components/ui/button';
import { Icon } from '@/assets/icons/icon';

interface IDiscardConfirmDialogProps {
  open: boolean;
  onContinue: () => void;
  onDiscard: () => void;
}

/** Shared "unsaved changes" gate for every template editor (SMS/WhatsApp/
 * Email/RCS) — same copy and layout across all of them, so factored out
 * once instead of copy-pasted per template type. z-[60] to sit above both
 * SideDrawer (z-30) and any Dialog-based view modal (z-50) it may be
 * triggered from. */
const DiscardConfirmDialog: FC<IDiscardConfirmDialogProps> = ({ open, onContinue, onDiscard }) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4" onClick={onContinue}>
      <div
        className="bg-white dark:bg-card rounded-xl max-w-sm w-full p-5 flex flex-col gap-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <p className="font-semibold text-gray-900 dark:text-foreground">Discard template?</p>
          <button type="button" onClick={onContinue}>
            <Icon name="CloseIcon" className="w-4 h-4" />
          </button>
        </div>
        <p className="text-sm text-gray-500 dark:text-muted-foreground">
          You have an unfinished template. Discard it, or continue editing?
        </p>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant={'secondary'} onClick={onContinue}>
            Continue
          </Button>
          <Button type="button" variant={'primary'} onClick={onDiscard}>
            Discard
          </Button>
        </div>
      </div>
    </div>
  );
};

export default DiscardConfirmDialog;
