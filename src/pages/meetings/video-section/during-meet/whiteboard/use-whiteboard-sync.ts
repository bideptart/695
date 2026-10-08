/*
 * Keeps the whiteboard store in step with the conference. Mounted once for
 * the whole meeting (DuringMeet), so strokes keep arriving while the board
 * is hidden behind another layout, and the board is only reset when its
 * owner closes it or the meeting ends. The networking is in sync.ts.
 */
import { useJitsi } from '@/hooks/use-jitsi';
import { useEffect, useRef } from 'react';
import { normalizeParticipantId } from '../room-utils';
import { whiteboardStore } from './store';
import { connectWhiteboard, requestWhiteboardSync, type PendingSync } from './sync';

export const useWhiteboardSync = () => {
  const { roomInstance, whiteBoardState, roomCode, isRoomJoined } = useJitsi();
  const isOpen = Boolean(whiteBoardState?.isWhiteBoardopen);
  const ownerId = normalizeParticipantId(whiteBoardState?.startedBy || '');

  const openRef = useRef(isOpen);
  const ownerRef = useRef(ownerId);
  const wasOpenRef = useRef(isOpen);
  const pendingRef = useRef<PendingSync | null>(null);

  useEffect(() => {
    openRef.current = isOpen;
    ownerRef.current = ownerId;
  }, [isOpen, ownerId]);

  useEffect(() => {
    whiteboardStore.bindRoom(roomCode || '');
  }, [roomCode]);

  /* Meeting over: drop the board. */
  useEffect(
    () => () => {
      whiteboardStore.reset();
      whiteboardStore.send = null;
    },
    [],
  );

  /* The owner closed the board (or left, which closes it in the context). */
  useEffect(() => {
    if (wasOpenRef.current && !isOpen) {
      whiteboardStore.reset();
      pendingRef.current = null;
    }
    wasOpenRef.current = isOpen;
  }, [isOpen]);

  useEffect(() => {
    const events = window.JitsiMeetJS?.events?.conference;
    if (!roomInstance || !events) return;
    return connectWhiteboard(roomInstance, events, {
      isOpen: () => openRef.current,
      ownerId: () => ownerRef.current,
      pending: pendingRef,
    });
  }, [roomInstance]);

  useEffect(() => {
    if (!roomInstance || !isOpen || !isRoomJoined) return;
    return requestWhiteboardSync(roomInstance, ownerId, pendingRef);
  }, [roomInstance, isRoomJoined, isOpen, ownerId]);
};

/* Local actions, sent to everyone. */
export const sendWhiteboard = (payload: any) => whiteboardStore.send?.(payload) ?? false;
