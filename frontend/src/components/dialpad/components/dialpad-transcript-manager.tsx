import type { DialpadTranscriptMessage } from '@/context/dialpad-context';
import { useDialpad } from '@/hooks/use-dialpad';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { useUser } from '@/hooks/use-user';
import { isExtensionDialTarget } from '@/lib/extension-utility';
import {
  emitTranscriptionRequest,
  getHeaderFirstValue,
  getSessionSipCallId,
  isTruthyHeaderValue,
  isTruthySettingValue,
} from '../utils/transcription-request';
import { useEffect, useRef } from 'react';

type TranscriptSocketMessage = Partial<DialpadTranscriptMessage> & {
  sipCallId?: string;
};

const normalizeTranscriptSocketMessage = (payload: unknown): TranscriptSocketMessage | null => {
  if (!payload) return null;

  if (Array.isArray(payload)) {
    const [, secondItem] = payload;
    if (secondItem && typeof secondItem === 'object') {
      return secondItem as TranscriptSocketMessage;
    }

    const [firstItem] = payload;
    if (firstItem && typeof firstItem === 'object') {
      return firstItem as TranscriptSocketMessage;
    }

    return null;
  }

  if (typeof payload === 'object') {
    return payload as TranscriptSocketMessage;
  }

  return null;
};

const DialpadTranscriptManager = () => {
  const { sessions, handleTranscription, activeCampaign } = useDialpad();
  const { socketEventsManager } = useSocketEvents();
  const { user } = useUser();
  const sessionsRef = useRef(sessions);
  const autoStartedBySessionRef = useRef<Record<string, boolean>>({});

  useEffect(() => {
    sessionsRef.current = sessions;
  }, [sessions]);

  useEffect(() => {
    if (!socketEventsManager) return;

    const handleTranscriptSocketEvent = (...socketPayload: unknown[]) => {
      const transcriptMessage = normalizeTranscriptSocketMessage(
        socketPayload.length > 1 ? socketPayload : socketPayload[0],
      );

      const transcriptSipCallId = String(transcriptMessage?.sipCallId || '').trim();
      if (!transcriptSipCallId) return;

      const matchingSession = Object.values(sessionsRef.current).find((session) => {
        const sessionSipCallId = getSessionSipCallId(session);
        return !!sessionSipCallId && sessionSipCallId === transcriptSipCallId;
      });
      if (!matchingSession) return;

      handleTranscription(
        matchingSession,
        matchingSession.transcriptionHasStarted || 'stop',
        transcriptMessage,
      );
    };

    socketEventsManager.on('transcript', handleTranscriptSocketEvent);
    return () => {
      socketEventsManager.off('transcript', handleTranscriptSocketEvent);
    };
  }, [handleTranscription, socketEventsManager]);

  useEffect(() => {
    if (!socketEventsManager) return;

    const activeSessionIds = new Set(Object.keys(sessions || {}));
    Object.keys(autoStartedBySessionRef.current).forEach((sessionId) => {
      if (!activeSessionIds.has(sessionId)) {
        delete autoStartedBySessionRef.current[sessionId];
      }
    });

    const activeCampaignId = String(activeCampaign?._id || '').trim();
    const campaignSettings = activeCampaign?.settings as any;

    Object.values(sessions || {}).forEach((session) => {
      if (!session?.id) return;

      const sessionStatus = String(session?.status || '').toLowerCase();
      if (['ended', 'failed'].includes(sessionStatus)) return;
      const isSessionConnected = ['accepted', 'confirmed'].includes(sessionStatus);
      if (!isSessionConnected) return;
      const sessionDialTarget = String(session?.remoteNumber || session?.extension || '').trim();
      const isExtensionCallSession = isExtensionDialTarget(sessionDialTarget);
      if (isExtensionCallSession) return;

      if (session.transcriptionHasStarted !== 'stop') {
        autoStartedBySessionRef.current[session.id] = true;
        return;
      }
      if (autoStartedBySessionRef.current[session.id]) return;

      const sessionCampaignId = String(
        session?.campaignMetaData?.id || session?.liveCallData?.campaign_uuid || '',
      ).trim();
      const sessionForwardType = getHeaderFirstValue(session?.headers, 'x-forwardtype')
        .trim()
        .toUpperCase();
      const liveForwardType = String(session?.liveCallData?.forward_type || '')
        .trim()
        .toUpperCase();
      const liveCampaignType = String(session?.liveCallData?.campaign_type || '')
        .trim()
        .toUpperCase();
      const isCampaignCall = Boolean(
        sessionCampaignId ||
        sessionForwardType === 'CAMPAIGN' ||
        liveForwardType === 'CAMPAIGN' ||
        liveCampaignType,
      );
      const shouldUseActiveCampaignSettings = (() => {
        if (!isCampaignCall) return false;
        if (!activeCampaignId) return false;
        if (!sessionCampaignId) return true;
        return sessionCampaignId === activeCampaignId;
      })();

      const isCampaignSentimentMonitoringEnabled =
        shouldUseActiveCampaignSettings &&
        isTruthySettingValue(campaignSettings?.ai_call_monitoring);
      const isCampaignTranscriptionEnabled =
        shouldUseActiveCampaignSettings && isTruthySettingValue(campaignSettings?.transcription);
      const isCampaignBotEnabled =
        shouldUseActiveCampaignSettings &&
        (isTruthySettingValue(campaignSettings?.bot) ||
          isTruthySettingValue(campaignSettings?.bot?.enabled) ||
          isTruthySettingValue(campaignSettings?.ai_bot) ||
          isTruthySettingValue(campaignSettings?.ai_bot?.enabled) ||
          isTruthySettingValue(campaignSettings?.bot_enabled));

      const transcriptHeaderValue = getHeaderFirstValue(session?.headers, 'x-transcript');
      const sentimentHeaderValue = getHeaderFirstValue(session?.headers, 'x-sentimentmonitor');
      const isOutgoingCall = String(session?.direction || '').toLowerCase() === 'outgoing';

      const isAutomaticSentimentMonitoringEnabled =
        (isOutgoingCall
          ? isTruthySettingValue(user?.settings?.ai_call_monitoring)
          : isTruthyHeaderValue(sentimentHeaderValue)) || isCampaignSentimentMonitoringEnabled;
      const isAutomaticTranscriptionEnabled =
        (isOutgoingCall
          ? isTruthySettingValue(user?.settings?.transcription)
          : isTruthyHeaderValue(transcriptHeaderValue)) || isCampaignTranscriptionEnabled;

      const shouldForceAutomaticTranscription =
        isAutomaticSentimentMonitoringEnabled ||
        isAutomaticTranscriptionEnabled ||
        isCampaignBotEnabled;
      if (!shouldForceAutomaticTranscription) return;

      const requested = emitTranscriptionRequest({
        socketEventsManager,
        session,
        user,
        status: 'start',
        sentimentMonitoring: isAutomaticSentimentMonitoringEnabled,
        botEnabled: isCampaignBotEnabled,
      });
      // No socket, or a call whose id cannot be worked out: nothing was asked
      // for, so leave the status alone rather than showing a stream that is
      // not coming.
      if (!requested) return;

      handleTranscription(session, 'start');
      autoStartedBySessionRef.current[session.id] = true;
    });
  }, [
    activeCampaign?._id,
    activeCampaign?.settings,
    handleTranscription,
    sessions,
    socketEventsManager,
    user,
  ]);

  return null;
};

export default DialpadTranscriptManager;
