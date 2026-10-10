import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

// Asked before switching assistant mid-chat in a Playground: the test chat
// belongs to the current assistant, so switching clears it.
export function SwitchAssistantDialog({
  open,
  fromName,
  toName,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  fromName?: string;
  toName?: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(isOpen) => { if (!isOpen) onCancel(); }}>
      <DialogContent showCloseButton={false} className="max-w-sm rounded-2xl p-6 bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 shadow-xl">
        <DialogHeader className="text-left gap-1.5">
          <DialogTitle className="text-base font-bold text-gray-950 dark:text-white">
            Switch to {toName || 'another assistant'}?
          </DialogTitle>
          <DialogDescription className="text-xs leading-relaxed text-gray-500 dark:text-gray-400">
            Your current test chat{fromName ? ` with ${fromName}` : ''} will be cleared. The new assistant starts a fresh conversation.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="mt-4 flex-row justify-end gap-2.5 sm:flex-row">
          <Button
            type="button"
            variant="outline"
            onClick={onCancel}
            className="h-9 px-4 rounded-xl text-xs font-medium border-gray-200 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-200 dark:hover:bg-gray-600 dark:hover:text-white"
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={onConfirm}
            className="h-9 px-4 rounded-xl text-xs font-semibold bg-primary hover:bg-primary/90 text-white shadow-xs cursor-pointer"
          >
            Switch assistant
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
