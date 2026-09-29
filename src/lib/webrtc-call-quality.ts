export type LiveWebRtcQualityBand = 'excellent' | 'good' | 'fair' | 'poor' | 'unknown';

export type LiveWebRtcCallQuality = {
  sampledAt: number;
  jitterMs: number | null;
  packetLossPct: number | null;
  roundTripMs: number | null;
  inboundKbps: number | null;
  outboundKbps: number | null;
  mos: number | null;
  band: LiveWebRtcQualityBand;
};

export type WebRtcStatsBaseline = {
  sampledAt: number;
  bytesReceived: number;
  bytesSent: number;
};

const finiteOrNull = (value: unknown): number | null => {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const roundNullable = (value: number | null, digits: number) =>
  value === null ? null : Number(Number(value).toFixed(digits));

export const estimateMos = (
  roundTripMs: number | null,
  jitterMs: number | null,
  packetLossPct: number | null,
): number | null => {
  if (roundTripMs === null && jitterMs === null && packetLossPct === null) return null;
  const oneWayDelay = (roundTripMs ?? 0) / 2 + (jitterMs ?? 0) * 2 + 10;
  const delayImpairment = oneWayDelay < 177.3 ? 0.024 * oneWayDelay : 0.134 * oneWayDelay - 19.8;
  const loss = clamp(packetLossPct ?? 0, 0, 100);
  const equipmentImpairment = 20 * Math.log10(1 + loss);
  const r = clamp(93.2 - delayImpairment - equipmentImpairment, 0, 100);
  const mos = 1 + 0.035 * r + 0.000007 * r * (r - 60) * (100 - r);
  return Number(clamp(mos, 1, 4.5).toFixed(2));
};

export const qualityBand = (quality: Pick<LiveWebRtcCallQuality, 'mos' | 'jitterMs' | 'packetLossPct' | 'roundTripMs'>): LiveWebRtcQualityBand => {
  if (quality.mos === null) return 'unknown';
  if (
    quality.mos >= 4.1 &&
    (quality.jitterMs ?? 0) < 40 &&
    (quality.packetLossPct ?? 0) < 2 &&
    (quality.roundTripMs ?? 0) < 125
  ) return 'excellent';
  if (quality.mos >= 3.8 && (quality.packetLossPct ?? 0) < 3) return 'good';
  if (quality.mos >= 3.3 && (quality.packetLossPct ?? 0) < 5) return 'fair';
  return 'poor';
};

export const readLiveWebRtcQuality = async (
  peerConnection: RTCPeerConnection,
  baseline?: WebRtcStatsBaseline | null,
): Promise<{ quality: LiveWebRtcCallQuality; baseline: WebRtcStatsBaseline }> => {
  const report = await peerConnection.getStats();
  let packetsReceived = 0;
  let packetsLost = 0;
  let bytesReceived = 0;
  let bytesSent = 0;
  let jitterMs: number | null = null;
  let roundTripMs: number | null = null;

  report.forEach((stat: any) => {
    const isAudio = stat.kind === 'audio' || stat.mediaType === 'audio';
    if (stat.type === 'inbound-rtp' && isAudio && !stat.isRemote) {
      packetsReceived += Number(stat.packetsReceived || 0);
      packetsLost += Number(stat.packetsLost || 0);
      bytesReceived += Number(stat.bytesReceived || 0);
      const jitter = finiteOrNull(stat.jitter);
      if (jitter !== null) jitterMs = jitter * 1000;
    }
    if (stat.type === 'outbound-rtp' && isAudio && !stat.isRemote) {
      bytesSent += Number(stat.bytesSent || 0);
    }
    if (stat.type === 'remote-inbound-rtp' && isAudio) {
      const rtt = finiteOrNull(stat.roundTripTime);
      if (rtt !== null) roundTripMs = rtt * 1000;
    }
    if (stat.type === 'candidate-pair' && (stat.nominated || stat.selected)) {
      const rtt = finiteOrNull(stat.currentRoundTripTime);
      if (roundTripMs === null && rtt !== null) roundTripMs = rtt * 1000;
    }
  });

  const sampledAt = Date.now();
  const nextBaseline = { sampledAt, bytesReceived, bytesSent };
  const elapsedSeconds = baseline ? Math.max(0.001, (sampledAt - baseline.sampledAt) / 1000) : 0;
  const inboundKbps = baseline
    ? Math.max(0, ((bytesReceived - baseline.bytesReceived) * 8) / elapsedSeconds / 1000)
    : null;
  const outboundKbps = baseline
    ? Math.max(0, ((bytesSent - baseline.bytesSent) * 8) / elapsedSeconds / 1000)
    : null;
  const packetTotal = packetsReceived + packetsLost;
  const packetLossPct = packetTotal > 0 ? (packetsLost / packetTotal) * 100 : null;
  const mos = estimateMos(roundTripMs, jitterMs, packetLossPct);
  const core = { mos, jitterMs, packetLossPct, roundTripMs };

  return {
    baseline: nextBaseline,
    quality: {
      sampledAt,
      jitterMs: roundNullable(jitterMs, 1),
      packetLossPct: roundNullable(packetLossPct, 2),
      roundTripMs: roundNullable(roundTripMs, 1),
      inboundKbps: roundNullable(inboundKbps, 1),
      outboundKbps: roundNullable(outboundKbps, 1),
      mos,
      band: qualityBand(core),
    },
  };
};
