import { useEffect, useState } from 'react';
import { useDialpad } from '@/hooks/use-dialpad';
import {
  readLiveWebRtcQuality,
  type LiveWebRtcCallQuality,
  type WebRtcStatsBaseline,
} from '@/lib/webrtc-call-quality';

export const useLiveWebRtcQuality = (sessionId?: string | null) => {
  const { getSessionPeerConnection } = useDialpad();
  const [quality, setQuality] = useState<LiveWebRtcCallQuality | null>(null);

  useEffect(() => {
    if (!sessionId) {
      setQuality(null);
      return;
    }
    let cancelled = false;
    let baseline: WebRtcStatsBaseline | null = null;

    const sample = async () => {
      const peerConnection = getSessionPeerConnection(sessionId);
      if (!peerConnection || peerConnection.connectionState === 'closed') return;
      try {
        const next = await readLiveWebRtcQuality(peerConnection, baseline);
        baseline = next.baseline;
        if (!cancelled) setQuality(next.quality);
      } catch {
        if (!cancelled) setQuality(null);
      }
    };

    void sample();
    const timer = window.setInterval(() => void sample(), 2000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [getSessionPeerConnection, sessionId]);

  return quality;
};
