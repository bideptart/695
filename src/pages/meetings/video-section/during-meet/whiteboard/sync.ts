/*
 * Whiteboard networking on a lib-jitsi-meet conference, without React (the
 * hook in use-whiteboard-sync.ts wires it to the room state). See
 * protocol.ts for the messages.
 */
import { normalizeParticipantId } from '../room-utils';
import {
  WB_CLEAR,
  WB_STROKE,
  WB_SYNC,
  WB_SYNC_REQ,
  WB_UNDO,
  buildSyncMessages,
  isWbMessage,
  newId,
  sanitizeEntry,
} from './protocol';
import { whiteboardStore } from './store';

export const SYNC_FIRST_DELAY_MS = 400;
export const SYNC_RETRY_MS = 2500;
export const SYNC_ATTEMPTS = 4;

export type PendingSync = { reqId: string; received: boolean };
export type PendingRef = { current: PendingSync | null };

/* Bridge data channel first; XMPP json-message when the channel is not open
   yet (it throws then). Both reach ENDPOINT_MESSAGE_RECEIVED. */
export const sendOn = (room: any, payload: any, to = '') => {
  if (!room) return false;
  try {
    room.sendEndpointMessage(to, payload);
    return true;
  } catch {
    try {
      if (to) room.sendMessage({ ...payload }, to);
      else room.sendMessage({ ...payload });
      return true;
    } catch (err) {
      console.warn('Whiteboard message not sent', err);
      return false;
    }
  }
};

/*
 * Listens for whiteboard messages and makes whiteboardStore.send post on this
 * conference. Returns the cleanup.
 */
export const connectWhiteboard = (
  room: any,
  events: any,
  options: { isOpen: () => boolean; ownerId: () => string; pending: PendingRef },
) => {
  const selfId = () => normalizeParticipantId(room.myUserId?.() || '');
  whiteboardStore.setSelf(selfId());
  const send = (payload: any, to = '') => sendOn(room, payload, to);
  whiteboardStore.send = send;
  const syncCursors = new Map<string, number>();

  const onMessage = (participant: any, payload: any) => {
    if (!isWbMessage(payload)) return;
    const from = normalizeParticipantId(participant?.getId?.() || participant || '');
    const me = selfId();
    if (!from || from === me) return;
    whiteboardStore.setSelf(me);
    if (!options.isOpen()) return;

    switch (payload.type) {
      case WB_STROKE: {
        const entry = sanitizeEntry(
          { ...(payload.stroke || {}), from: payload.from, done: payload.done },
          from,
        );
        if (entry) whiteboardStore.applyEntry(entry);
        break;
      }
      case WB_UNDO: {
        const stroke = whiteboardStore.get(String(payload.id || ''));
        if (stroke && stroke.by === from) whiteboardStore.remove(stroke.id);
        break;
      }
      case WB_CLEAR:
        whiteboardStore.reset();
        break;
      case WB_SYNC_REQ: {
        const reqId = typeof payload.reqId === 'string' ? payload.reqId.slice(0, 80) : '';
        if (!reqId) break;
        const iAmOwner = Boolean(me) && options.ownerId() === me;
        if (iAmOwner || (payload.any && whiteboardStore.strokes.length)) {
          buildSyncMessages(whiteboardStore.strokes, reqId).forEach((message) =>
            send(message, from),
          );
        }
        break;
      }
      case WB_SYNC: {
        const pending = options.pending.current;
        if (!pending || payload.reqId !== pending.reqId) break;
        pending.received = true;
        const key = `${pending.reqId}|${from}`;
        let cursor = syncCursors.get(key) ?? 0;
        const entries = Array.isArray(payload.entries) ? payload.entries : [];
        entries.forEach((raw: any) => {
          /* Synced strokes keep their author, so Undo still works for them. */
          const entry = sanitizeEntry(raw, '');
          if (!entry) return;
          const index = whiteboardStore.applyEntry(entry, cursor);
          cursor = Math.max(cursor, index + 1);
        });
        syncCursors.set(key, cursor);
        break;
      }
      default:
        break;
    }
  };

  const onLeft = (id: string) => whiteboardStore.finishAllBy(normalizeParticipantId(id));

  room.on(events.ENDPOINT_MESSAGE_RECEIVED, onMessage);
  room.on(events.USER_LEFT, onLeft);
  return () => {
    room.off(events.ENDPOINT_MESSAGE_RECEIVED, onMessage);
    room.off(events.USER_LEFT, onLeft);
    if (whiteboardStore.send === send) whiteboardStore.send = null;
  };
};

/*
 * Opening a board someone else started: ask for what is already on it. The
 * owner answers; if it does not (or has gone), everyone with strokes is asked
 * on the retries. Returns the cleanup.
 */
export const requestWhiteboardSync = (
  room: any,
  ownerId: string,
  pendingRef: PendingRef,
  timing = { first: SYNC_FIRST_DELAY_MS, retry: SYNC_RETRY_MS, attempts: SYNC_ATTEMPTS },
) => {
  const me = normalizeParticipantId(room.myUserId?.() || '');
  if (!me || me === ownerId) return () => undefined;

  const pending: PendingSync = { reqId: newId(me), received: false };
  pendingRef.current = pending;
  let attempts = 0;
  let timer = 0;
  const ask = () => {
    if (pending.received || pendingRef.current !== pending) return;
    const ownerHere = Boolean(ownerId && room.getParticipantById?.(ownerId));
    sendOn(room, { type: WB_SYNC_REQ, reqId: pending.reqId, any: attempts > 0 || !ownerHere });
    attempts += 1;
    if (attempts < timing.attempts) timer = window.setTimeout(ask, timing.retry);
  };
  timer = window.setTimeout(ask, timing.first);
  return () => window.clearTimeout(timer);
};
