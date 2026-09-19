import {useEffect, useRef, useState} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {io, Socket} from 'socket.io-client';
import {SESSION_KEY} from '@/config/env';

export interface TranscriptLine {
  speaker: string;
  text: string;
  at: number;
}

/* The socket base is deliberately NOT hard-coded. The web console reads it from
   its own environment (VITE_NOTIFICATION_SOCKET_URL); the value for this
   platform has to be supplied the same way rather than guessed here, because a
   wrong socket host fails silently — the transcript panel simply stays empty
   and nothing in the logs says why. */
export const SOCKET_URL: string | null = null;

/* Live call transcription needs NO new backend work.

   esl-manager's AzureTranscriptController already produces transcript events
   and socket-api already relays `transcript`, `transcript-stop`,
   `transcript-restart` and `transcript-prerecorded` through NATS to connected
   clients. This subscribes exactly the way the browser does. */
export function useLiveTranscript(callId: string | null): TranscriptLine[] {
  const [lines, setLines] = useState<TranscriptLine[]>([]);
  const socketRef = useRef<Socket | null>(null);

  useEffect(() => {
    setLines([]);
    if (!callId || !SOCKET_URL) {
      return;
    }

    let cancelled = false;

    (async () => {
      const token = await AsyncStorage.getItem(SESSION_KEY);
      if (cancelled) {
        return;
      }
      const socket = io(SOCKET_URL, {
        transports: ['websocket'],
        auth: token ? {token} : undefined,
        reconnectionAttempts: 3,
      });
      socketRef.current = socket;

      socket.on('transcript', (payload: any) => {
        const text = String(payload?.text ?? payload?.transcript ?? '').trim();
        if (!text) {
          return;
        }
        setLines(prev => [
          ...prev.slice(-80),
          {
            speaker: String(payload?.speaker ?? payload?.channel ?? 'Them'),
            text,
            at: Date.now(),
          },
        ]);
      });

      socket.on('transcript-stop', () => {
        socket.disconnect();
      });
    })();

    return () => {
      cancelled = true;
      socketRef.current?.disconnect();
      socketRef.current = null;
    };
  }, [callId]);

  return lines;
}
