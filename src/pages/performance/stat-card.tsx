import type { ReactNode } from 'react';
import InfoTip from './info-tip';

/**
 * The stat tile every Performance tab is built from, on the MCM Unified
 * Console design system (`.stat` in `components/mcm/mcm-page.css`).
 * Tone maps onto the shared status tokens rather than raw colours so light
 * and dark stay in step.
 *
 * `hint` explains the figure in plain words (shown on hover and focus);
 * `onClick` turns the tile into a button that opens the detail behind it.
 */
export type StatCardTone = 'default' | 'warning' | 'danger' | 'success';

const TONE_STYLE: Record<StatCardTone, string | undefined> = {
  default: undefined,
  warning: 'var(--warn)',
  danger: 'var(--crit)',
  success: 'var(--live)',
};

const PerfStatCard = ({
  label,
  value,
  sub,
  icon: Icon,
  tone = 'default',
  hint,
  onClick,
  actionLabel,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  icon?: any;
  tone?: StatCardTone;
  hint?: string;
  onClick?: () => void;
  /** What clicking does, read after the figure ("Opens Inbound - test"). */
  actionLabel?: string;
}) => {
  const body = (
    <>
      <div
        style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}
      >
        <span className="k">{label}</span>
        {Icon && (
          /* The explanation hangs off the icon, not the tile. Wrapped round the
             whole card it fired from anywhere inside it, so crossing the row
             threw a panel up over the card next door. */
          <InfoTip tip={hint}>
          <span
            className={hint ? 'has-tip' : undefined}
            style={{
              display: 'grid',
              placeItems: 'center',
              width: 22,
              height: 22,
              flex: 'none',
              borderRadius: 99,
              background: 'var(--accent-wash)',
              color: 'var(--accent-ink)',
            }}
          >
            <Icon style={{ width: 13, height: 13 }} />
          </span>
          </InfoTip>
        )}
        {onClick ? (
          <span className="stat-go" aria-hidden="true">
            ›
          </span>
        ) : null}
      </div>
      <div className="v num" style={{ color: TONE_STYLE[tone] }}>
        {value}
      </div>
      {sub && (
        <div className="d" style={{ color: 'var(--ink-3)', fontWeight: 500 }}>
          {sub}
        </div>
      )}
    </>
  );

  const tile = onClick ? (
    <button type="button" className="stat is-link" onClick={onClick}>
      {body}
      {actionLabel ? <span className="sr-only">. {actionLabel}</span> : null}
    </button>
  ) : (
    <div className="stat" tabIndex={hint ? 0 : undefined}>
      {body}
    </div>
  );

  /* A card with no icon has nothing to hang the explanation off, so it keeps
     the whole tile as the target. Every card that has one puts it there. */
  if (!hint || Icon) return tile;
  return (
    <InfoTip tip={hint}>
      <span style={{ display: 'contents' }}>{tile}</span>
    </InfoTip>
  );
};

export default PerfStatCard;
