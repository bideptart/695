/* The shadcn dialog without its portal.
 *
 * react-dom/server renders nothing for createPortal, so a Radix dialog is
 * invisible to a static render even when it is open. This keeps every child
 * real - the opening-hours dialog, its ForwardingActions block, its holiday
 * rows - and only replaces the portal, which is what the browser would draw.
 */
import type { ReactNode } from 'react';

type Props = { children?: ReactNode; className?: string; [key: string]: any };

export const Dialog = ({ open, children }: Props) => (open === false ? null : <>{children}</>);
export const DialogPortal = ({ children }: Props) => <>{children}</>;
export const DialogOverlay = () => null;
export const DialogClose = ({ children, ...rest }: Props) => <button type="button" {...rest}>{children}</button>;
export const DialogTrigger = ({ children, ...rest }: Props) => <button type="button" {...rest}>{children}</button>;
export const DialogContent = ({ children, className, showCloseButton: _s, ...rest }: Props) => (
  <div role="dialog" className={className} {...rest}>{children}</div>
);
export const DialogHeader = ({ children, ...rest }: Props) => <div {...rest}>{children}</div>;
export const DialogFooter = ({ children, ...rest }: Props) => <div {...rest}>{children}</div>;
export const DialogTitle = ({ children, ...rest }: Props) => <h2 {...rest}>{children}</h2>;
export const DialogDescription = ({ children, ...rest }: Props) => <p {...rest}>{children}</p>;
