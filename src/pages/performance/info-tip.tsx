import type { ReactElement, ReactNode } from 'react';
import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import { TooltipContent } from '@/components/ui/tooltip';

/**
 * The hover explanation used across every Analytics tab.
 *
 * These were all `title="..."`, which hands the job to the browser: a pale OS
 * box that ignores the console's type and colour, waits a second or two before
 * it shows, sizes itself to the whole sentence on one line - so a long one ran
 * off the side of the screen and over the tiles next to it - and cannot be
 * styled at all. This is the same panel the rest of the product uses
 * (`.mcm-infotip`), portalled out of the table so nothing clips it, flipped
 * automatically when it would cross an edge, and wrapped at a readable width.
 *
 * The child has to take a ref, so it must be a DOM element or a component that
 * forwards one. Without `tip` this renders the child untouched, which keeps
 * conditional hints (`hint ? ... : undefined`) at the call site simple.
 */
const InfoTip = ({
  tip,
  children,
  side = 'top',
  align = 'center',
}: {
  tip?: ReactNode;
  children: ReactElement;
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
}) => {
  if (!tip) return children;
  return (
    <TooltipPrimitive.Root>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipContent side={side} align={align} className="mcm-infotip mcm-infotip--perf">
        {tip}
      </TooltipContent>
    </TooltipPrimitive.Root>
  );
};

export default InfoTip;
