/*
 * The drawing surface. Strokes live in whiteboardStore with points
 * normalised to 0..1, so the canvas can be any size: it follows its
 * container (at devicePixelRatio) and redraws from the store on resize and on
 * every change, batched to one frame. Finished leading strokes are kept in a
 * cached bitmap so a long session does not redraw everything per frame.
 */
import { useCallback, useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import {
  ERASER_SIZE,
  MAX_MESSAGE_CHARS,
  PEN_SIZE,
  SEND_INTERVAL_MS,
  inkFor,
  newId,
  roundPoint,
  strokeMessage,
  type WbPoint,
  type WbStroke,
  type WbTool,
} from './protocol';
import { whiteboardStore } from './store';

/* Below this distance (CSS px) a pointer sample adds nothing to the line. */
const MIN_STEP_PX = 0.6;

const drawStroke = (
  ctx: CanvasRenderingContext2D,
  stroke: WbStroke,
  width: number,
  height: number,
  scale: number,
  dark: boolean,
) => {
  const pts = stroke.points;
  if (!pts.length) return;
  const eraser = stroke.tool === 'eraser';
  const ink = eraser ? '#000' : inkFor(stroke.color, dark);
  const lineWidth = stroke.size * scale;
  ctx.globalCompositeOperation = eraser ? 'destination-out' : 'source-over';
  ctx.strokeStyle = ink;
  ctx.fillStyle = ink;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const x = (p: WbPoint) => p[0] * width;
  const y = (p: WbPoint) => p[1] * height;

  if (pts.length === 1) {
    ctx.beginPath();
    ctx.arc(x(pts[0]), y(pts[0]), lineWidth / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  /* Quadratic curves through the midpoints keep lines smooth. */
  ctx.beginPath();
  ctx.moveTo(x(pts[0]), y(pts[0]));
  for (let i = 1; i < pts.length - 1; i += 1) {
    const midX = (x(pts[i]) + x(pts[i + 1])) / 2;
    const midY = (y(pts[i]) + y(pts[i + 1])) / 2;
    ctx.quadraticCurveTo(x(pts[i]), y(pts[i]), midX, midY);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(x(last), y(last));
  ctx.stroke();
};

type Drawing = { id: string; pointerId: number; sent: number; timer: number };

const Board = ({ tool, color, dark }: { tool: WbTool; color: string; dark: boolean }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const frameRef = useRef(0);
  const darkRef = useRef(dark);
  const drawingRef = useRef<Drawing | null>(null);
  const cacheRef = useRef({
    canvas: null as HTMLCanvasElement | null,
    count: 0,
    structure: -1,
    dark: dark,
  });

  const render = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const width = canvas.width;
    const height = canvas.height;
    if (!width || !height) return;
    const scale = width / (canvas.clientWidth || width);
    const isDark = darkRef.current;
    const strokes = whiteboardStore.strokes;

    let prefix = 0;
    while (prefix < strokes.length && strokes[prefix].done) prefix += 1;

    const cache = cacheRef.current;
    if (!cache.canvas) cache.canvas = document.createElement('canvas');
    const cacheCtx = cache.canvas.getContext('2d');
    if (!cacheCtx) return;
    if (
      cache.canvas.width !== width ||
      cache.canvas.height !== height ||
      cache.structure !== whiteboardStore.structure ||
      cache.dark !== isDark ||
      cache.count > prefix
    ) {
      cache.canvas.width = width;
      cache.canvas.height = height;
      cacheCtx.clearRect(0, 0, width, height);
      cache.count = 0;
      cache.structure = whiteboardStore.structure;
      cache.dark = isDark;
    }
    for (let i = cache.count; i < prefix; i += 1) {
      drawStroke(cacheCtx, strokes[i], width, height, scale, isDark);
    }
    cache.count = prefix;

    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(cache.canvas, 0, 0);
    for (let i = prefix; i < strokes.length; i += 1) {
      drawStroke(ctx, strokes[i], width, height, scale, isDark);
    }
  }, []);

  const schedule = useCallback(() => {
    if (frameRef.current) return;
    frameRef.current = window.requestAnimationFrame(() => {
      frameRef.current = 0;
      render();
    });
  }, [render]);

  useEffect(() => whiteboardStore.subscribe(schedule), [schedule]);

  useEffect(() => {
    darkRef.current = dark;
    schedule();
  }, [dark, schedule]);

  /* Follow the container, at device resolution. */
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const dpr = window.devicePixelRatio || 1;
      const width = Math.round(rect.width * dpr);
      const height = Math.round(rect.height * dpr);
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      render();
    };
    resize();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    observer?.observe(canvas);
    window.addEventListener('resize', resize);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', resize);
      if (frameRef.current) window.cancelAnimationFrame(frameRef.current);
      frameRef.current = 0;
    };
  }, [render]);

  /* Sends what is new since the last send; the final send carries the whole
     stroke when it fits in one message. */
  const flush = useCallback((final: boolean) => {
    const drawing = drawingRef.current;
    if (!drawing) return;
    const stroke = whiteboardStore.get(drawing.id);
    if (!stroke) return;
    const length = stroke.points.length;
    if (final) {
      const whole = strokeMessage(stroke, 0, true);
      const payload =
        JSON.stringify(whole).length <= MAX_MESSAGE_CHARS
          ? whole
          : strokeMessage(stroke, drawing.sent, true);
      whiteboardStore.send?.(payload);
    } else if (length > drawing.sent) {
      whiteboardStore.send?.(strokeMessage(stroke, drawing.sent, false));
    }
    drawing.sent = length;
  }, []);

  const endStroke = useCallback(() => {
    const drawing = drawingRef.current;
    if (!drawing) return;
    window.clearInterval(drawing.timer);
    if (whiteboardStore.get(drawing.id)) {
      whiteboardStore.finishLocal(drawing.id);
      flush(true);
    }
    drawingRef.current = null;
  }, [flush]);

  useEffect(() => () => endStroke(), [endStroke]);

  const pointOf = (event: { clientX: number; clientY: number }, rect: DOMRect): WbPoint =>
    roundPoint((event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height);

  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (drawingRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    event.preventDefault();
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      // Capture is a nicety (strokes that leave the canvas); drawing works without it.
    }
    const me = whiteboardStore.selfId;
    const stroke: WbStroke = {
      id: newId(me),
      by: me,
      color,
      size: tool === 'eraser' ? ERASER_SIZE : PEN_SIZE,
      tool,
      points: [pointOf(event, rect)],
      done: false,
    };
    whiteboardStore.addLocal(stroke);
    drawingRef.current = {
      id: stroke.id,
      pointerId: event.pointerId,
      sent: 0,
      timer: window.setInterval(() => flush(false), SEND_INTERVAL_MS),
    };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const drawing = drawingRef.current;
    if (!drawing || event.pointerId !== drawing.pointerId) return;
    const canvas = canvasRef.current;
    const stroke = whiteboardStore.get(drawing.id);
    if (!canvas || !stroke) {
      /* Cleared or undone by someone else mid-stroke. */
      window.clearInterval(drawing.timer);
      drawingRef.current = null;
      return;
    }
    const rect = canvas.getBoundingClientRect();
    const native = event.nativeEvent;
    const samples =
      typeof native.getCoalescedEvents === 'function' ? native.getCoalescedEvents() : [];
    const list = samples.length ? samples : [native];
    let last = stroke.points[stroke.points.length - 1];
    const added: WbPoint[] = [];
    list.forEach((sample) => {
      const point = pointOf(sample, rect);
      const dx = (point[0] - last[0]) * rect.width;
      const dy = (point[1] - last[1]) * rect.height;
      if (dx * dx + dy * dy < MIN_STEP_PX * MIN_STEP_PX) return;
      added.push(point);
      last = point;
    });
    whiteboardStore.appendLocal(drawing.id, added);
  };

  const onPointerEnd = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const drawing = drawingRef.current;
    if (!drawing || event.pointerId !== drawing.pointerId) return;
    endStroke();
  };

  return (
    <canvas
      ref={canvasRef}
      className={`live-wb-canvas${tool === 'eraser' ? ' is-eraser' : ''}`}
      aria-label="Shared whiteboard canvas"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onLostPointerCapture={onPointerEnd}
    />
  );
};

export default Board;
