const assert = require('node:assert/strict');
const {
  microphoneConstraint,
  reconcileWebRtcAudioDevicePreferences,
} = require('./webrtc-audio-devices.build.cjs');
const {
  estimateMos,
  qualityBand,
  readLiveWebRtcQuality,
} = require('./webrtc-call-quality.build.cjs');

let passed = 0;
const test = async (name, fn) => {
  await fn();
  passed += 1;
  console.log(`  PASS  ${name}`);
};

const device = (kind, deviceId) => ({ kind, deviceId });

(async () => {
  await test('selected microphone becomes an exact WebRTC constraint', () => {
    assert.deepEqual(microphoneConstraint('mic-2'), { deviceId: { exact: 'mic-2' } });
    assert.equal(microphoneConstraint(''), true);
  });

  await test('unplugged devices fall back without changing devices still present', () => {
    const result = reconcileWebRtcAudioDevicePreferences(
      { inputId: 'missing-mic', outputId: 'speaker-1', ringerId: 'missing-speaker' },
      [device('audioinput', 'mic-1'), device('audiooutput', 'speaker-1')],
    );
    assert.deepEqual(result, { inputId: '', outputId: 'speaker-1', ringerId: '' });
  });

  await test('MOS estimate degrades as delay, jitter and loss increase', () => {
    const healthy = estimateMos(70, 8, 0.2);
    const poor = estimateMos(450, 120, 12);
    assert.ok(healthy > poor);
    assert.equal(qualityBand({ mos: healthy, jitterMs: 8, packetLossPct: 0.2, roundTripMs: 70 }), 'excellent');
    assert.equal(qualityBand({ mos: poor, jitterMs: 120, packetLossPct: 12, roundTripMs: 450 }), 'poor');
  });

  await test('getStats reader reports audio jitter, loss, RTT and bitrate deltas', async () => {
    const report = new Map([
      ['in', { type: 'inbound-rtp', kind: 'audio', packetsReceived: 95, packetsLost: 5, bytesReceived: 180000, jitter: 0.025 }],
      ['out', { type: 'outbound-rtp', kind: 'audio', bytesSent: 120000 }],
      ['remote', { type: 'remote-inbound-rtp', kind: 'audio', roundTripTime: 0.14 }],
    ]);
    const peerConnection = { getStats: async () => report };
    const result = await readLiveWebRtcQuality(peerConnection, {
      sampledAt: Date.now() - 2000,
      bytesReceived: 160000,
      bytesSent: 100000,
    });
    assert.equal(result.quality.jitterMs, 25);
    assert.equal(result.quality.packetLossPct, 5);
    assert.equal(result.quality.roundTripMs, 140);
    assert.ok(result.quality.inboundKbps > 70);
    assert.ok(result.quality.outboundKbps > 70);
  });

  console.log(`webrtc-readiness: ${passed} passed, 0 failed`);
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
