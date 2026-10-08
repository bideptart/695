import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import { hueOf, initialsOf } from './room-utils';

/*
 * Room-skinned primitives. Menus and dialogs are portalled to <body>, outside
 * the room root, so each carries `vmx-room` itself to pick up the --live-*
 * tokens (and the light/dark switch with them).
 */

/** className for DropdownMenuContent inside the room. */
export const ROOM_MENU = 'vmx-room live-menu';

export const LiveAvatar = ({
  name,
  className = 'live-msg-avatar',
  style,
}: {
  name: string;
  className?: string;
  style?: CSSProperties;
}) => (
  <span
    className={className}
    style={{ ['--hue' as any]: hueOf(name), ...style }}
    aria-hidden="true"
  >
    {initialsOf(name)}
  </span>
);

export const LiveSwitch = ({
  checked,
  onChange,
  id,
  label,
  disabled = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  id?: string;
  label: string;
  disabled?: boolean;
}) => (
  <button
    type="button"
    role="switch"
    id={id}
    aria-checked={checked}
    aria-label={label}
    disabled={disabled}
    className={`live-switch${checked ? ' on' : ''}`}
    onClick={() => onChange(!checked)}
  >
    <span className="live-switch-thumb" />
  </button>
);

export const LiveDialog = ({
  open,
  onClose,
  title,
  children,
  size = 'md',
  dismissible = true,
  role = 'dialog',
  hideHeader = false,
  description,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  size?: 'md' | 'sm';
  dismissible?: boolean;
  role?: 'dialog' | 'alertdialog';
  hideHeader?: boolean;
  description?: ReactNode;
}) => (
  <DialogPrimitive.Root
    open={open}
    onOpenChange={(next) => {
      if (!next && dismissible) onClose();
    }}
  >
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="vmx-room live-scrim" />
      <DialogPrimitive.Content
        role={role}
        className={`vmx-room live-dialog${size === 'sm' ? ' live-dialog-sm' : ''}`}
        onEscapeKeyDown={(e) => {
          if (!dismissible) e.preventDefault();
        }}
        onPointerDownOutside={(e) => {
          if (!dismissible) e.preventDefault();
        }}
        onInteractOutside={(e) => {
          if (!dismissible) e.preventDefault();
        }}
      >
        {hideHeader ? (
          <DialogPrimitive.Title className="sr-only">{title}</DialogPrimitive.Title>
        ) : (
          <div className="live-dialog-head">
            <DialogPrimitive.Title className="live-dialog-title">{title}</DialogPrimitive.Title>
            {dismissible ? (
              <DialogPrimitive.Close className="live-icon-btn" aria-label="Close">
                <X className="h-4 w-4" />
              </DialogPrimitive.Close>
            ) : null}
          </div>
        )}
        {description ? (
          <DialogPrimitive.Description className="sr-only">
            {description}
          </DialogPrimitive.Description>
        ) : (
          <DialogPrimitive.Description className="sr-only">{title}</DialogPrimitive.Description>
        )}
        <div className="live-dialog-body">{children}</div>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  </DialogPrimitive.Root>
);
