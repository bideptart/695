import type { ReactNode } from 'react';
import { User } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * The band across the top of the campaign call screen's middle column (the
 * prototype's `.sh`): who or what is on the stage, a line under it, and the
 * state of the call on the right.
 *
 * Presentation only, and used only on the full-page campaign call screen
 * (every class is under `.cx-dial`). The pieces that own the stage - the lead
 * card, the waiting state, the incoming offer, the wrap-up - each draw one.
 */

export const stageInitials = (name: string): string => {
  const words = String(name || '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return '';
  /* A number on its own is not a name: no initials for it. */
  if (/^\d/.test(words[0])) return '';
  return (words[0][0] + (words.length > 1 ? words[words.length - 1][0] : '')).toUpperCase();
};

type DialpadCampaignStageHeadProps = {
  /** The person's name, for the initials tile; ignored when `icon` is given. */
  name?: string;
  icon?: ReactNode;
  title: ReactNode;
  /** The line under the title, one piece per item; empty pieces are dropped. */
  sub?: Array<ReactNode | null | undefined | false | ''>;
  /** Chips on the right: the call's state, recording, the countdown. */
  right?: ReactNode;
  className?: string;
};

const DialpadCampaignStageHead = ({
  name = '',
  icon,
  title,
  sub = [],
  right,
  className,
}: DialpadCampaignStageHeadProps) => {
  const initials = icon ? '' : stageInitials(name);
  const pieces = sub.filter((piece) => piece !== null && piece !== undefined && piece !== false && piece !== '');
  return (
    <div className={cn('cx-dial-sh', className)}>
      <div className="cx-dial-shav" aria-hidden="true">
        {icon || initials || <User />}
      </div>
      <div className="cx-dial-shmain">
        <div className="cx-dial-shnm">{title}</div>
        {pieces.length ? (
          <div className="cx-dial-shsub">
            {pieces.map((piece, index) => (
              <span key={index}>{piece}</span>
            ))}
          </div>
        ) : null}
      </div>
      {right ? <div className="cx-dial-shr">{right}</div> : null}
    </div>
  );
};

export default DialpadCampaignStageHead;
