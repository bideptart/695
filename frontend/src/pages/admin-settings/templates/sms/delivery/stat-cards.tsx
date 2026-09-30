import { cn } from '@/lib/utils';

/** r=16 ⇒ circumference ≈ 100.53, the dash budget the donut splits. */
const CIRCUMFERENCE = 100.53;

const TONES = {
  teal: 'text-green-500',
  ruby: 'text-red-500',
  amber: 'text-amber-500',
  brand: 'text-primary',
} as const;

export interface StatCard {
  label: string;
  sublabel?: string;
  /** A plain card shows `value`; a donut shows `pct`. */
  type: 'plain' | 'donut';
  value?: string;
  pct?: number;
  tone?: keyof typeof TONES;
  loading?: boolean;
}

const DeliveryStatCards = ({ cards }: { cards: StatCard[] }) => (
  <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
    {cards.map((card) =>
      card.type === 'plain' ? (
        <div
          key={card.label}
          className="flex flex-col gap-2 card px-5 py-4"
        >
          <span className="text-xs font-semibold uppercase tracking-wider text-gray-500">
            {card.label}
          </span>
          <span className="text-3xl font-bold leading-none tabular-nums">
            {card.loading ? '—' : card.value}
          </span>
          {card.sublabel && <span className="text-xs text-gray-500">{card.sublabel}</span>}
        </div>
      ) : (
        <div
          key={card.label}
          className="flex items-center gap-4 card px-5 py-4"
        >
          <svg viewBox="0 0 40 40" className="h-14 w-14 shrink-0 -rotate-90">
            <circle
              cx="20"
              cy="20"
              r="16"
              fill="none"
              strokeWidth="5"
              stroke="currentColor"
              className="text-gray-100 dark:text-muted"
            />
            {(card.pct ?? 0) > 0 && (
              <circle
                cx="20"
                cy="20"
                r="16"
                fill="none"
                strokeWidth="5"
                stroke="currentColor"
                strokeLinecap="round"
                strokeDasharray={`${((card.pct ?? 0) / 100) * CIRCUMFERENCE} ${
                  CIRCUMFERENCE - ((card.pct ?? 0) / 100) * CIRCUMFERENCE
                }`}
                className={cn('transition-all duration-700', TONES[card.tone ?? 'brand'])}
              />
            )}
          </svg>
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="truncate text-xs font-semibold uppercase tracking-wider text-gray-500">
              {card.label}
            </span>
            <span
              className={cn(
                'text-2xl font-bold leading-none tabular-nums',
                TONES[card.tone ?? 'brand'],
              )}
            >
              {card.loading ? '—' : `${card.pct}%`}
            </span>
            {card.sublabel && <span className="text-xs text-gray-500">{card.sublabel}</span>}
          </div>
        </div>
      ),
    )}
  </div>
);

export default DeliveryStatCards;
