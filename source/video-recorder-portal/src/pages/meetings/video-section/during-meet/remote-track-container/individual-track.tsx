import CustomAvatar from '@/components/custom/custom-avatar';
import AudioLevelMeter from '@/components/custom/audio-level-meter';
import ConnectionStateBadge from '@/components/custom/connection-state-badge';
import { useJitsi } from '@/hooks/use-jitsi';
import { Hand, LucideMicOff, LucideVideoOff, Maximize, Minimize } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

const toDomSafeId = (id: string) => String(id || '').replace(/[^A-Za-z0-9_-]/g, '_');

const IndividualTrack = ({
  participantId,
  audioTrack,
  videoTrack,
  displayName = '',
  isParticipantHost,
  isMember,
  onTileClick,
  videoType = 'camera',
}: {
  participantId: string;
  audioTrack: any;
  videoTrack: any;
  displayName: string;
  isParticipantHost: boolean;
  isMember: boolean;
  onTileClick?: (participantId: string) => void;
  videoType?: 'camera' | 'desktop';
}) => {
  const { remoteHandRaised, dominantSpeaker, audioLevels, connectionQuality } = useJitsi();
  const [fullscreen, setFullscreen] = useState(false);
  const remoteVideoElementId = useMemo(
    () => `remote_${toDomSafeId(participantId)}_${videoType}`,
    [participantId, videoType],
  );

  // Get audio level for this participant
  const currentAudioLevel = useMemo(
    () => audioLevels[participantId] || 0,
    [audioLevels, participantId],
  );
  const currentConnectionStats = useMemo(() => {
    const map = connectionQuality || {};
    if (map?.[participantId]) return map[participantId];

    const matchedKey = Object.keys(map).find(
      (key) =>
        key === participantId ||
        key.endsWith(`/${participantId}`) ||
        key.endsWith(participantId),
    );
    return matchedKey ? map[matchedKey] : null;
  }, [connectionQuality, participantId]);

  useEffect(() => {
    if (!currentConnectionStats) {
      console.log('[JITSI-CQ][TILE] no stats match for participant', {
        participantId,
        connectionQualityKeys: Object.keys(connectionQuality || {}),
      });
    }
  }, [participantId, currentConnectionStats, connectionQuality]);

  useEffect(() => {
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  useEffect(() => {
    if (audioTrack) {
      const isElementAvailable = document.getElementById(`audio_remote_${participantId}`);
      if (!isElementAvailable) {
        const AudioElement = document.createElement('audio');
        AudioElement.autoplay = true;
        AudioElement.controls = false;
        AudioElement.muted = false;
        AudioElement.id = `audio_remote_${participantId}`;
        const element = document.getElementById('RemoteAudioContainer');
        if (element) {
          element.appendChild(AudioElement);
          audioTrack.attach(AudioElement);
        }
      }
    }
  }, [audioTrack, participantId]);

  function handleFullscreenChange() {
    if (document.fullscreenElement) {
      setFullscreen(true);
    } else {
      setFullscreen(false);
    }
  }

  const isHandRaised = useMemo(
    () => remoteHandRaised?.includes(participantId),
    [remoteHandRaised?.length, participantId],
  );
  const isAudioMuted = useMemo(() => audioTrack?.isMuted(), [audioTrack?.isMuted()]);
  const isVideoMuted = useMemo(() => videoTrack?.isMuted(), [videoTrack?.isMuted()]);
  const hasVideoStream = useMemo(() => !!videoTrack?.stream, [videoTrack?.stream]);
  const canRenderVideo = Boolean(videoTrack && hasVideoStream && !isVideoMuted);

  useEffect(() => {
    const video = document.getElementById(remoteVideoElementId) as HTMLVideoElement | null;
    if (!video) return;
    let debugTimer: number | null = null;

    if (!canRenderVideo) {
      try {
        video.srcObject = null;
      } catch {
        // ignore
      }
      return;
    }

    try {
      video.muted = true;
      video.playsInline = true;
      if (typeof videoTrack?.attach === 'function') {
        videoTrack.attach(video);
      } else {
        video.srcObject = videoTrack?.stream;
      }

      const ensureVideoSrcObject = () => {
        const current = video.srcObject as MediaStream | null;
        const hasVideoTrack = Boolean(current?.getVideoTracks?.().length);
        if (hasVideoTrack) return;

        const rawTrack = videoTrack?.track || videoTrack?.getTrack?.();
        if (rawTrack) {
          video.srcObject = new MediaStream([rawTrack]);
        } else if (videoTrack?.stream) {
          video.srcObject = videoTrack.stream;
        }
      };
      ensureVideoSrcObject();

      const tryPlay = () => {
        if (!video.isConnected) return;
        const p = video.play();
        if (p && typeof p.catch === 'function') {
          p.catch((err: any) => {
            const message = err?.message || String(err);
            if (message.includes('removed from the document')) return;
            console.log('[JITSI][REMOTE_TILE_PLAY_RETRY]', {
              participantId,
              displayName,
              elementId: remoteVideoElementId,
              error: message,
            });
          });
        }
      };

      video.onloadedmetadata = tryPlay;
      video.oncanplay = tryPlay;
      tryPlay();

      debugTimer = window.setTimeout(() => {
        const srcStream = video.srcObject as MediaStream | null;
        console.log('[JITSI][REMOTE_TILE_VIDEO_STATE]', {
          participantId,
          displayName,
          elementId: remoteVideoElementId,
          readyState: video.readyState,
          videoWidth: video.videoWidth,
          videoHeight: video.videoHeight,
          paused: video.paused,
          srcVideoTracks: srcStream?.getVideoTracks?.().length || 0,
          srcAudioTracks: srcStream?.getAudioTracks?.().length || 0,
        });
      }, 1200);

      console.log('[JITSI][REMOTE_TILE_ATTACH]', {
        participantId,
        displayName,
        trackVideoType: videoTrack?.videoType || videoTrack?.getVideoType?.() || 'camera',
        isMuted: Boolean(videoTrack?.isMuted?.() ?? videoTrack?.muted),
        hasStream: Boolean(videoTrack?.stream),
        elementId: remoteVideoElementId,
      });
    } catch (err) {
      console.log('remote Video Container', err);
    }

    return () => {
      // keep element mounted; only clear handlers/timers
      if (debugTimer) {
        window.clearTimeout(debugTimer);
      }
      video.onloadedmetadata = null;
      video.oncanplay = null;
    };
  }, [canRenderVideo, remoteVideoElementId, videoTrack, participantId, displayName]);

  const isScreenSharing = useMemo(
    () => videoTrack?.videoType === 'desktop',
    [videoTrack?.videoType],
  );
  const shouldShowStatus = useMemo(
    () => isAudioMuted || isHandRaised || isVideoMuted || isScreenSharing,
    [isHandRaised, isAudioMuted, isVideoMuted, isScreenSharing],
  );
  const participantRoleLabel = isParticipantHost ? '(Host)' : isMember ? '(Member)' : '(Guest)';
  const participantDisplayLabel = `${displayName || ''} ${participantRoleLabel}`.trim();

  return (
    <div
      className={`bg-gray-900 rounded-xl aspect-video min-h-[140px] relative flex items-center justify-center overflow-hidden w-full h-full cursor-pointer ${dominantSpeaker === participantId ? 'border-2 border-primary' : ''}`}
      key={participantId}
      id={participantId}
      onClick={() => {
        onTileClick?.(participantId);
      }}
    >
      <>
        <video
          className={`cursor-pointer w-full h-full object-contain ${canRenderVideo ? 'block' : 'hidden'}`}
          autoPlay
          muted
          playsInline
          id={remoteVideoElementId}
          style={{
            transform: isScreenSharing ? undefined : 'rotateY(180deg)',
          }}
        ></video>
        {!canRenderVideo ? (
          <div
            id={participantId + 'profile'}
            className="flex justify-center flex-col items-center w-[5em]"
          >
            <CustomAvatar name={displayName} />
          </div>
        ) : null}
        {displayName && (
          <span
            className="inline-flex max-w-[70%] items-center rounded-full bg-purple-400 px-4 py-1 font-medium text-secondary absolute top-3 left-3"
            title={participantDisplayLabel}
          >
            <small className="block w-full truncate">{participantDisplayLabel}</small>
          </span>
        )}
      </>
      {/* Network quality is always visible. Audio quality is shown when audio is active. */}
      <div className="absolute bottom-3 right-3 flex items-center gap-2">
        {!isAudioMuted && audioTrack && <AudioLevelMeter audioLevel={currentAudioLevel} />}
        <ConnectionStateBadge participantId={participantId} stats={currentConnectionStats} />
      </div>
      {shouldShowStatus && (
        <div className="absolute right-3 top-3 flex gap-2">
          {isHandRaised && (
            <a
              href="javascript:void(0)"
              className="bg-white rounded-xl p-1 w-8 h-8 flex items-center justify-center"
            >
              <Hand className="w-5 h-5" />
            </a>
          )}
          {isAudioMuted && (
            <a
              href="javascript:void(0)"
              className="bg-white rounded-xl p-1 w-8 h-8 flex items-center justify-center"
            >
              <LucideMicOff className="w-5 h-5" />
            </a>
          )}
          {isVideoMuted && (
            <a
              href="javascript:void(0)"
              className="bg-white rounded-xl p-1 w-8 h-8 flex items-center justify-center"
            >
              <LucideVideoOff className="w-5 h-5" />
            </a>
          )}
          {isScreenSharing && (
            <div
              className="bg-white rounded-xl p-1 w-8 h-8 cursor-pointer flex items-center justify-center"
              onClick={(e: any) => {
                e.stopPropagation();
                const elm: any = document.getElementById(participantId);
                if (fullscreen) {
                  if (document.exitFullscreen) {
                    document.exitFullscreen();
                  }
                } else {
                  if (elm.requestFullscreen) {
                    elm.requestFullscreen();
                  }
                }
              }}
            >
              {fullscreen ? <Minimize className="w-30 h-30" /> : <Maximize className="w-30 h-30" />}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default IndividualTrack;
