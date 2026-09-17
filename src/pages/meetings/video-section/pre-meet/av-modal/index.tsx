import { SpeakerLine } from '@/assets/icons';
import CustomAvatar from '@/components/custom/custom-avatar';
import CustomSelect from '@/components/custom/custom-select';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useJitsi } from '@/hooks/use-jitsi';
import { useUser } from '@/hooks/use-user';
import { validateMeetingPassword } from '@/services/api';
import { yupResolver } from '@hookform/resolvers/yup';
import { useMutation } from '@tanstack/react-query';
import { VideoIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import * as yup from 'yup';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { describeMediaError } from '../../utils';
import MeetingShell from '../../meeting-shell';

let removeListener: any = () => null;
type AVStep = 'av_setup' | 'password_gate' | '';

const getFriendlyPasswordError = (error: any) => {
  const safeParseJson = (value: string) => {
    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  };

  const extractMessageFromObject = (value: any) => {
    if (!value || typeof value !== 'object') return '';

    return (
      value?.message ||
      value?.error?.message ||
      value?.data?.message ||
      value?.result?.message ||
      ''
    );
  };

  const candidates = [
    error?.response?.data?.error?.message,
    error?.response?.data?.message,
    error?.message,
  ];

  for (const candidate of candidates) {
    if (!candidate) continue;

    if (typeof candidate === 'object') {
      const nestedMessage = extractMessageFromObject(candidate);
      if (nestedMessage) return nestedMessage;
      continue;
    }

    if (typeof candidate === 'string') {
      const parsed = safeParseJson(candidate) || safeParseJson(candidate.replace(/\\"/g, '"'));
      const nestedMessage = extractMessageFromObject(parsed);
      if (nestedMessage) return nestedMessage;

      if (candidate.includes('","data":')) {
        return candidate
          .split('","data":')[0]
          ?.replace(/^\{"message":"?/, '')
          .trim();
      }

      return candidate;
    }
  }

  return 'Unable to validate meeting password right now.';
};

const AVModal = ({ meetState, setMeetState }: { meetState: any; setMeetState: any }) => {
  const { user } = useUser();
  const meetingActorUuid = user?.uuid || user?.guest_info?.uuid || '';
  const { isSocketConnected } = useSocketEvents();
  const [entryStep, setEntryStep] = useState<AVStep>('av_setup');
  const [meetingPassword, setMeetingPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [pendingJoinAction, setPendingJoinAction] = useState<{ withVideo: boolean } | null>(null);
  const [isJoining, setIsJoining] = useState(false);
  const [isSetupComplete, setIsSetupComplete] = useState(false);
  const [mediaError, setMediaError] = useState('');
  /* Setup waits on the presence socket and on having an identity, and both can
     simply never arrive. Before this the join buttons sat disabled reading
     "Connecting…" for as long as the tab was left open, with nothing saying
     what was being waited for or that anything was wrong. */
  const [isSetupStalled, setIsSetupStalled] = useState(false);

  useEffect(() => {
    if (isSetupComplete) {
      setIsSetupStalled(false);
      return;
    }
    const stallTimer = setTimeout(() => setIsSetupStalled(true), 15000);
    return () => clearTimeout(stallTimer);
  }, [isSetupComplete, isSocketConnected, meetingActorUuid]);

  useEffect(() => {
    if (meetingActorUuid && isSocketConnected) {
      const timer = setTimeout(() => {
        setIsSetupComplete(true);
      }, 3500);
      return () => clearTimeout(timer);
    } else {
      setIsSetupComplete(false);
    }
  }, [meetingActorUuid, isSocketConnected]);

  const guestName = user?.guest_info?.name || '';
  const nameSegments = guestName.trim().split(/\s+/).filter(Boolean);
  const guestFirstName = nameSegments[0] || '';
  const guestLastName = nameSegments.slice(1).join(' ');
  const displayFirstName = user?.user_info?.first_name || guestFirstName || 'Guest';
  const displayLastName = user?.user_info?.last_name || guestLastName || '';
  const displayName = `${displayFirstName} ${displayLastName}`.trim();

  const validationSchema = yup.object().shape({
    name: meetState?.isGuest ? yup.string().required('Name is required') : yup.string(),
    audio_device: yup.mixed(),
    video_device: yup.mixed(),
    speaker_device: yup.mixed(),
  });

  const { watch, setValue } = useForm({
    mode: 'all',
    defaultValues: {
      name: '',
      audio_device: null,
      video_device: null,
      speaker_device: null,
    },
    resolver: yupResolver(validationSchema),
  });

  const { mutateAsync: validateMeetingPasswordMutate, isPending: isValidatingPassword } =
    useMutation({
      mutationFn: validateMeetingPassword,
      mutationKey: ['validateMeetingPassword'],
    });

  const {
    errors,
    AVVideoTrack,
    devices,
    isTestingMic,
    handleTestMic,
    isRoomJoined,
    joinMeetHandler,
    updateLocalVideoTrack,
    destroyAVTracks,
    handleAVVideoPreview,
    handleAVAudioPreview,
    handleChangeSpeakerDevice,
    initializeSystemAVConfig,
    cameraDeviceId,
    micDeviceId,
    speakerDeviceId,
    isAVVideoMuted,
    isHost,
    isJitsiConnection,
  } = useJitsi();

  useEffect(() => {
    navigator.mediaDevices
      .getUserMedia({
        audio: true,
        video: true,
      })
      .then((response) => {
        setMediaError('');
        response?.getTracks()?.forEach((track) => {
          track.stop();
        });
        (async () => {
          removeListener = await initializeSystemAVConfig();
        })();
      })
      .catch((err) => {
        setMediaError(describeMediaError(err));
        (async () => {
          removeListener = await initializeSystemAVConfig();
        })();
      });

    return () => {
      destroyAVTracks();
      removeListener();
    };
  }, []);

  useEffect(() => {
    handleAVVideoPreview();
  }, [cameraDeviceId]);

  useEffect(() => {
    handleAVAudioPreview();
  }, [micDeviceId]);

  useEffect(() => {
    handleChangeSpeakerDevice();
  }, [speakerDeviceId]);

  useEffect(() => {
    if (AVVideoTrack && Object.keys(AVVideoTrack).length > 0) {
      const video: any = document.querySelector('#avPreviewVideo');
      if (!video) return;

      try {
        video.srcObject = AVVideoTrack?.stream;
        const vidPromise = video?.play();
        if (vidPromise !== undefined) {
          vidPromise
            .then(() => {
              video?.play();
            })
            .catch(() => {
              video?.pause();
            });
        }
      } catch (err) {
        console.log('AV MODAL', err);
      }
    }
  }, [AVVideoTrack, isAVVideoMuted]);

  useEffect(() => {
    if (devices) {
      setValue('audio_device', {
        label: devices?.micDevices?.[0]?.label,
        value: devices?.micDevices?.[0]?.deviceId,
      });
      setValue('video_device', {
        label: devices?.cameraDevices?.[0]?.label,
        value: devices?.cameraDevices?.[0]?.deviceId,
      });
      setValue('speaker_device', {
        label: devices?.speakerDevices?.[0]?.label,
        value: devices?.speakerDevices?.[0]?.deviceId,
      });
    }
  }, [devices]);

  const continueHandle = async () => {
    await updateLocalVideoTrack();
    // await updateLocalAudioTrack();
    // closeWidget();
  };

  const proceedToJoinMeeting = async ({ withVideo = false }: { withVideo?: boolean }) => {
    if (isJoining || !isSocketConnected || !isJitsiConnection || !meetingActorUuid || !isSetupComplete)
      return;
    try {
      setIsJoining(true);
      const didJoin = await joinMeetHandler(meetState?.meetName, { withVideo });
      /* Only tear the preview down once we are actually in. Doing it
         unconditionally meant a failed join also killed the camera, so the
         screen you were left on could no longer show you yourself either. */
      if (didJoin) destroyAVTracks();
    } finally {
      setIsJoining(false);
    }
  };

  const handleSubmitForm = async ({ withVideo = false }: { withVideo?: boolean }) => {
    if (isJoining) return;
    const isPasswordValidationRequired = Boolean(
      meetState?.isPasswordRequired && !meetState?.isPasswordAuth && !isHost,
    );

    if (isPasswordValidationRequired) {
      setPendingJoinAction({ withVideo });
      setPasswordError('');
      setEntryStep('password_gate');
      return;
    }

    await proceedToJoinMeeting({ withVideo });
  };

  const handleValidateMeetingPassword = async () => {
    const password = meetingPassword.trim();
    const meetingId = String(meetState?.meetUniqueKey || '').trim();

    if (!password) {
      setPasswordError('Password is required.');
      return;
    }

    if (!meetingId) {
      setPasswordError('Meeting ID is missing.');
      return;
    }

    try {
      await validateMeetingPasswordMutate({ meetingId, password });
      setPasswordError('');
      setEntryStep('');
      setMeetingPassword('');
      setMeetState((prev: any) => ({ ...prev, isPasswordAuth: true }));

      const pendingAction = pendingJoinAction || { withVideo: false };
      setPendingJoinAction(null);
      await proceedToJoinMeeting({ withVideo: pendingAction.withVideo });
    } catch (error: any) {
      setPasswordError(getFriendlyPasswordError(error));
    }
  };

  const handleBackFromPasswordGate = () => {
    setEntryStep('av_setup');
    setPasswordError('');
    setMeetingPassword('');
    setPendingJoinAction(null);
  };

  /* isSocketConnected is the app's own presence socket. Joining needs the XMPP
     connection to the meeting server, which is a different thing entirely, and
     was never checked - so the buttons went live while a join could still do
     nothing at all. */
  const isReadyToJoin = isSocketConnected && isJitsiConnection && meetingActorUuid && isSetupComplete;
  const isJoinBlocked = isJoining || !isReadyToJoin;
  const joinButtonLabel = (fallback: string) =>
    !isReadyToJoin
      ? 'Connecting…'
      : isJoining
        ? 'Joining…'
        : fallback;

  return (
    <MeetingShell
      status={entryStep === 'password_gate' ? 'Protected meeting' : 'Before you join'}
      meetingName={meetState?.meetName}
      hostName={meetState?.hostName}
      meetingCode={meetState?.meetUniqueKey}
      width={entryStep === 'password_gate' ? 'narrow' : 'wide'}
    >
      {entryStep === 'av_setup' ? (
        <div className="flex flex-col overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
          <div className="grid gap-5 p-4 sm:p-5 md:grid-cols-2">
            <div className="flex flex-col gap-2">
              <div className="relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-xl bg-[#161a21] text-white">
                {errors?.['avVideo'] || mediaError || !AVVideoTrack?.stream?.active ? (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-3 px-8 text-center text-sm leading-6 text-white">
                    {mediaError ? (
                      mediaError
                    ) : errors?.['avVideo'] ? (
                      'Camera preview is unavailable. Check your camera permissions and that no other app is using it.'
                    ) : (
                      <CustomAvatar name={displayName || 'Guest'} size="120" />
                    )}
                  </div>
                ) : (
                  <video
                    style={{ transform: 'rotateY(180deg)' }}
                    className="pointer-events-none h-full w-full object-cover"
                    autoPlay
                    playsInline
                    id="avPreviewVideo"
                  ></video>
                )}
                {/* Your own name on your own tile, the way it appears to
                    everybody else once you are in the meeting. */}
                <span className="absolute bottom-2 left-2 max-w-[70%] truncate rounded-md bg-black/55 px-2 py-1 text-xs font-medium text-white">
                  {displayName || 'Guest'}
                </span>
              </div>
              <p className="text-xs text-gray-500">
                This preview is only visible to you. Nobody in the meeting sees it until you join.
              </p>
            </div>

            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-0.5">
                <h2 className="text-base font-semibold text-gray-900">Audio &amp; video</h2>
                <p className="text-xs text-gray-500">
                  Pick the devices you want to use, then join the meeting.
                </p>
              </div>

              <CustomSelect
                label="Microphone"
                value={watch('audio_device')}
                handleChange={(e) => {
                  setValue('audio_device', e);
                }}
                placeholder="Select audio device"
                options={
                  devices &&
                  devices?.micDevices &&
                  devices?.micDevices?.length &&
                  devices?.micDevices?.map((item: any) => ({
                    id: item.deviceId,
                    label: item.label,
                    value: item.deviceId,
                  }))
                }
              />

              <CustomSelect
                label="Camera"
                placeholder="Select video device"
                options={
                  devices &&
                  devices?.cameraDevices &&
                  devices?.cameraDevices?.length &&
                  devices?.cameraDevices?.map((item: any) => ({
                    id: item.deviceId,
                    label: item.label,
                    value: item.deviceId,
                  }))
                }
                value={watch('video_device')}
                handleChange={(e) => {
                  setValue('video_device', e);
                }}
              />

              <CustomSelect
                label="Speaker"
                placeholder="Select speaker device"
                options={
                  devices &&
                  devices?.speakerDevices &&
                  devices?.speakerDevices?.length &&
                  devices?.speakerDevices?.map((item: any) => ({
                    id: item.deviceId,
                    label: item.label,
                    value: item.deviceId,
                  }))
                }
                value={watch('speaker_device')}
                handleChange={(e) => {
                  setValue('speaker_device', e);
                }}
              />

              <div className="flex flex-col gap-1">
                <Label>Mic test</Label>
                <Button type="button" variant={'outline'} onClick={handleTestMic}>
                  {isTestingMic ? 'Say Hi — you will hear your voice' : 'Start test'}
                </Button>
              </div>
            </div>
          </div>

          {mediaError && (
            <div className="mx-4 mb-4 flex flex-col items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 sm:mx-5 sm:mb-5">
              <p className="text-sm text-red-700">{mediaError}</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => window.location.reload()}
              >
                Reload
              </Button>
              <p className="text-xs text-gray-500">
                You can still join with audio only if a microphone is available.
              </p>
            </div>
          )}

          {isSetupStalled && !isSetupComplete && (
            <div className="mx-4 mb-4 flex flex-col items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 sm:mx-5 sm:mb-5">
              <p className="text-sm text-amber-800">
                {!isSocketConnected
                  ? 'Still connecting to the server. Check your network, then reload.'
                  : !isJitsiConnection
                    ? 'Still connecting to the meeting server. Check your network, then reload.'
                  : !meetingActorUuid
                    ? 'Your session could not be read. Reload, and sign in again if this continues.'
                    : 'This is taking longer than usual. Reload to try again.'}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => window.location.reload()}
              >
                Reload
              </Button>
            </div>
          )}

          {/* The join controls on their own bar, the way every other form in the
              console ends: the action on the right, what the page is waiting
              for on the left, rather than two buttons floating under a card. */}
          <div className="flex flex-col gap-3 border-t border-gray-200 bg-gray-50 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <p className="text-xs text-gray-500">
              {isJoinBlocked && !isJoining
                ? isSetupStalled
                  ? 'Still waiting on the connection.'
                  : 'Getting the meeting ready…'
                : meetState?.hostName
                  ? `You are joining ${meetState?.hostName}'s meeting.`
                  : 'You are ready to join.'}
            </p>

            <div className="flex flex-wrap items-center gap-3">
              {isRoomJoined && (
                <>
                  <Button
                    variant={'secondary'}
                    onClick={(e) => {
                      e.stopPropagation();
                      // closeWidget();
                    }}
                  >
                    Cancel
                  </Button>
                  <Button type="button" variant="primary" onClick={continueHandle}>
                    Continue
                  </Button>
                </>
              )}

              {!isRoomJoined && (
                <>
                  <Button
                    variant={'outline'}
                    className="cursor-pointer"
                    type="button"
                    disabled={isJoinBlocked}
                    onClick={() => handleSubmitForm({ withVideo: false })}
                  >
                    <SpeakerLine className="w-5 h-5" />
                    {joinButtonLabel('Join with mic only')}
                  </Button>
                  {!errors['avVideo'] && (
                    <Button
                      variant={'primary'}
                      className="cursor-pointer min-w-40"
                      type="button"
                      disabled={isJoinBlocked}
                      onClick={() => handleSubmitForm({ withVideo: true })}
                    >
                      <VideoIcon className="w-5 h-5" />
                      {joinButtonLabel('Join with video')}
                    </Button>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
          <div className="flex flex-col gap-1">
            <h2 className="text-base font-semibold text-gray-900">Enter meeting password</h2>
            <p className="text-xs text-gray-500">
              This meeting is protected. The host can give you the password.
            </p>
          </div>
          <Input
            label="Password"
            type="password"
            placeholder="Enter password"
            value={meetingPassword}
            onChange={(event) => {
              setMeetingPassword(event.target.value);
              if (passwordError) setPasswordError('');
            }}
            error={passwordError}
            maxLength={32}
            autoFocus
          />
          {passwordError ? <p className="text-sm text-red-600 leading-5">{passwordError}</p> : null}
          <div className="flex items-center justify-end gap-2">
            <Button type="button" variant="outline" onClick={handleBackFromPasswordGate}>
              Back
            </Button>
            <Button
              type="button"
              variant="primary"
              onClick={handleValidateMeetingPassword}
              disabled={
                isValidatingPassword ||
                isJoining ||
                !isSocketConnected ||
                !meetingActorUuid ||
                !isSetupComplete
              }
            >
              {isValidatingPassword ? 'Validating...' : isJoining ? 'Joining...' : 'Continue'}
            </Button>
          </div>
        </div>
      )}
    </MeetingShell>
  );
};

export default AVModal;
