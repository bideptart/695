import { useJitsi } from '@/hooks/use-jitsi';
import { getEnv } from '@/lib/utils';
import { useMemo } from 'react';

const Whiteboard = () => {
  const { roomCode, userName } = useJitsi();

  const whiteboardUrl = useMemo(() => {
    const whiteboardBaseUrl = getEnv()?.VITE_WHITEBOARD_BASE_URL;
    if (!whiteboardBaseUrl) return '';
    const params = new URLSearchParams({
      room: roomCode || '',
      username: userName || 'Guest',
    });

    return `${whiteboardBaseUrl}/?${params.toString()}`;
  }, [roomCode, userName]);

  if (!whiteboardUrl) {
    return <div className="live-wb-empty">Whiteboard is unavailable right now.</div>;
  }
  return (
    <iframe
      title="Meeting Whiteboard"
      src={whiteboardUrl}
      className="live-wb-frame"
      allow="clipboard-read; clipboard-write"
    />
  );
};

export default Whiteboard;
