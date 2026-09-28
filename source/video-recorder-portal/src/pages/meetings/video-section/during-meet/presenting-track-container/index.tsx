import CustomAvatar from '@/components/custom/custom-avatar';
import { useJitsi } from '@/hooks/use-jitsi';
import { useEffect, useMemo, useState } from 'react';

const normalizeParticipantId = (id: unknown) => {
  if (!id) return '';
  const raw = String(id).trim();
  return raw.includes('/') ? raw.split('/').pop() || raw : raw;
};

const resolveTrackKey = (participantId: string, remoteTracks: Record<string, any>) => {
  if (!participantId) return '';
  if (remoteTracks?.[participantId]) return participantId;
  const normalizedId = normalizeParticipantId(participantId);
  const matched = Object.keys(remoteTracks || {}).find(
    (key) => key === participantId || normalizeParticipantId(key) === normalizedId,
  );
  return matched || participantId;
};

const PersentationTrackContainer = ({
  extraClasses = 'w-full aspect-video',
}: {
  extraClasses?: string;
}) => {
  const [persentingUser, setPersentingUser] = useState<any>(null);
  const {
    localVideoTrack,
    isLocalVideoMuted,
    desktopVideoTrack,
    desktopAudioTrack,
    userName,
    isHost,
    participantsListing,
    remoteTracks,
    currentActiveScreenShareId,
    dominantSpeaker,
    roomInstance,
  } = useJitsi();

  const fallbackShareParticipantId = useMemo(
    () => Object.keys(remoteTracks || {}).find((participantId) => !!remoteTracks?.[participantId]?.desktop) || '',
    [remoteTracks],
  );
  const activeScreenShareId = currentActiveScreenShareId || fallbackShareParticipantId;
  const currentTrackKey = resolveTrackKey(activeScreenShareId, remoteTracks || {});
  const userId = currentTrackKey || activeScreenShareId || roomInstance?.myUserId?.();

  useEffect(() => {
    const video: any = document.querySelector('#custom_jitsi_Screen_Video_container');
    if (desktopVideoTrack || activeScreenShareId) {
      const newPersentingUser = currentTrackKey
        ? remoteTracks?.[currentTrackKey]?.desktop &&
          !remoteTracks?.[currentTrackKey]?.desktop?.muted
          ? remoteTracks?.[currentTrackKey]?.desktop
          : remoteTracks?.[currentTrackKey]?.camera
        : desktopVideoTrack;
      setPersentingUser(newPersentingUser);

      const hasPlayableVideo =
        newPersentingUser?.stream &&
        !newPersentingUser?.muted &&
        !newPersentingUser?.isMuted?.();

      try {
        if (video) {
          if (!hasPlayableVideo) {
            video.srcObject = null;
            return;
          }
          video.muted = true;
          video.playsInline = true;
          if (typeof newPersentingUser?.attach === 'function') {
            newPersentingUser.attach(video);
          } else {
            video.srcObject = newPersentingUser?.stream;
          }
          const tryPlay = () => {
            const p = video.play();
            if (p && typeof p.catch === 'function') {
              p.catch((err: any) => {
                console.log('[JITSI][PRESENTATION_PLAY_RETRY]', {
                  currentActiveScreenShareId: activeScreenShareId,
                  currentTrackKey,
                  error: err?.message || String(err),
                });
              });
            }
          };
          video.onloadedmetadata = () => {
            tryPlay();
          };
          video.oncanplay = () => {
            tryPlay();
          };
          tryPlay();
        }
      } catch (err) {
        console.log('Local Video Container', err);
      }

      const newPersentingUseraAudioTrack = currentTrackKey
        ? remoteTracks?.[currentTrackKey]?.audio
        : desktopAudioTrack;
      if (newPersentingUseraAudioTrack) {
        const audioKey = currentTrackKey || activeScreenShareId;
        const isElementAvailable = document.getElementById(`audio_remote_${audioKey}`);
        if (!isElementAvailable) {
          const AudioElement = document.createElement('audio');
          AudioElement.autoplay = true;
          AudioElement.controls = false;
          AudioElement.muted = false;
          AudioElement.id = `audio_remote_${audioKey}`;
          const element = document.getElementById('RemoteAudioContainer');
          if (element) {
            element.appendChild(AudioElement);
            newPersentingUseraAudioTrack.attach(AudioElement);
          }
        }
      }
      return;
    }

    // no active presentation: clear srcObject to avoid a frozen frame
    if (video) {
      try {
        video.srcObject = null;
      } catch (err: any) {
        console.log('err', err);
      }
    }
  }, [
    localVideoTrack,
    isLocalVideoMuted,
    desktopVideoTrack,
    activeScreenShareId,
    currentTrackKey,
    remoteTracks?.[currentTrackKey],
  ]);

  const presentingParticipant = useMemo(
    () =>
      participantsListing?.find(
        (item: any) =>
          item?._id === activeScreenShareId ||
          item?._id === currentTrackKey ||
          normalizeParticipantId(item?._id) === normalizeParticipantId(activeScreenShareId) ||
          normalizeParticipantId(item?._id) === normalizeParticipantId(currentTrackKey),
      ) || null,
    [participantsListing, activeScreenShareId, currentTrackKey],
  );

  useEffect(() => {
    if (!currentTrackKey && !desktopVideoTrack) return;
    const desktop = currentTrackKey ? remoteTracks?.[currentTrackKey]?.desktop : desktopVideoTrack;
    const camera = currentTrackKey ? remoteTracks?.[currentTrackKey]?.camera : localVideoTrack;
    const desktopOn = Boolean(desktop?.stream) && !desktop?.isMuted?.() && !desktop?.muted;
    const cameraOn = Boolean(camera?.stream) && !camera?.isMuted?.() && !camera?.muted;
    console.log('[JITSI][PRESENTATION_TRACK]', {
      currentActiveScreenShareId: activeScreenShareId,
      currentTrackKey,
      displayName: presentingParticipant?._displayName || userName || '',
      desktopOn,
      cameraOn,
      chosenTrack: desktopOn ? 'desktop' : cameraOn ? 'camera' : 'none',
    });
  }, [
    activeScreenShareId,
    currentTrackKey,
    desktopVideoTrack,
    localVideoTrack,
    remoteTracks,
    presentingParticipant,
    userName,
  ]);

  const presentingDisplayName = activeScreenShareId
    ? presentingParticipant?._displayName || 'Guest'
    : userName || 'You';

  const presentingRoleLabel = activeScreenShareId
    ? presentingParticipant?.getProperty?.('isHost') === 'true'
      ? '(Host)'
      : presentingParticipant?.getProperty?.('isMember') === 'true'
        ? '(Member)'
        : '(Guest)'
    : isHost
      ? '(Host)'
      : '(You)';

  const showAvatarFallback =
    !persentingUser?.stream || persentingUser?.muted || persentingUser?.isMuted?.();


  return (
    <div
      className={`bg-gray-900 rounded-xl relative flex items-center justify-center overflow-hidden h-full ${participantsListing?.length === 0 ? 'w-full h-full' : extraClasses} ${dominantSpeaker === userId ? 'border-2 border-primary' : ''}`}
    >
      <>
        <video
          className={`cursor-default w-full h-full object-contain ${showAvatarFallback ? 'hidden' : 'block'}`}
          autoPlay
          id="custom_jitsi_Screen_Video_container"
          style={{
            transform: persentingUser?.videoType === 'desktop' ? undefined : 'rotateY(180deg)',
          }}
        ></video>
        {showAvatarFallback ? (
          <div className="absolute inset-0 z-10 flex items-center justify-center">
            <CustomAvatar name={presentingDisplayName} />
          </div>
        ) : null}
        <span className="inline-flex items-center rounded-full bg-purple-400 px-4 py-1 font-medium text-secondary absolute top-3 left-3">
          <small>
            {presentingDisplayName} {presentingRoleLabel}
          </small>
        </span>
      </>
      {/* {shouldShowStatus && (
        <div className="absolute right-3 top-3 flex flex-col gap-2">
          <>
            {isHandRaised && (
              <div className="bg-white p-1 rounded-xl">
                <Hand />
              </div>
            )}
            {(isLocalAudioMuted || !localAudioTrack) && (
              <div className="bg-white p-1 rounded-xl">
                <MicOffFill />
              </div>
            )}
          </>
        </div>
      )} */}
    </div>
  );
};

export default PersentationTrackContainer;
