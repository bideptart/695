import { cn } from '@/lib/utils';
import type { ConversationPriority } from '@/interfaces/conversation-interface';

/**
 * Signal-bar priority indicator (Chatwoot style): three ascending bars, filled
 * for the level -- low 1, medium 2, high 3 -- and urgent shown in red with an
 * exclamation mark in place of the third bar. `null` ("None") is three grey bars.
 */
const FILLED: Record<Exclude<ConversationPriority, null>, number> = {
  low: 1,
  medium: 2,
  high: 3,
  urgent: 2,
};

const ACTIVE = '#f5c04a';
const URGENT = '#d9534f';
const IDLE = '#d4d7dd';

export const PriorityIcon = ({
  priority,
  className,
}: {
  priority: ConversationPriority;
  className?: string;
}) => {
  const isUrgent = priority === 'urgent';
  const filled = priority ? FILLED[priority] : 0;
  const color = isUrgent ? URGENT : ACTIVE;
  // Bars: x, top, height (viewBox 0 0 16 14, baseline y=14).
  const bars = [
    { x: 1, y: 8, h: 6 },
    { x: 6, y: 4, h: 10 },
    { x: 11, y: 0, h: 14 },
  ];

  return (
    <svg
      viewBox="0 0 16 14"
      aria-hidden="true"
      className={cn('shrink-0', className)}
      width="16"
      height="14"
    >
      {bars.map((bar, i) => {
        // Urgent replaces the third bar with an exclamation mark.
        if (isUrgent && i === 2) {
          return (
            <g key={i} fill={color}>
              <rect x={11.5} y={0} width={3} height={9} rx={1.5} />
              <circle cx={13} cy={12.4} r={1.6} />
            </g>
          );
        }
        return (
          <rect
            key={i}
            x={bar.x}
            y={bar.y}
            width={3}
            height={bar.h}
            rx={1.5}
            fill={i < filled ? color : IDLE}
          />
        );
      })}
    </svg>
  );
};
