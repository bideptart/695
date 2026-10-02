/*
 * The meeting whiteboard: a shared canvas drawn into the room (it used to be
 * an iframe to an external whiteboard service). Opening and closing still go
 * through handleWhiteBoard (the WHITEBOARD_ACTION command); the strokes are
 * synced by useWhiteboardSync(), which DuringMeet mounts for the whole call.
 * Bar after the prototype (#liveWhiteboard): Pen / Eraser, five pens, Undo,
 * Clear, then full screen and Close (owner) / Back to video (others).
 */
import { useJitsi } from '@/hooks/use-jitsi';
import { Eraser, Maximize2, Minimize2, Pencil, PenLine, Trash2, Undo2, X } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { normalizeParticipantId } from '../room-utils';
import Board from './board';
import { WB_CLEAR, WB_COLORS, WB_UNDO, inkFor, type WbTool } from './protocol';
import { whiteboardStore } from './store';
import { sendWhiteboard } from './use-whiteboard-sync';

export { useWhiteboardSync } from './use-whiteboard-sync';

/* The chosen pen survives the panel being hidden and shown again. */
const penPrefs: { tool: WbTool; color: string } = { tool: 'pen', color: WB_COLORS[0].value };

const isDarkNow = () =>
  typeof document !== 'undefined' && document.documentElement.classList.contains('dark');

const useIsDark = () => {
  const [dark, setDark] = useState(isDarkNow);
  useEffect(() => {
    const html = document.documentElement;
    const observer = new MutationObserver(() => setDark(html.classList.contains('dark')));
    observer.observe(html, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);
  return dark;
};

const WhiteboardView = ({ onHide }: { onHide: () => void }) => {
  const { whiteBoardState, handleWhiteBoard, userID, userName } = useJitsi();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [isFull, setIsFull] = useState(false);
  const [tool, setToolState] = useState<WbTool>(penPrefs.tool);
  const [color, setColorState] = useState(penPrefs.color);
  const dark = useIsDark();
  const ui = useSyncExternalStore(whiteboardStore.subscribe, whiteboardStore.getUiSnapshot);
  const hasStrokes = ui[0] === '1';
  const hasMine = ui[1] === '1';
  const isOwner =
    normalizeParticipantId(whiteBoardState?.startedBy || '') ===
    normalizeParticipantId(userID || '');

  useEffect(() => {
    if (userID) whiteboardStore.setSelf(normalizeParticipantId(userID));
  }, [userID]);

  useEffect(() => {
    const onChange = () => setIsFull(document.fullscreenElement === panelRef.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const setTool = (next: WbTool) => {
    penPrefs.tool = next;
    setToolState(next);
  };

  const pickColor = (next: string) => {
    penPrefs.color = next;
    setColorState(next);
    setTool('pen');
  };

  const undo = () => {
    const stroke = whiteboardStore.lastStrokeOf(whiteboardStore.selfId);
    if (!stroke) return;
    whiteboardStore.remove(stroke.id);
    sendWhiteboard({ type: WB_UNDO, id: stroke.id });
  };

  const clear = () => {
    whiteboardStore.reset();
    sendWhiteboard({ type: WB_CLEAR });
  };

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
        <div className="live-seg live-wb-seg" role="group" aria-label="Tool">
          <button
            type="button"
            className={tool === 'pen' ? 'active' : ''}
            aria-pressed={tool === 'pen'}
            aria-label="Pen"
            onClick={() => setTool('pen')}
          >
            <Pencil className="h-3.5 w-3.5" />
            <span className="live-md-up">Pen</span>
          </button>
          <button
            type="button"
            className={tool === 'eraser' ? 'active' : ''}
            aria-pressed={tool === 'eraser'}
            aria-label="Eraser"
            onClick={() => setTool('eraser')}
          >
            <Eraser className="h-3.5 w-3.5" />
            <span className="live-md-up">Eraser</span>
          </button>
        </div>
        <div className="live-wb-colors" role="group" aria-label="Colour">
          {WB_COLORS.map((option) => (
            <button
              key={option.value}
              type="button"
              className={`live-wb-dot${color === option.value ? ' active' : ''}`}
              style={{ '--c': inkFor(option.value, dark) } as CSSProperties}
              aria-label={option.label}
              aria-pressed={color === option.value}
              onClick={() => pickColor(option.value)}
            />
          ))}
        </div>
        <button
          type="button"
          className="live-pill"
          onClick={undo}
          disabled={!hasMine}
          aria-label="Undo"
          title="Undo your last stroke"
        >
          <Undo2 className="h-4 w-4" />
          <span className="live-md-up">Undo</span>
        </button>
        <button
          type="button"
          className="live-pill"
          onClick={clear}
          disabled={!hasStrokes}
          aria-label="Clear"
          title="Clear the board for everyone"
        >
          <Trash2 className="h-4 w-4" />
          <span className="live-md-up">Clear</span>
        </button>
        <span className="live-wb-who live-lg-up">
          <PenLine className="h-3.5 w-3.5" />
          {isOwner ? 'You started it' : `Started by ${whiteBoardState?.startedByName || 'someone'}`}
        </span>
        <button
          type="button"
          className="live-pill live-wb-push"
          onClick={toggleFull}
          aria-label={isFull ? 'Exit full screen' : 'Full screen'}
          title={isFull ? 'Exit full screen' : 'Full screen'}
        >
          {isFull ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          <span className="live-xl-up">{isFull ? 'Exit full screen' : 'Full screen'}</span>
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
        <Board tool={tool} color={color} dark={dark} />
      </div>
    </div>
  );
};

export default WhiteboardView;
