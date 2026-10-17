import { useEffect, useRef, useState } from 'react';
import { Check, Lock } from 'lucide-react';
import { useCampaignInboundMode } from '@/hooks/use-campaign-inbound-mode';
import { INBOUND_MODE_WORDS, protectedFlagSentence, type InboundMode } from '@/lib/campaign-inbound-mode';
import { handleAlert } from '@/lib/utils';
import InboundModeCards, { InboundModeIcon } from '@/components/running-campaign-outer/campaign-inbound-mode-cards';

/* The Blended / Protected badge beside the campaign's name (prototype round
   19, didBadge). Pressing it opens the same two cards as the Join window;
   the change applies from the next call to the agent's own number - one
   already ringing keeps the mode it arrived under, because the switch decided
   its route when it arrived. A campaign whose admin fixed the mode shows a
   lock and only says so. */
const DialpadCampaignModeBadge = ({ campaign }: { campaign: any }) => {
  const { mode, locked, flag, choose } = useCampaignInboundMode(campaign);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<InboundMode>(mode);
  const boxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) setDraft(mode);
  }, [open, mode]);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (event: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const flagNote = mode === 'protected' ? protectedFlagSentence(flag) : null;
  const words = INBOUND_MODE_WORDS[mode];

  return (
    <div className="cx-didwrap" ref={boxRef}>
      <button
        type="button"
        className={`cx-didbadge ${mode}${locked ? ' locked' : ''}`}
        aria-haspopup={locked ? undefined : 'dialog'}
        aria-expanded={locked ? undefined : open}
        title={flagNote || (locked ? 'Set by your admin for this campaign' : 'Change inbound mode')}
        onClick={() => {
          if (locked) {
            handleAlert({
              text: "This campaign's inbound mode is set by your admin — you can't change it here.",
              type: 'info',
            });
            return;
          }
          setOpen((value) => !value);
        }}
      >
        <InboundModeIcon mode={mode} />
        {words.badge}
        {locked ? <Lock aria-hidden="true" /> : null}
        {flagNote ? <span className="cx-didwarn" aria-label={flagNote} /> : null}
      </button>
      {open ? (
        <div className="cx-didsheet" role="dialog" aria-label="Change inbound mode">
          <b className="cx-didsheet-h">Change inbound mode</b>
          <p className="cx-didsheet-p">
            Takes effect on the next call to your own number — a call already ringing keeps the mode it
            arrived under.
          </p>
          <InboundModeCards picked={draft} locked={null} onPick={setDraft} />
          {draft === 'protected' && protectedFlagSentence(flag) ? (
            <p className="cx-didsheet-warn">{protectedFlagSentence(flag)}</p>
          ) : null}
          <div className="cx-didsheet-f">
            <button
              type="button"
              className="cx-didsheet-btn primary"
              onClick={() => {
                choose(draft);
                setOpen(false);
                if (draft !== mode)
                  handleAlert({
                    text: `Mode changed to ${INBOUND_MODE_WORDS[draft].label} — takes effect on the next call to your own number.`,
                    type: 'success',
                  });
              }}
            >
              <Check aria-hidden="true" />
              Apply
            </button>
            <button type="button" className="cx-didsheet-btn" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
};

export default DialpadCampaignModeBadge;
