/*
 * Whiteboard wire protocol. Messages travel over lib-jitsi-meet endpoint
 * messages (the bridge data channel), falling back to XMPP json-messages when
 * the bridge channel is not open yet. Both arrive as ENDPOINT_MESSAGE_RECEIVED.
 * Every type starts with "WB_" so the room context's own switch ignores them.
 *
 *   WB_STROKE    { stroke: {id, by, color, size, tool, points}, from, done }
 *                points replace the stroke's points from index `from` on;
 *                in-progress chunks are sent every SEND_INTERVAL_MS and the
 *                finished stroke is sent once more with done = true.
 *   WB_UNDO      { id }            the sender removed one of its own strokes
 *   WB_CLEAR     {}                the board was cleared for everyone
 *   WB_SYNC_REQ  { reqId, any }    a late opener asks for the board; the owner
 *                                  answers, and with any = true everyone who
 *                                  has strokes answers too
 *   WB_SYNC      { reqId, part, total, entries } the answer, sent to the
 *                                  requester only, in chunks under the
 *                                  endpoint-message size limit
 */

export type WbPoint = [number, number];
export type WbTool = 'pen' | 'eraser';

export interface WbStroke {
  id: string;
  by: string;
  color: string;
  size: number;
  tool: WbTool;
  points: WbPoint[];
  done: boolean;
}

/* A stroke, or a slice of one, as it travels on the wire. */
export interface WbEntry {
  id: string;
  by: string;
  color: string;
  size: number;
  tool: WbTool;
  points: WbPoint[];
  from: number;
  done: boolean;
}

export const WB_STROKE = 'WB_STROKE';
export const WB_UNDO = 'WB_UNDO';
export const WB_CLEAR = 'WB_CLEAR';
export const WB_SYNC_REQ = 'WB_SYNC_REQ';
export const WB_SYNC = 'WB_SYNC';

export const SEND_INTERVAL_MS = 80;
/* Endpoint messages are capped by the bridge; stay well under it. */
export const MAX_MESSAGE_CHARS = 40_000;
export const MAX_POINTS_PER_STROKE = 20_000;
export const MAX_STROKES = 5_000;

export const PEN_SIZE = 3;
export const ERASER_SIZE = 22;

/* The pens are chosen for the dark board; on the light board the same pens
   are drawn in darker shades. Strokes keep the dark-board colour, so a theme
   switch just redraws them. */
export const WB_COLORS: Array<{ value: string; label: string; light: string }> = [
  { value: '#ffffff', label: 'White', light: '#0f172a' },
  { value: '#60a5fa', label: 'Blue', light: '#2563eb' },
  { value: '#4ade80', label: 'Green', light: '#16a34a' },
  { value: '#fbbf24', label: 'Amber', light: '#d97706' },
  { value: '#f87171', label: 'Red', light: '#dc2626' },
];

const LIGHT_INK = new Map(WB_COLORS.map((c) => [c.value, c.light]));

export const inkFor = (color: string, dark: boolean) =>
  dark ? color : LIGHT_INK.get(color) || color;

export const isWbMessage = (payload: any) =>
  Boolean(payload && typeof payload === 'object' && typeof payload.type === 'string') &&
  payload.type.startsWith('WB_');

const round = (n: number) => Math.round(n * 10000) / 10000;
const clampCoord = (n: number) => Math.min(1.25, Math.max(-0.25, n));

export const roundPoint = (x: number, y: number): WbPoint => [round(x), round(y)];

const sanitizePoints = (value: any): WbPoint[] | null => {
  if (!Array.isArray(value)) return null;
  const out: WbPoint[] = [];
  for (const p of value.slice(0, MAX_POINTS_PER_STROKE)) {
    if (!Array.isArray(p)) continue;
    const x = Number(p[0]);
    const y = Number(p[1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    out.push([clampCoord(x), clampCoord(y)]);
  }
  return out;
};

/* Validates an entry from another participant; `by` is always the sender. */
export const sanitizeEntry = (value: any, sender: string): WbEntry | null => {
  if (!value || typeof value !== 'object') return null;
  const id = typeof value.id === 'string' ? value.id.slice(0, 80) : '';
  if (!id) return null;
  const tool: WbTool = value.tool === 'eraser' ? 'eraser' : 'pen';
  const color =
    typeof value.color === 'string' && /^#[0-9a-f]{6}$/i.test(value.color)
      ? value.color.toLowerCase()
      : '#ffffff';
  const sizeNumber = Number(value.size);
  const size = Number.isFinite(sizeNumber)
    ? Math.min(64, Math.max(1, sizeNumber))
    : tool === 'eraser'
      ? ERASER_SIZE
      : PEN_SIZE;
  const points = sanitizePoints(value.points);
  if (!points) return null;
  const fromNumber = Number(value.from);
  const from = Number.isFinite(fromNumber) ? Math.max(0, Math.floor(fromNumber)) : 0;
  const by = sender || (typeof value.by === 'string' ? value.by : '');
  return { id, by, color, size, tool, points, from, done: Boolean(value.done) };
};

const entryOf = (stroke: WbStroke, from: number, points: WbPoint[], done: boolean): WbEntry => ({
  id: stroke.id,
  by: stroke.by,
  color: stroke.color,
  size: stroke.size,
  tool: stroke.tool,
  points,
  from,
  done,
});

/* The WB_STROKE payload for points[from..] of a stroke. */
export const strokeMessage = (stroke: WbStroke, from: number, done: boolean) => ({
  type: WB_STROKE,
  stroke: {
    id: stroke.id,
    by: stroke.by,
    color: stroke.color,
    size: stroke.size,
    tool: stroke.tool,
    points: stroke.points.slice(from),
  },
  from,
  done,
});

/* Approximate JSON size of n points ("[0.1234,0.5678],"). */
const POINT_CHARS = 18;
const ENTRY_OVERHEAD = 160;

/*
 * Splits the board into WB_SYNC payloads that each stay under
 * MAX_MESSAGE_CHARS. A stroke too large for one message is cut into slices
 * that use the same `from` semantics as live strokes.
 */
export const buildSyncMessages = (strokes: WbStroke[], reqId: string) => {
  const budget = MAX_MESSAGE_CHARS - 200;
  const maxPointsPerSlice = Math.floor((budget - ENTRY_OVERHEAD) / POINT_CHARS);
  const chunks: WbEntry[][] = [];
  let current: WbEntry[] = [];
  let used = 0;

  const push = (entry: WbEntry) => {
    const cost = ENTRY_OVERHEAD + entry.points.length * POINT_CHARS;
    if (current.length && used + cost > budget) {
      chunks.push(current);
      current = [];
      used = 0;
    }
    current.push(entry);
    used += cost;
  };

  for (const stroke of strokes) {
    if (!stroke.points.length) continue;
    for (let from = 0; from < stroke.points.length; from += maxPointsPerSlice) {
      const slice = stroke.points.slice(from, from + maxPointsPerSlice);
      const last = from + maxPointsPerSlice >= stroke.points.length;
      push(entryOf(stroke, from, slice, last ? stroke.done : false));
    }
  }
  if (current.length || !chunks.length) chunks.push(current);

  return chunks.map((entries, part) => ({
    type: WB_SYNC,
    reqId,
    part,
    total: chunks.length,
    entries,
  }));
};

export const newId = (prefix: string) =>
  `${prefix || 'me'}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
