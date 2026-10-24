import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MeasuringStrategy,
  PointerSensor,
  pointerWithin,
  useSensor,
  useSensors,
  type Announcements,
  type CollisionDetection,
  type DragMoveEvent,
  type DragStartEvent,
  type KeyboardCoordinateGetter,
  type Over,
  type UniqueIdentifier,
} from '@dnd-kit/core';
import { SortableContext, defaultAnimateLayoutChanges, useSortable, type AnimateLayoutChanges } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Ic } from '@/components/mcm/icons';
import { ITEM_BY_ID } from '../nav';
import { EmptyState } from '../kit/ui';
import { ChartFit } from '../kit/charts';
import { DASH_COLS, DASH_GAP, DASH_ROW, type Dashboard, type DashboardWidget } from '../shared/analytics-store';
import { RANGE_LABELS, WIDGET_BY_ID, useDashData, type WidgetDef } from './widgets';
import { clampPlace, limitsFor, placeOf, withPlace, type Place, type WidgetLimits } from './layout';
import type { Block } from './use-boards';
import './dash-edit.css';

/** What a board with no widgets says, shown and while being edited. */
const EMPTY_BOARD = 'This dashboard is empty until widgets are added.';

/**
 * A board's tiles on the 12-column grid, and, in edit mode, the editor:
 *
 * - Move: drag a tile by its header (or its grip). The other tiles make room
 *   as it passes, and a dashed space shows where it will land. With a
 *   keyboard, focus the grip, press Space, move with the arrow keys (left or
 *   up = one place earlier, right or down = one place later), Space to drop,
 *   Escape to put it back.
 * - Resize: drag the right edge, the bottom edge or the corner. The tile
 *   snaps to whole columns and rows as it goes and shows its size ("6 × 3").
 *   With a keyboard, focus the corner and use the arrow keys.
 *
 * The board is a flow layout: the order of the list is the position, so a
 * move is a change of order and a resize a change of w / h (see layout.ts).
 * Nothing is saved here; the page saves the draft on Done and drops it on
 * Cancel. In a narrow window (under 900px) tiles stack one per row and
 * resizing is off.
 */

type Edge = 'e' | 's' | 'se';

interface Entry {
  key: string;
  widget: DashboardWidget;
  def: WidgetDef;
  lim: WidgetLimits;
  place: Place;
}

const NARROW = '(max-width: 899px)';
const REDUCED = '(prefers-reduced-motion: reduce)';

const useMedia = (query: string) => {
  const read = () => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(query).matches : false);
  const [on, setOn] = useState(read);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(query);
    const change = () => setOn(mq.matches);
    change();
    mq.addEventListener?.('change', change);
    return () => mq.removeEventListener?.('change', change);
  }, [query]);
  return on;
};

/** Width of the grid, kept current. */
const useGridWidth = () => {
  const [node, setNode] = useState<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!node) return;
    const read = () => setWidth(node.clientWidth);
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(read);
    ro.observe(node);
    return () => ro.disconnect();
  }, [node]);
  return { ref: setNode, width };
};

/* Keys for the sortable list: the widget id, with a count for a repeat. */
const keysOf = (widgets: DashboardWidget[]) => {
  const seen = new Map<string, number>();
  return widgets.map((x) => {
    const n = (seen.get(x.id) || 0) + 1;
    seen.set(x.id, n);
    return n === 1 ? x.id : `${x.id}~${n}`;
  });
};

const sizeText = (p: Place) => `${p.w} × ${p.h}`;
const sizeWords = (p: Place) => `${p.w} ${p.w === 1 ? 'column' : 'columns'} wide, ${p.h} ${p.h === 1 ? 'row' : 'rows'} tall`;

/* Moving tiles slide to their new place; the dragged one's space follows. */
const animateLayoutChanges: AnimateLayoutChanges = (args) => defaultAnimateLayoutChanges({ ...args, wasDragging: true });

const Grip = () => (
  <svg viewBox="0 0 12 16" width="10" height="14" aria-hidden="true" focusable="false">
    {[3, 8, 13].map((y) => (
      <g key={y}>
        <circle cx="3" cy={y} r="1.4" />
        <circle cx="9" cy={y} r="1.4" />
      </g>
    ))}
  </svg>
);

const CornerMark = () => (
  <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true" focusable="false">
    <path d="M11 4 L4 11 M11 8 L8 11" />
  </svg>
);

export const Board = ({
  dash,
  editing,
  sectionLabel,
  blockOf,
  onChange,
  onAdd,
}: {
  dash: Dashboard;
  editing: boolean;
  sectionLabel: string;
  blockOf: (w: WidgetDef) => Block;
  /** The board's widgets after a move, a resize or a removal (edit mode only). */
  onChange: (widgets: DashboardWidget[]) => void;
  onAdd: () => void;
}) => {
  /* Only the widgets this person may see are fetched for. */
  const open = useMemo(
    () => new Set(dash.widgets.filter((x) => WIDGET_BY_ID[x.id] && !blockOf(WIDGET_BY_ID[x.id])).map((x) => x.id)),
    [dash.widgets.map((x) => x.id).join(',')],
  );
  const data = useDashData(dash.range, (id) => open.has(id));

  const grid = useGridWidth();
  const narrow = useMedia(NARROW);
  const reduced = useMedia(REDUCED);
  const stack = narrow;
  const pitchX = (grid.width + DASH_GAP) / DASH_COLS;

  const keys = keysOf(dash.widgets);
  const entries: Entry[] = [];
  dash.widgets.forEach((widget, i) => {
    const def = WIDGET_BY_ID[widget.id];
    if (!def) return;
    entries.push({ key: keys[i], widget, def, lim: limitsFor(def), place: placeOf(widget, def) });
  });
  const shownKeys = entries.map((e) => e.key);

  /* Latest values for handlers that outlive a render (sensors, window listeners). */
  const live = useRef({ widgets: dash.widgets, keys, entries, shownKeys, width: grid.width, pitchX, onChange });
  live.current = { widgets: dash.widgets, keys, entries, shownKeys, width: grid.width, pitchX, onChange };

  const [message, setMessage] = useState('');
  const say = useCallback((text: string) => setMessage((prev) => (prev === text ? `${text} ` : text)), []);

  /* ---------- order ---------- */

  const apply = (nextKeys: string[]) => {
    const { widgets, keys: had } = live.current;
    const byKey = new Map(had.map((k, i) => [k, widgets[i]]));
    const next = nextKeys.map((k) => byKey.get(k)).filter((x): x is DashboardWidget => Boolean(x));
    live.current.keys = nextKeys;
    live.current.widgets = next;
    live.current.onChange(next);
  };

  /** Puts the active tile just before or just after another; true when the order changed. */
  const moveBeside = (activeKey: string, overKey: string, after: boolean) => {
    const order = live.current.keys;
    const rest = order.filter((k) => k !== activeKey);
    let j = rest.indexOf(overKey);
    if (j < 0) return false;
    if (after) j += 1;
    const next = [...rest];
    next.splice(j, 0, activeKey);
    if (next.every((k, i) => k === order[i])) return false;
    apply(next);
    return true;
  };

  const nameOf = (key: UniqueIdentifier) => live.current.entries.find((e) => e.key === key)?.def.name || 'Widget';
  const positionOf = (key: UniqueIdentifier) => {
    const shown = live.current.keys.filter((k) => live.current.shownKeys.includes(k));
    return { at: shown.indexOf(String(key)) + 1, of: shown.length, shown };
  };

  /* ---------- drag to move ---------- */

  const [activeKey, setActiveKey] = useState<string | null>(null);
  const snapshot = useRef<DashboardWidget[] | null>(null);
  const pointer = useRef<{ x: number; y: number } | null>(null);

  const collision: CollisionDetection = (args) => {
    pointer.current = args.pointerCoordinates;
    /* The keyboard moves tiles by place (below), not by what is under a pointer. */
    if (!args.pointerCoordinates) return [];
    return pointerWithin(args);
  };

  /* Over another tile: before it when the pointer is in its first half
     (left half, or top half for a tile as wide as the board), after it in the
     second. The dragged tile's own space then lies under the pointer, so the
     order holds still until the pointer moves on. */
  const followPointer = (activeId: UniqueIdentifier, over: Over | null) => {
    const p = pointer.current;
    if (!p || !over || over.id === activeId) return;
    const r = over.rect;
    const wide = r.width > live.current.width * 0.7;
    const after = wide ? p.y > r.top + r.height / 2 : p.x > r.left + r.width / 2;
    moveBeside(String(activeId), String(over.id), after);
  };

  const keyboardCoordinates: KeyboardCoordinateGetter = (event, { context: { active, droppableRects } }) => {
    const dir = event.code === 'ArrowLeft' || event.code === 'ArrowUp' ? -1 : event.code === 'ArrowRight' || event.code === 'ArrowDown' ? 1 : 0;
    if (!dir) return undefined;
    event.preventDefault();
    if (!active) return undefined;
    const { at, of, shown } = positionOf(active.id);
    const target = shown[at - 1 + dir];
    if (!target) {
      say(`${nameOf(active.id)} is already ${dir < 0 ? 'first' : 'last'}, at position ${at} of ${of}.`);
      return undefined;
    }
    const rect = droppableRects.get(target);
    moveBeside(String(active.id), target, dir > 0);
    say(`${nameOf(active.id)} moved to position ${at + dir} of ${of}.`);
    return rect ? { x: rect.left, y: rect.top } : undefined;
  };

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: keyboardCoordinates }),
  );

  const announcements: Announcements = {
    onDragStart: ({ active }) => {
      const { at, of } = positionOf(active.id);
      return `Picked up ${nameOf(active.id)}, at position ${at} of ${of}. Use the arrow keys to move it, Space to drop it, Escape to cancel.`;
    },
    onDragOver: () => undefined,
    onDragMove: () => undefined,
    onDragEnd: ({ active }) => {
      const { at, of } = positionOf(active.id);
      return `Dropped ${nameOf(active.id)} at position ${at} of ${of}.`;
    },
    onDragCancel: ({ active }) => `Move cancelled. ${nameOf(active.id)} is back where it was.`,
  };

  const onDragStart = (e: DragStartEvent) => {
    snapshot.current = live.current.widgets;
    setActiveKey(String(e.active.id));
  };
  const onDragMove = (e: DragMoveEvent) => followPointer(e.active.id, e.over);
  const onDragEnd = () => {
    snapshot.current = null;
    pointer.current = null;
    setActiveKey(null);
  };
  const onDragCancel = () => {
    if (snapshot.current) {
      const back = snapshot.current;
      live.current.keys = keysOf(back);
      live.current.widgets = back;
      live.current.onChange(back);
    }
    onDragEnd();
  };

  /* ---------- resize ---------- */

  const [resizing, setResizing] = useState<{ key: string; edge: Edge } | null>(null);
  const [cornerFocus, setCornerFocus] = useState<string | null>(null);

  const setPlace = (key: string, place: Place) => {
    const { widgets, keys: had } = live.current;
    const next = widgets.map((x, i) => (had[i] === key ? withPlace(x, place) : x));
    live.current.widgets = next;
    live.current.onChange(next);
  };

  const beginResize = (entry: Entry, edge: Edge, e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const start = entry.place;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const pitchY = DASH_ROW + DASH_GAP;
    let last = start;
    setResizing({ key: entry.key, edge });
    document.documentElement.classList.add(`ab-dx-sizing-${edge}`);
    const move = (ev: PointerEvent) => {
      const px = live.current.pitchX || 1;
      const next = clampPlace(
        {
          w: edge === 's' ? start.w : start.w + (ev.clientX - x0) / px,
          h: edge === 'e' ? start.h : start.h + (ev.clientY - y0) / pitchY,
        },
        entry.lim,
      );
      if (next.w === last.w && next.h === last.h) return;
      last = next;
      setPlace(entry.key, next);
    };
    const stop = (cancel: boolean) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      window.removeEventListener('keydown', key, true);
      document.documentElement.classList.remove(`ab-dx-sizing-${edge}`);
      if (cancel) setPlace(entry.key, start);
      setResizing(null);
      const final = cancel ? start : last;
      say(cancel ? `Resize cancelled. ${entry.def.name} is ${sizeWords(start)}.` : `${entry.def.name} is now ${sizeWords(final)}.`);
    };
    const up = () => stop(false);
    const key = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      ev.preventDefault();
      ev.stopPropagation();
      stop(true);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    window.addEventListener('keydown', key, true);
  };

  const resizeByKey = (entry: Entry, e: ReactKeyboardEvent) => {
    const dw = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    const dh = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (!dw && !dh) return;
    e.preventDefault();
    const next = clampPlace({ w: entry.place.w + dw, h: entry.place.h + dh }, entry.lim);
    if (next.w === entry.place.w && next.h === entry.place.h) {
      const limit = dw < 0 ? 'narrowest' : dw > 0 ? 'widest' : dh < 0 ? 'shortest' : 'tallest';
      say(`${entry.def.name} is already at its ${limit}: ${sizeWords(entry.place)}.`);
      return;
    }
    setPlace(entry.key, next);
    say(`${entry.def.name}: ${sizeWords(next)}.`);
  };

  const remove = (key: string) => {
    const { widgets, keys: had } = live.current;
    const gone = live.current.entries.find((x) => x.key === key);
    const next = widgets.filter((_, i) => had[i] !== key);
    live.current.widgets = next;
    live.current.onChange(next);
    if (gone) say(`${gone.def.name} removed. Choose Cancel to keep it.`);
  };

  /* ---------- layout ---------- */

  /* A narrow window widens a tile whose content would not fit; the saved width stays as it is. */
  const spanOf = (entry: Entry) => {
    if (stack) return DASH_COLS;
    if (!grid.width) return entry.place.w;
    const floor = Math.ceil((entry.lim.minPx + DASH_GAP) / pitchX);
    return Math.min(DASH_COLS, Math.max(entry.place.w, floor));
  };

  const tileFor = (entry: Entry, overlay = false, head?: { grip: ReactNode; props: Record<string, unknown>; tools: ReactNode }) => {
    const block = blockOf(entry.def);
    return (
      <TileFrame
        entry={entry}
        head={head}
        block={block}
        chipText={chipOf(entry.def, data, dash.range)}
        live={(entry.def.chipFor ? entry.def.chipFor(data) : entry.def.chip) === 'live'}
        editing={editing}
        overlay={overlay}
      >
        {block ? null : entry.def.render(data)}
      </TileFrame>
    );
  };

  const active = activeKey ? entries.find((e) => e.key === activeKey) : undefined;

  if (!entries.length && !editing)
    return (
      <EmptyState title={EMPTY_BOARD} icon="grid">
        Choose Edit, then Add widget.
      </EmptyState>
    );

  const gridStyle = { '--ab-dx-row': `${DASH_ROW}px`, '--ab-dx-gap': `${DASH_GAP}px` } as CSSProperties;
  const busy = Boolean(activeKey || resizing);

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collision}
      measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
      accessibility={{
        announcements,
        screenReaderInstructions: {
          draggable: 'To move this widget, press Space. Use the arrow keys to move it one place earlier or later, Space to drop it, or Escape to cancel.',
        },
      }}
      onDragStart={onDragStart}
      onDragMove={onDragMove}
      onDragOver={onDragMove}
      onDragEnd={onDragEnd}
      onDragCancel={onDragCancel}
    >
      {/* Editing a board with nothing on it yet: the same words, above the Add tile. */}
      {editing && !entries.length ? (
        <p className="ab-small ab-muted ab-dx-empty" role="status">
          {EMPTY_BOARD} Choose Add {sectionLabel} widget.
        </p>
      ) : null}
      <SortableContext items={shownKeys} strategy={() => null} disabled={!editing}>
        <div
          ref={grid.ref}
          className={`ab-d-grid ab-dx-grid ${editing ? 'editing' : ''} ${stack ? 'stack' : ''} ${busy ? 'busy' : ''} ${reduced ? 'still' : ''}`}
          style={gridStyle}
          data-layout={stack ? 'stack' : 'grid'}
        >
          {editing && busy && !stack ? (
            <div className="ab-dx-guides" aria-hidden="true">
              {Array.from({ length: DASH_COLS }, (_, i) => <span key={i} />)}
            </div>
          ) : null}
          {entries.map((entry) => (
            <Tile
              key={entry.key}
              entry={entry}
              span={spanOf(entry)}
              editing={editing}
              stack={stack}
              reduced={reduced}
              resizing={resizing?.key === entry.key ? resizing.edge : null}
              showSize={resizing?.key === entry.key || cornerFocus === entry.key}
              onResizeStart={(edge, e) => beginResize(entry, edge, e)}
              onResizeKey={(e) => resizeByKey(entry, e)}
              onCornerFocus={(on) => setCornerFocus(on ? entry.key : null)}
              onRemove={() => remove(entry.key)}
              locked={Boolean(blockOf(entry.def))}
              render={(head) => tileFor(entry, false, head)}
            />
          ))}
          {editing ? (
            <button
              type="button"
              className="ab-d-w s-s ab-d-add"
              style={{ gridColumn: `span ${stack ? DASH_COLS : 3}`, gridRow: 'span 3' }}
              onClick={onAdd}
            >
              <Ic n="plus" size={18} />
              <span>Add {sectionLabel} widget</span>
            </button>
          ) : null}
        </div>
      </SortableContext>
      <DragOverlay dropAnimation={reduced ? null : { duration: 180, easing: 'cubic-bezier(.2,0,0,1)' }}>
        {active ? (
          <article className={`ab-d-w ab-dx-tile ab-dx-overlay s-${active.def.size} ${blockOf(active.def) ? 'locked' : ''}`} aria-hidden="true">
            {tileFor(active, true)}
          </article>
        ) : null}
      </DragOverlay>
      {editing ? (
        <span id="ab-dx-resize-help" className="ab-vh">
          Left and right arrows change the width by one column, up and down arrows the height by one row.
        </span>
      ) : null}
      <div className="ab-vh" role="status" aria-live="polite" aria-atomic="true" data-testid="dash-edit-status">
        {message}
      </div>
    </DndContext>
  );
};

const chipOf = (def: WidgetDef, data: ReturnType<typeof useDashData>, range: Dashboard['range']) => {
  const kind = def.chipFor ? def.chipFor(data) : def.chip;
  return kind === 'live' ? 'Live' : kind === 'today' ? 'Today' : RANGE_LABELS[range];
};

/* A tile's header and body: the same markup in the grid and under the pointer. */
const TileFrame = ({
  entry,
  block,
  chipText,
  live,
  editing,
  overlay,
  head,
  children,
}: {
  entry: Entry;
  block: Block;
  chipText: string;
  live: boolean;
  editing: boolean;
  overlay: boolean;
  /** The grip, the header's drag listeners and the remove button, for a tile in the grid. */
  head?: { grip: ReactNode; props: Record<string, unknown>; tools: ReactNode };
  children: ReactNode;
}) => {
  const page = ITEM_BY_ID[entry.def.item];
  return (
    <>
      <header className={editing ? 'ab-dx-head' : undefined} {...(head?.props || {})}>
        {editing ? head?.grip ?? <span className="ab-dx-grip" aria-hidden="true"><Grip /></span> : null}
        <span className="ab-d-wt">{entry.def.name}</span>
        {block ? null : (
          <span className={`ab-d-chip ${live ? 'live' : ''}`}>
            {live ? <i /> : null}
            {chipText}
          </span>
        )}
        {!editing && !overlay && !block && page ? (
          <Link to={page.path} className="ab-d-open" aria-label={`Open ${page.label}`} title={`Open ${page.label}`}>
            <Ic n="chev" size={12} />
          </Link>
        ) : null}
        {editing ? head?.tools : null}
      </header>
      <div className="ab-d-wb">
        {block ? (
          <div className="ab-d-lock">
            <Ic n="shield" size={16} />
            <div>
              <b>{block.title}</b>
              <span>{block.why}</span>
            </div>
          </div>
        ) : (
          <ChartFit.Provider value>{children}</ChartFit.Provider>
        )}
      </div>
    </>
  );
};

const Tile = ({
  entry,
  span,
  locked,
  editing,
  stack,
  reduced,
  resizing,
  showSize,
  onResizeStart,
  onResizeKey,
  onCornerFocus,
  onRemove,
  render,
}: {
  entry: Entry;
  span: number;
  locked: boolean;
  editing: boolean;
  stack: boolean;
  reduced: boolean;
  resizing: Edge | null;
  showSize: boolean;
  onResizeStart: (edge: Edge, e: ReactPointerEvent) => void;
  onResizeKey: (e: ReactKeyboardEvent) => void;
  onCornerFocus: (on: boolean) => void;
  onRemove: () => void;
  render: (head?: { grip: ReactNode; props: Record<string, unknown>; tools: ReactNode }) => ReactNode;
}) => {
  const { def, place } = entry;
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: entry.key,
    disabled: !editing,
    animateLayoutChanges,
    transition: reduced ? null : { duration: 200, easing: 'cubic-bezier(.2,0,0,1)' },
    attributes: { roleDescription: 'movable widget' },
  });
  const style: CSSProperties = {
    gridColumn: `span ${span}`,
    gridRow: `span ${place.h}`,
    transform: CSS.Translate.toString(transform),
    transition: transition || undefined,
  };
  const canResize = editing && !stack;
  const head = editing
    ? {
        props: { ...listeners },
        grip: (
          <button
            type="button"
            ref={setActivatorNodeRef}
            className="ab-dx-grip"
            {...attributes}
            aria-label={`Move ${def.name}`}
            title="Drag to move, or press Space and use the arrow keys"
          >
            <Grip />
          </button>
        ),
        tools: (
          <button
            type="button"
            className="ab-dx-rm"
            aria-label={`Remove ${def.name}`}
            title={`Remove ${def.name}`}
            onPointerDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
            onClick={onRemove}
          >
            <Ic n="trash" size={13} />
          </button>
        ),
      }
    : undefined;
  return (
    <article
      ref={setNodeRef}
      className={[
        'ab-d-w ab-dx-tile',
        `s-${def.size}`,
        locked ? 'locked' : '',
        editing ? 'editing' : '',
        isDragging ? 'is-placeholder' : '',
        resizing ? `is-sizing sizing-${resizing}` : '',
      ].join(' ')}
      style={style}
      data-widget={def.id}
      data-w={place.w}
      data-h={place.h}
    >
      {render(head)}
      {canResize ? (
        <>
          <span className="ab-dx-edge e" aria-hidden="true" onPointerDown={(e) => onResizeStart('e', e)} />
          <span className="ab-dx-edge s" aria-hidden="true" onPointerDown={(e) => onResizeStart('s', e)} />
          <button
            type="button"
            className="ab-dx-corner"
            aria-label={`Resize ${def.name}`}
            aria-describedby="ab-dx-resize-help"
            aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown"
            title="Drag to resize, or use the arrow keys"
            data-size={sizeText(place)}
            onPointerDown={(e) => onResizeStart('se', e)}
            onKeyDown={onResizeKey}
            onFocus={() => onCornerFocus(true)}
            onBlur={() => onCornerFocus(false)}
          >
            <CornerMark />
          </button>
        </>
      ) : null}
      {canResize && showSize ? (
        <span className="ab-dx-size" aria-hidden="true" data-testid="dash-size">
          {sizeText(place)}
        </span>
      ) : null}
    </article>
  );
};
