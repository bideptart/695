import { useJitsi } from '@/hooks/use-jitsi';
import { Captions, Ellipsis, MessageSquareText, Users, X } from 'lucide-react';
import { useEffect, type ReactElement } from 'react';
import MoreOptions from '../meet-footer/widgets/MoreOptions';
import MeetingChat from '../meet-footer/widgets/participant-chat';
import Participants from '../meet-footer/widgets/participant-chat/Participants';
import Subtitles from '../meet-footer/widgets/Subtitles';
import { useCaptionStatus, useTranscriptEntries } from '../captions/store';
import { useRoom, type RoomPanel } from '../room-context';

/*
 * Right-hand panel (prototype #livePanel): an inline column from 768px up
 * that animates to --live-panel-w, an off-canvas sheet below that. One state
 * (`panel`) picks Chat, Participants, Transcript or More options.
 */
const SidePanel = () => {
  const { participantsListing, isUserSubtitlesOn } = useJitsi();
  const { panel, setPanel, access, unreadCount } = useRoom();
  const isOpen = panel !== null;
  const count = (participantsListing?.length || 0) + 1;
  /* Once you have used captions, the Transcript tab stays while there is a
     transcript, so it can still be read and downloaded with captions off. */
  const hasTranscript = useTranscriptEntries().length > 0;
  const { viewerOptedIn } = useCaptionStatus();
  const showTranscript = isUserSubtitlesOn || (viewerOptedIn && hasTranscript);

  /* Fall back when the tab being shown stops existing. */
  useEffect(() => {
    if (panel === 'captions' && !showTranscript) setPanel(null);
    if (panel === 'chat' && !access.CHAT) setPanel(null);
  }, [panel, showTranscript, access.CHAT, setPanel]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role="dialog"],[role="alertdialog"]')) {
        setPanel(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, setPanel]);

  const tabs: Array<{ id: Exclude<RoomPanel, null>; label: string; icon: ReactElement }> = [];
  if (access.CHAT) tabs.push({ id: 'chat', label: 'Chat', icon: <MessageSquareText /> });
  tabs.push({ id: 'participants', label: `Participants (${count})`, icon: <Users /> });
  if (showTranscript) tabs.push({ id: 'captions', label: 'Transcript', icon: <Captions /> });

  return (
    <>
      {isOpen ? (
        <button
          type="button"
          className="live-panel-scrim"
          aria-label="Close panel"
          onClick={() => setPanel(null)}
        />
      ) : null}
      <aside
        className={`live-panel${isOpen ? ' open' : ''}`}
        aria-label="Meeting panel"
        aria-hidden={!isOpen}
        inert={!isOpen}
      >
        <div className="live-panel-inner">
          <div className="live-panel-head">
            {panel === 'more' ? (
              <h2 className="live-panel-title">
                <Ellipsis className="h-4 w-4" />
                More options
              </h2>
            ) : (
              <nav className="live-tabs" role="tablist" aria-label="Panel">
                {tabs.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={panel === tab.id}
                    className={`live-tab${panel === tab.id ? ' active' : ''}`}
                    onClick={() => setPanel(tab.id)}
                  >
                    {tab.icon}
                    {tab.label}
                    {tab.id === 'chat' && unreadCount > 0 && panel !== 'chat' ? (
                      <span className="live-tab-dot" aria-label={`${unreadCount} unread`} />
                    ) : null}
                  </button>
                ))}
              </nav>
            )}
            <button
              type="button"
              className="live-icon-btn"
              aria-label="Close panel"
              onClick={() => setPanel(null)}
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="live-panel-body" role="tabpanel">
            {panel === 'chat' && access.CHAT ? <MeetingChat /> : null}
            {panel === 'participants' ? <Participants /> : null}
            {panel === 'captions' ? <Subtitles /> : null}
            {panel === 'more' ? <MoreOptions /> : null}
          </div>
        </div>
      </aside>
    </>
  );
};

export default SidePanel;
