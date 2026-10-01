import { useJitsi } from '@/hooks/use-jitsi';
import { MonitorUp } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import { hueOf, initialsOf } from '../room-utils';

/*
 * The screen share in the stage (prototype #screenShareStage): the remote
 * presenter's desktop track, or your own while you share, letterboxed on
 * black. Attach and audio handling are the old presentation container's.
 */
const PersentationTrackContainer = ({ sharerId = '' }: { sharerId?: string }) => {
  const {
    desktopVideoTrack,
    desktopAudioTrack,
    userName,
    participantsListing,
    remoteTracks,
    disableScreenShare,
  } = useJitsi();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const isLocalShare = !sharerId;

  const presentingTrack = useMemo(() => {
    if (!sharerId) return desktopVideoTrack || null;
    const tracks = remoteTracks?.[sharerId] || {};
    return tracks?.desktop && !tracks?.desktop?.muted ? tracks.desktop : tracks?.camera || null;
  }, [sharerId, remoteTracks, desktopVideoTrack]);

  const hasPlayableVideo = Boolean(
    presentingTrack?.stream && !presentingTrack?.muted && !presentingTrack?.isMuted?.(),
  );

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    try {
      if (!hasPlayableVideo) {
        video.srcObject = null;
        return;
      }
      if (video.srcObject !== presentingTrack.stream) video.srcObject = presentingTrack.stream;
      const playPromise = video.play();
      if (playPromise !== undefined) playPromise.catch(() => video.pause());
    } catch (err) {
      console.warn('Presentation video attach error', err);
    }
  }, [presentingTrack, hasPlayableVideo]);

  /* Unchanged: a remote presenter's audio gets an element in the shared
     container if it does not already have one. */
  useEffect(() => {
    const audioTrack = sharerId ? remoteTracks?.[sharerId]?.audio : desktopAudioTrack;
    if (!audioTrack || !sharerId) return;
    if (document.getElementById(`audio_remote_${sharerId}`)) return;
    const audioElement = document.createElement('audio');
    audioElement.autoplay = true;
    audioElement.controls = false;
    audioElement.muted = false;
    audioElement.id = `audio_remote_${sharerId}`;
    const container = document.getElementById('RemoteAudioContainer');
    if (container) {
      container.appendChild(audioElement);
      audioTrack.attach(audioElement);
    }
  }, [sharerId, remoteTracks, desktopAudioTrack]);

  const presenter = participantsListing?.find((p: any) => p?._id === sharerId);
  const presenterName = isLocalShare ? userName || 'You' : presenter?._displayName || 'Guest';

  return (
    <div className="live-share" aria-label={`${presenterName} screen`}>
      <video
        ref={videoRef}
        id="custom_jitsi_Screen_Video_container"
        autoPlay
        playsInline
        muted
        className={hasPlayableVideo ? '' : 'live-hidden'}
      />
      {!hasPlayableVideo ? (
        <div className="live-tile-face" style={{ ['--hue' as any]: hueOf(presenterName) }}>
          <span className="live-tile-avatar">{initialsOf(presenterName)}</span>
          <span className="live-tile-caption">Waiting for the shared screen…</span>
        </div>
      ) : null}
      {isLocalShare ? (
        <div className="live-share-banner" role="status">
          <span className="live-share-dot" />
          <strong>You are sharing your screen</strong>
          <button
            type="button"
            className="live-btn live-btn-danger live-btn-sm"
            onClick={() => disableScreenShare()}
          >
            Stop Sharing
          </button>
        </div>
      ) : (
        <div className="live-share-banner live-share-banner-remote" role="status">
          <MonitorUp className="h-4 w-4" />
          <span className="live-share-name">{presenterName} is presenting</span>
        </div>
      )}
    </div>
  );
};

export default PersentationTrackContainer;
