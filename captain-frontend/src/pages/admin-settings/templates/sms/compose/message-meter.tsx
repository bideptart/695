import { cn } from '@/lib/utils';
import type { SmsMetrics } from '@/lib/broadcasting/sms-segments';

/**
 * Characters, parts, encoding and cost for the message being composed.
 *
 * Parts matter more than characters: a message is billed per part, and the
 * boundary moves depending on encoding — a single emoji drops the budget from
 * 160 characters to 70 by forcing UCS-2. Showing encoding alongside the count
 * is what makes that sudden jump explicable rather than mysterious.
 */
const MessageMeter = ({
  metrics,
  costCents,
  currency = '₹',
}: {
  metrics: SmsMetrics;
  costCents: number;
  currency?: string;
}) => (
  <div className="ml-auto flex items-center gap-4 whitespace-nowrap text-xs tabular-nums text-gray-600 dark:text-muted-foreground">
    <span>
      Characters{' '}
      <strong
        className={cn(
          'text-gray-900 dark:text-foreground',
          metrics.atLimit && 'text-red-500 dark:text-red-400',
        )}
      >
        {metrics.length}/{metrics.denominator}
      </strong>
    </span>
    <span>
      Parts{' '}
      <strong
        className={cn(
          'text-gray-900 dark:text-foreground',
          metrics.overLimit && 'text-red-500 dark:text-red-400',
        )}
      >
        {metrics.parts}/{metrics.maxParts}
      </strong>
    </span>
    <span>
      Encoding <strong className="text-gray-900 dark:text-foreground">{metrics.encoding}</strong>
    </span>
    <span>
      Cost{' '}
      <strong className="text-gray-900 dark:text-foreground">
        {currency}
        {(costCents / 100).toFixed(2)}
      </strong>
    </span>
  </div>
);

export default MessageMeter;
