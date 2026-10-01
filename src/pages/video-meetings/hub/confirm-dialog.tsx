import type { ReactNode } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { HubModal } from './primitives';

export interface ConfirmAction {
  label: string;
  onClick: () => void;
  variant?: 'primary' | 'danger' | 'outline';
}

/**
 * The prototype's `.modal-confirm`: a title, one line of text and a footer.
 * `cancelLabel: null` hides the cancel button (End/Leave for hosts keeps only ×).
 */
const ConfirmDialog = ({
  open,
  onOpenChange,
  title,
  text,
  confirmLabel,
  onConfirm,
  cancelLabel = 'Cancel',
  danger = true,
  busy = false,
  extraAction,
  showClose = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  text: ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
  cancelLabel?: string | null;
  danger?: boolean;
  busy?: boolean;
  extraAction?: ConfirmAction;
  showClose?: boolean;
}) => (
  <HubModal
    open={open}
    onOpenChange={(next) => !busy && onOpenChange(next)}
    title={title}
    size="confirm"
    hideHeader
    bodyClassName="vmx-confirm-body"
    footer={
      <>
        {cancelLabel !== null && (
          <button
            type="button"
            className="vmx-btn vmx-btn-outline"
            onClick={() => onOpenChange(false)}
            disabled={busy}
          >
            {cancelLabel}
          </button>
        )}
        {extraAction && (
          <button
            type="button"
            className={`vmx-btn vmx-btn-${extraAction.variant || 'outline'}`}
            onClick={extraAction.onClick}
            disabled={busy}
          >
            {extraAction.label}
          </button>
        )}
        <button
          type="button"
          className={`vmx-btn ${danger ? 'vmx-btn-danger' : 'vmx-btn-primary'}`}
          onClick={onConfirm}
          disabled={busy}
          data-autofocus
        >
          {busy ? 'Please wait…' : confirmLabel}
        </button>
      </>
    }
  >
    {showClose && (
      <DialogPrimitive.Close className="vmx-modal-close vmx-confirm-close" aria-label="Close">
        <X size={18} aria-hidden="true" />
      </DialogPrimitive.Close>
    )}
    <h3 aria-hidden="true">{title}</h3>
    <div className="vmx-confirm-text">{text}</div>
  </HubModal>
);

export default ConfirmDialog;
