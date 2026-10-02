import { useJitsi } from '@/hooks/use-jitsi';
import { handleAlert } from '@/lib/utils';
import { getMeetingDetails, startStopRecording } from '@/services/api';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';

/*
 * The recording side of the meet footer: start/stop from the Jitsi context
 * (now a recording made in this browser, see services/jitsi/browser-recorder,
 * since the server has no Jibri), the REST bookkeeping (`startStopRecording`),
 * and the elapsed timer read from `getMeetingDetails`. Lifted into a hook so
 * the toolbar button and the header REC pill share one instance; it must be
 * mounted exactly once per room (the REST call fires from an effect).
 */

/* Shown before the browser's share picker opens, so the person knows to pick
   this tab and keep its audio. */
export const RECORDING_START_EXPLAINER =
  'Your browser will ask what to share: choose "This tab" and keep "Also share tab audio" ' +
  'ticked so everyone\'s voice is recorded. Keep this tab open while recording; the file is ' +
  'saved to Recordings when you stop.';
export const useRecordingControl = () => {
  const { isHost, isActiveRecording, stopRecording, startRecording, roomCode, recordingLoader } =
    useJitsi();
  const [recordingElapsedSeconds, setRecordingElapsedSeconds] = useState(0);
  const [localRecordingStartTime, setLocalRecordingStartTime] = useState<string | null>(null);
  const [fallbackRecordingStartTime, setFallbackRecordingStartTime] = useState<string | null>(null);
  const prevIsActiveRecording = useRef(isActiveRecording);
  const recordingJustStoppedRef = useRef(false);
  /* This browser made the recording, so it owes the REST "stopped" call however
     the recording ends (button, the browser's Stop sharing, ending the meeting). */
  const recordingStartedHereRef = useRef(false);
  const queryClient = useQueryClient();

  const { data: meetingDetails } = useQuery({
    queryKey: ['meetingDetails', roomCode, isActiveRecording],
    queryFn: () => getMeetingDetails({ meetingId: roomCode }),
    enabled: !!roomCode && isActiveRecording,
    select: (data) => data?.data?.data?.result?.[0] || {},
  });

  const recordingStartUtc = meetingDetails?.recordingStartUtc;
  // Prefer fallback over API when set (avoids stale recordingStartUtc after stop→start). Host uses localRecordingStartTime.
  const timerStartTime = localRecordingStartTime || fallbackRecordingStartTime || recordingStartUtc;

  const { mutate: startStopRecordingMutate } = useMutation({
    mutationKey: ['startStopRecording'],
    mutationFn: startStopRecording,
    onSuccess: () => {
      if (isActiveRecording) {
        queryClient.invalidateQueries({ queryKey: ['meetingDetails', roomCode, true] });
        queryClient.removeQueries({ queryKey: ['meetingDetails', roomCode] });
      }
    },
    onError: (error) => {
      console.log('error', error);
    },
  });

  // When recording stops: clear cache and mark that we saw a stop (so next start is a "restart"). When recording starts after a stop: set fallback so guest timer uses fresh start, not stale API.
  useEffect(() => {
    const wasRecording = prevIsActiveRecording.current;
    prevIsActiveRecording.current = isActiveRecording;

    if (wasRecording && !isActiveRecording) {
      if (recordingStartedHereRef.current) {
        recordingStartedHereRef.current = false;
        setLocalRecordingStartTime(null);
        const now = new Date().toISOString();
        startStopRecordingMutate({
          meetingId: roomCode,
          recordingStartTime: now,
          recordingEndTime: now,
        });
      }
      queryClient.removeQueries({ queryKey: ['meetingDetails', roomCode] });
      setFallbackRecordingStartTime(null);
      recordingJustStoppedRef.current = true;
    } else if (!wasRecording && isActiveRecording) {
      queryClient.removeQueries({ queryKey: ['meetingDetails', roomCode] });
      if (recordingJustStoppedRef.current) {
        setFallbackRecordingStartTime(new Date().toISOString());
        recordingJustStoppedRef.current = false;
      }
    }
  }, [isActiveRecording, queryClient, roomCode]);

  // Recording timer: use local start time when we just started (avoids stale API data), else API's recordingStartUtc
  useEffect(() => {
    if (!isActiveRecording || !timerStartTime) {
      setRecordingElapsedSeconds(0);
      return;
    }
    const updateElapsed = () => {
      const start = new Date(timerStartTime).getTime();
      setRecordingElapsedSeconds(Math.max(0, Math.floor((Date.now() - start) / 1000)));
    };
    updateElapsed();
    const interval = setInterval(updateElapsed, 1000);
    return () => clearInterval(interval);
  }, [isActiveRecording, timerStartTime]);

  const startStopRecordingHandler = () => {
    const startTime = new Date().toISOString();
    const payload = {
      meetingId: roomCode,
      recordingStartTime: startTime,
      ...(isActiveRecording ? { recordingEndTime: startTime } : {}),
    };
    if (!isActiveRecording) {
      setLocalRecordingStartTime(startTime);
    }
    startStopRecordingMutate(payload);
  };

  useEffect(() => {
    if (isActiveRecording && isHost) {
      startStopRecordingHandler();
    }
  }, [isActiveRecording]);

  const handleRecordingToggle = async () => {
    if (isActiveRecording) {
      /* The REST "stopped" call goes out from the effect above once the
         recording has really stopped. */
      stopRecording();
    } else {
      /* startRecording resolves with {status:'error'|'cancelled'} rather than
         rejecting. Called straight from the click (or the confirm button) so
         the browser still counts it as a user gesture for the share picker. */
      const startTime = new Date().toISOString();
      const result: any = await startRecording();
      if (result?.status === 'success') {
        recordingStartedHereRef.current = true;
        setLocalRecordingStartTime(startTime);
      } else if (result?.status === 'cancelled') {
        handleAlert({
          type: 'info',
          text: 'Recording not started. To record, choose "This tab" when your browser asks.',
        });
      } else if (result?.status === 'error') {
        handleAlert({
          type: 'error',
          text: result?.message || 'Could not start recording.',
        });
      }
    }
  };

  return {
    isActiveRecording: Boolean(isActiveRecording),
    recordingLoader: Boolean(recordingLoader),
    recordingElapsedSeconds,
    handleRecordingToggle,
  };
};

export type RecordingControl = ReturnType<typeof useRecordingControl>;
