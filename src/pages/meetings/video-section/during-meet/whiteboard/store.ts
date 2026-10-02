/*
 * The meeting's whiteboard strokes. A module-level store (one board per
 * room code) so the drawing survives layout switches and the panel being
 * closed and reopened; useWhiteboardSync() fills it from the network and
 * resets it when the owner closes the board or the meeting ends.
 */
import {
  MAX_POINTS_PER_STROKE,
  MAX_STROKES,
  type WbEntry,
  type WbPoint,
  type WbStroke,
} from './protocol';

type Listener = () => void;

class WhiteboardStore {
  strokes: WbStroke[] = [];
  /* Bumped on every change. */
  version = 0;
  /* Bumped when strokes already drawn change (removed, reordered, edited
     after they finished), so the renderer drops its cached bitmap. */
  structure = 0;
  roomKey = '';
  selfId = '';
  /* Sends a payload to everyone (to = '') or one participant. Set by the
     sync hook while the conference is up. */
  send: ((payload: any, to?: string) => boolean) | null = null;

  private byId = new Map<string, WbStroke>();
  private listeners = new Set<Listener>();
  private uiSnapshot = '00';

  subscribe = (listener: Listener) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /* Coarse state for the toolbar: whether the board / my strokes are empty. */
  getUiSnapshot = () => this.uiSnapshot;

  private emit(structural: boolean) {
    this.version += 1;
    if (structural) this.structure += 1;
    const mine = this.lastStrokeOf(this.selfId) ? 1 : 0;
    this.uiSnapshot = `${this.strokes.length ? 1 : 0}${mine}`;
    this.listeners.forEach((listener) => listener());
  }

  setSelf(selfId: string) {
    if (selfId === this.selfId) return;
    this.selfId = selfId;
    this.emit(false);
  }

  bindRoom(roomKey: string) {
    if (roomKey === this.roomKey) return;
    this.roomKey = roomKey;
    this.reset();
  }

  reset() {
    if (!this.strokes.length && !this.byId.size) return;
    this.strokes = [];
    this.byId.clear();
    this.emit(true);
  }

  get(id: string) {
    return this.byId.get(id);
  }

  lastStrokeOf(by: string) {
    if (!by) return undefined;
    for (let i = this.strokes.length - 1; i >= 0; i -= 1) {
      if (this.strokes[i].by === by) return this.strokes[i];
    }
    return undefined;
  }

  /* Local drawing: a new stroke, its points, and its end. */
  addLocal(stroke: WbStroke) {
    if (this.strokes.length >= MAX_STROKES) this.dropOldest();
    this.strokes.push(stroke);
    this.byId.set(stroke.id, stroke);
    this.emit(false);
  }

  appendLocal(id: string, points: WbPoint[]) {
    const stroke = this.byId.get(id);
    if (!stroke || !points.length) return;
    const room = MAX_POINTS_PER_STROKE - stroke.points.length;
    if (room <= 0) return;
    stroke.points.push(...points.slice(0, room));
    this.emit(false);
  }

  finishLocal(id: string) {
    const stroke = this.byId.get(id);
    if (!stroke || stroke.done) return;
    stroke.done = true;
    this.emit(false);
  }

  remove(id: string) {
    const stroke = this.byId.get(id);
    if (!stroke) return false;
    this.byId.delete(id);
    this.strokes = this.strokes.filter((item) => item !== stroke);
    this.emit(true);
    return true;
  }

  /* Strokes of a participant who left can no longer finish. */
  finishAllBy(by: string) {
    let changed = false;
    this.strokes.forEach((stroke) => {
      if (stroke.by === by && !stroke.done) {
        stroke.done = true;
        changed = true;
      }
    });
    if (changed) this.emit(false);
  }

  /*
   * Applies an entry from the network: points[from..] of the stroke are
   * replaced by the entry's points. New strokes are appended, or inserted at
   * `insertAt` (used by a sync, so the existing board lands before strokes
   * drawn live while it was being fetched). Returns the stroke's index.
   */
  applyEntry(entry: WbEntry, insertAt?: number) {
    let structural = false;
    let stroke = this.byId.get(entry.id);
    if (!stroke) {
      if (this.strokes.length >= MAX_STROKES) this.dropOldest();
      stroke = {
        id: entry.id,
        by: entry.by,
        color: entry.color,
        size: entry.size,
        tool: entry.tool,
        points: entry.points.slice(0, MAX_POINTS_PER_STROKE),
        done: entry.done,
      };
      this.byId.set(stroke.id, stroke);
      if (insertAt !== undefined && insertAt < this.strokes.length) {
        this.strokes.splice(Math.max(0, insertAt), 0, stroke);
        structural = true;
      } else {
        this.strokes.push(stroke);
      }
    } else {
      const from = Math.min(entry.from, stroke.points.length);
      const next = stroke.points.slice(0, from).concat(entry.points);
      /* A late duplicate must not shorten a finished stroke. */
      if (stroke.done && next.length < stroke.points.length) {
        return this.strokes.indexOf(stroke);
      }
      if (stroke.done) structural = true;
      stroke.points = next.slice(0, MAX_POINTS_PER_STROKE);
      stroke.done = stroke.done || entry.done;
    }
    this.emit(structural);
    return this.strokes.indexOf(stroke);
  }

  private dropOldest() {
    const oldest = this.strokes.shift();
    if (oldest) this.byId.delete(oldest.id);
    this.structure += 1;
  }
}

export const whiteboardStore = new WhiteboardStore();
