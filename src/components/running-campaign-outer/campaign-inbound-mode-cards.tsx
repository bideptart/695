import { ArrowLeftRight, Lock, Shield } from 'lucide-react';
import { INBOUND_MODES, INBOUND_MODE_WORDS, type InboundMode } from '@/lib/campaign-inbound-mode';
import './campaign-inbound-mode.css';

/* The two cards the prototype offers (didModeCardHtml): Blended and
   Protected. Shared by the Join window and the call screen's mode sheet. A
   locked campaign shows the admin's choice with a lock and the other card
   disabled. */

export const InboundModeIcon = ({ mode }: { mode: InboundMode }) =>
  mode === 'protected' ? <Shield aria-hidden="true" /> : <ArrowLeftRight aria-hidden="true" />;

const InboundModeCards = ({
  picked,
  locked,
  onPick,
}: {
  picked: InboundMode;
  locked: InboundMode | null;
  onPick: (mode: InboundMode) => void;
}) => (
  <div className="cx-modecards" role="radiogroup" aria-label="Inbound mode for this session">
    {INBOUND_MODES.map((mode) => {
      const on = picked === mode;
      const off = Boolean(locked) && !on;
      const words = INBOUND_MODE_WORDS[mode];
      return (
        <button
          key={mode}
          type="button"
          role="radio"
          aria-checked={on}
          className={`cx-modecard${on ? ' on' : ''}`}
          disabled={off}
          title={off ? 'Set by your admin for this campaign' : undefined}
          onClick={() => (locked ? undefined : onPick(mode))}
        >
          <InboundModeIcon mode={mode} />
          <b>
            {words.label}
            {locked && on ? <Lock aria-hidden="true" /> : null}
          </b>
          <span>{words.description}</span>
        </button>
      );
    })}
  </div>
);

export default InboundModeCards;
