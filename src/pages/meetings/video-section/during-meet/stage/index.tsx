import { useJitsi } from '@/hooks/use-jitsi';
import { ChevronDown, ChevronUp, Eye, Maximize2, Minimize2, PenLine, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import LocalTrackContainer, { useLocalParticipantId } from '../local-track-container';
import { CaptionsPill } from '../meet-footer/widgets/Subtitles';
import PersentationTrackContainer from '../presenting-track-container';
import IndividualTrack from '../remote-track-container/individual-track';
import { useRoom } from '../room-context';
import { computeGallery, normalizeParticipantId } from '../room-utils';
import Whiteboard from '../whiteboard';

const isLiveTrack = (track: any) => Boolean(track && !track?.muted && !track?.isMuted?.());

/* Floating emoji reactions (2.2s rise). Only reactions that arrive while the
   room is mounted float; the context keeps a capped history. */
const FloatingReactions = () => {
  const { emojiReactions } = useJitsi();
  const lastSeenRef = useRef<any>(emojiReactions?.[emojiReactions.length - 1]);
  const [floats, setFloats] = useState<Array<{ key: number; emoji: string; left: number }>>([]);
  const counterRef = useRef(0);

  useEffect(() => {
    const list = Array.isArray(emojiReactions) ? emojiReactions : [];
    if (!list.length) return;
    const last = list[list.length - 1];
    if (last === lastSeenRef.current) return;
    const index = lastSeenRef.current ? list.lastIndexOf(lastSeenRef.current) : -1;
    const fresh = index >= 0 ? list.slice(index + 1) : [last];
    lastSeenRef.current = last;
    const added = fresh.map((reaction: any) => {
      counterRef.current += 1;
      return {
        key: counterRef.current,
        emoji: String(reaction?.msg ? reaction.msg : reaction),
        left: 8 + Math.random() * 30,
      };
    });
    setFloats((current) => [...current, ...added].slice(-20));
    const keys = new Set(added.map((item) => item.key));
    const timer = window.setTimeout(() => {
      setFloats((current) => current.filter((item) => !keys.has(item.key)));
    }, 2300);
    return () => window.clearTimeout(timer);
  }, [emojiReactions]);

  if (!floats.length) return null;
  return (
    <div className="live-floats" aria-hidden="true">
      {floats.map((item) => (
        <span key={item.key} className="live-float" style={{ left: `${item.left}%` }}>
          {item.emoji}
        </span>
      ))}
    </div>
  );
};

const WhiteboardView = ({ onHide }: { onHide: () => void }) => {
  const { whiteBoardState, handleWhiteBoard, userID, userName } = useJitsi();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [isFull, setIsFull] = useState(false);
  const isOwner =
    normalizeParticipantId(whiteBoardState?.startedBy || '') ===
    normalizeParticipantId(userID || '');

  useEffect(() => {
    const onChange = () => setIsFull(document.fullscreenElement === panelRef.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const toggleFull = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await panelRef.current?.requestFullscreen?.();
    } catch (err) {
      console.warn('Whiteboard fullscreen toggle failed', err);
    }
  };

  return (
    <div className="live-whiteboard" ref={panelRef} aria-label="Whiteboard">
      <div className="live-wb-bar">
        <PenLine className="h-4 w-4" />
        <span className="live-wb-title">
          Whiteboard
          <span className="live-desc">
            {isOwner
              ? 'You started it'
              : `Started by ${whiteBoardState?.startedByName || 'someone'}`}
          </span>
        </span>
        <button type="button" className="live-pill" onClick={toggleFull}>
          {isFull ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          <span className="live-hide-sm">{isFull ? 'Exit full screen' : 'Full screen'}</span>
        </button>
        <button
          type="button"
          className="live-pill"
          onClick={() => {
            if (isOwner) {
              handleWhiteBoard({
                isWhiteBoardopen: false,
                startedBy: userID,
                startedByName: userName,
              });
            }
            onHide();
          }}
        >
          <X className="h-4 w-4" />
          <span>{isOwner ? 'Close' : 'Back to video'}</span>
        </button>
      </div>
      <div className="live-wb-body">
        <Whiteboard />
      </div>
    </div>
  );
};

const Stage = () => {
  const {
    participantsIds,
    remoteTracks,
    currentActiveScreenShareId,
    isScreenShareEnabled,
    dominantSpeaker,
    isSelfViewHidden,
    toggleSelfView,
    whiteBoardState,
    isUserSubtitlesOn,
  } = useJitsi();
  const { layout, pinnedId, setPinnedId, viewType, setViewType } = useRoom();
  const localId = useLocalParticipantId();
  const localKey = localId || 'local';

  const remoteIds = useMemo(() => Array.from(participantsIds || []), [participantsIds]);
  const isWhiteboardActive = Boolean(whiteBoardState?.isWhiteBoardopen);
  const showWhiteboard = isWhiteboardActive && viewType === 'whiteboard';

  /* Only a live desktop track counts as a share: currentActiveScreenShareId
     also carried the old UI's click-to-enlarge focus. */
  const remoteSharerId =
    currentActiveScreenShareId &&
    remoteIds.includes(currentActiveScreenShareId) &&
    isLiveTrack(remoteTracks?.[currentActiveScreenShareId]?.desktop)
      ? currentActiveScreenShareId
      : '';
  const isSharing = Boolean(remoteSharerId || isScreenShareEnabled);
  const content: 'whiteboard' | 'share' | 'tiles' = showWhiteboard
    ? 'whiteboard'
    : isSharing
      ? 'share'
      : 'tiles';

  /* A pin on someone who has left falls away. */
  useEffect(() => {
    if (pinnedId && pinnedId !== localKey && !remoteIds.includes(pinnedId)) setPinnedId('');
  }, [pinnedId, localKey, remoteIds, setPinnedId]);

  const mainId = useMemo(() => {
    const present = (id: string) => Boolean(id) && (id === localKey || remoteIds.includes(id));
    if (present(pinnedId)) return pinnedId;
    if (remoteSharerId) return remoteSharerId;
    const speaker = normalizeParticipantId(dominantSpeaker || '');
    if (speaker && remoteIds.includes(speaker)) return speaker;
    if (remoteIds.length) return remoteIds[0];
    return localKey;
  }, [pinnedId, remoteSharerId, dominantSpeaker, remoteIds, localKey]);

  const effectiveLayout = content === 'tiles' ? layout : layout === 'focus' ? 'focus' : 'speaker';
  const showLocalThumb = !isSelfViewHidden;
  const stripCount = remoteIds.length + (showLocalThumb ? 1 : 0);
  const showStrip =
    effectiveLayout === 'speaker' && (content !== 'tiles' ? stripCount > 0 : stripCount > 1);

  /* ---- gallery sizing ---- */
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [gallery, setGallery] = useState({ columns: 1, tileWidth: 240, scroll: false, gap: 8 });
  const galleryCount = remoteIds.length + (showLocalThumb || !remoteIds.length ? 1 : 0);

  useLayoutEffect(() => {
    if (effectiveLayout !== 'gallery') return;
    const el = stageRef.current;
    if (!el) return;
    const measure = () => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const style = getComputedStyle(el);
      const padX = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
      const padY = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
      const gap = 0.5 * rem;
      setGallery({
        ...computeGallery({
          count: galleryCount,
          width: el.clientWidth - padX,
          height: el.clientHeight - padY,
          gap,
          minWidth: 9 * rem,
        }),
        gap,
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [effectiveLayout, galleryCount]);

  /* ---- strip scrolling ---- */
  const stripRef = useRef<HTMLDivElement | null>(null);
  const scrollStrip = (direction: 1 | -1) => {
    const el = stripRef.current;
    if (!el) return;
    el.scrollBy({ top: direction * el.clientHeight * 0.8, behavior: 'smooth' });
  };

  const renderTile = (id: string, variant: 'main' | 'strip' | 'gallery', primary = false) =>
    id === localKey ? (
      <LocalTrackContainer
        key={`local-${variant}`}
        variant={variant}
        selected={variant === 'strip' && content === 'tiles' && mainId === localKey}
        primary={primary}
      />
    ) : (
      <IndividualTrack
        key={`${id}-${variant}`}
        participantId={id}
        variant={variant}
        selected={variant === 'strip' && content === 'tiles' && mainId === id}
        preferCamera={content === 'share' && id === remoteSharerId}
      />
    );

  const galleryStyle = {
    ['--gal-w' as any]: `${gallery.tileWidth}px`,
    ['--gal-cw' as any]: `${gallery.columns * gallery.tileWidth + (gallery.columns - 1) * gallery.gap}px`,
  } as CSSProperties;

  /* The local <video> keeps its legacy id on exactly one element: the main
     tile when it shows you, else your thumbnail. */
  const localIsMain = content === 'tiles' && effectiveLayout !== 'gallery' && mainId === localKey;

  return (
    <div className="live-main">
      {showStrip ? (
        <div className="live-strip-wrap">
          <button
            type="button"
            className="live-nav live-md-up"
            aria-label="Previous participants"
            onClick={() => scrollStrip(-1)}
          >
            <ChevronUp className="h-4 w-4" />
          </button>
          <div className="live-strip" ref={stripRef} role="list" aria-label="Participants">
            {remoteIds.map((id) => renderTile(id, 'strip'))}
            {showLocalThumb ? renderTile(localKey, 'strip', !localIsMain) : null}
          </div>
          <button
            type="button"
            className="live-nav live-md-up"
            aria-label="Next participants"
            onClick={() => scrollStrip(1)}
          >
            <ChevronDown className="h-4 w-4" />
          </button>
        </div>
      ) : null}

      <section className="live-stage-col" aria-label="Video">
        <div className="live-main-area">
          {content === 'whiteboard' ? (
            <WhiteboardView onHide={() => setViewType('grid')} />
          ) : content === 'share' ? (
            <PersentationTrackContainer sharerId={remoteSharerId} />
          ) : effectiveLayout === 'gallery' ? (
            <div
              ref={stageRef}
              className={`live-gallery-wrap${gallery.scroll ? ' scroll' : ''}`}
              style={galleryStyle}
            >
              <div className="live-gallery">
                {showLocalThumb || !remoteIds.length ? (
                  <div className="live-gal-cell">{renderTile(localKey, 'gallery', true)}</div>
                ) : null}
                {remoteIds.map((id) => (
                  <div className="live-gal-cell" key={id}>
                    {renderTile(id, 'gallery')}
                  </div>
                ))}
              </div>
            </div>
          ) : (
            renderTile(mainId, 'main', localIsMain)
          )}

          {isWhiteboardActive && content !== 'whiteboard' ? (
            <button
              type="button"
              className="live-show-tile live-show-wb"
              onClick={() => setViewType('whiteboard')}
            >
              <PenLine className="h-3.5 w-3.5" />
              Open whiteboard
            </button>
          ) : null}
          {isSelfViewHidden ? (
            <button type="button" className="live-show-tile" onClick={() => toggleSelfView()}>
              <Eye className="h-3.5 w-3.5" />
              Show my tile
            </button>
          ) : null}
          {isUserSubtitlesOn ? <CaptionsPill /> : null}
          <FloatingReactions />
        </div>
      </section>
    </div>
  );
};

export default Stage;
