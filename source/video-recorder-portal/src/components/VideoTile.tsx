import { useEffect, useMemo, useRef } from 'react';

interface VideoTileProps {
  name: string;
  videoTrack?: any;
  audioTrack?: any;
  isLocal?: boolean;
  isDominant?: boolean;
}

const getInitials = (name: string) => {
  const cleaned = (name || '').trim();
  if (!cleaned) return 'G';

  const parts = cleaned.split(' ');
  if (parts.length === 1) return parts[0][0]?.toUpperCase() || 'G';

  return `${parts[0][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
};

const VideoTile = ({ name, videoTrack, audioTrack, isLocal = false, isDominant = false }: VideoTileProps) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const hasVideo = useMemo(() => {
    if (!videoTrack) return false;
    if (typeof videoTrack.isMuted === 'function') {
      return !videoTrack.isMuted();
    }
    return true;
  }, [videoTrack]);

  useEffect(() => {
    const videoElement = videoRef.current;
    if (!videoElement || !videoTrack || !hasVideo) return;

    try {
      videoTrack.attach(videoElement);
      void videoElement.play().catch(() => undefined);
    } catch {
      // ignore attach errors
    }

    return () => {
      try {
        videoTrack.detach(videoElement);
      } catch {
        // ignore detach errors
      }
    };
  }, [videoTrack, hasVideo]);

  useEffect(() => {
    const audioElement = audioRef.current;
    if (!audioElement || !audioTrack || isLocal) return;

    try {
      audioTrack.attach(audioElement);
      void audioElement.play().catch(() => undefined);
    } catch {
      // ignore attach errors
    }

    return () => {
      try {
        audioTrack.detach(audioElement);
      } catch {
        // ignore detach errors
      }
    };
  }, [audioTrack, isLocal]);

  return (
    <article className={`video-tile ${isDominant ? 'video-tile-dominant' : ''}`}>
      {hasVideo ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted={isLocal}
          className={`video-frame ${isLocal ? 'video-frame-local' : ''}`}
        />
      ) : (
        <div className="video-avatar">{getInitials(name)}</div>
      )}

      <div className="video-name-badge">{name}</div>
      {!isLocal ? <audio ref={audioRef} autoPlay /> : null}
    </article>
  );
};

export default VideoTile;
