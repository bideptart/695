/* One dialog frame for the five Licensing dialogs: title, scrolling body, a
   footer that stays in view on a short laptop screen. */

import type { ReactNode } from 'react';

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

export const DialogShell = ({
  title,
  description,
  close,
  footer,
  children,
  wide,
}: {
  title: ReactNode;
  description?: string;
  close: () => void;
  footer: ReactNode;
  children: ReactNode;
  wide?: boolean;
}) => (
  <Dialog open onOpenChange={(o) => !o && close()}>
    <DialogContent className={cn('flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0', wide ? 'sm:max-w-[760px]' : 'sm:max-w-[560px]')}>
      <DialogHeader className="border-b border-gray-200 px-6 py-4 text-left">
        <DialogTitle className="text-lg font-semibold">{title}</DialogTitle>
        <DialogDescription className={description ? 'text-sm text-gray-500' : 'sr-only'}>{description || 'Licensing'}</DialogDescription>
      </DialogHeader>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4">{children}</div>
      <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-gray-200 bg-white px-6 py-3">{footer}</footer>
    </DialogContent>
  </Dialog>
);

export const Rows = ({ rows }: { rows: [ReactNode, ReactNode][] }) => (
  <div className="rounded-lg border border-gray-200 bg-gray-50 px-4 py-1">
    {rows.map(([k, v], i) => (
      <div key={i} className={cn('flex items-start justify-between gap-4 py-2 text-sm', i > 0 && 'border-t border-gray-200')}>
        <span className="text-gray-600">{k}</span>
        <span className="text-right font-medium text-gray-900">{v}</span>
      </div>
    ))}
  </div>
);
