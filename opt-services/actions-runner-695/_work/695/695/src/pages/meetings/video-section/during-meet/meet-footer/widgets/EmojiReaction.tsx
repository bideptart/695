import { useJitsi } from '@/hooks/use-jitsi';
import { Hand } from 'lucide-react';

export const REACTION_EMOJIS = [
  { emoji: '👍', label: 'Thumbs up' },
  { emoji: '❤️', label: 'Heart' },
  { emoji: '😂', label: 'Laugh' },
  { emoji: '👏', label: 'Clap' },
  { emoji: '🎉', label: 'Celebrate' },
  { emoji: '😮', label: 'Surprised' },
  { emoji: '😄', label: 'Smile' },
];

/** The reaction row (prototype #liveReactMenu) and, when the plan allows it,
    the raise-hand toggle. Sends through the Jitsi context as before. */
const EmojiReaction = ({ showRaiseHand = false }: { showRaiseHand?: boolean }) => {
  const { sendEmojiReaction, sendHandRaisedEvent, isHandRaised } = useJitsi();

  return (
    <div className="live-react-wrap">
      <div className="live-react-row" role="group" aria-label="Reactions">
        {REACTION_EMOJIS.map(({ emoji, label }) => (
          <button
            key={emoji}
            type="button"
            className="live-react"
            aria-label={label}
            onClick={() => sendEmojiReaction(emoji)}
          >
            {emoji}
          </button>
        ))}
      </div>
      {showRaiseHand ? (
        <button
          type="button"
          className={`live-hand-btn${isHandRaised ? ' on' : ''}`}
          aria-pressed={Boolean(isHandRaised)}
          onClick={() => sendHandRaisedEvent()}
        >
          <Hand className="h-4 w-4" />
          {isHandRaised ? 'Lower hand' : 'Raise hand'}
        </button>
      ) : null}
    </div>
  );
};

export default EmojiReaction;
