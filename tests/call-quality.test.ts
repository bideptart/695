import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bandForMos, readCallQuality, readQualityFigures } from '@/lib/call-quality';

test('the three bands use the agreed MOS boundaries', () => {
  assert.equal(bandForMos(4.5), 'good');
  assert.equal(bandForMos(4.01), 'good');
  assert.equal(bandForMos(4.0), 'fair');
  assert.equal(bandForMos(3.6), 'fair');
  assert.equal(bandForMos(3.59), 'poor');
});

test('an unmeasured call has no reading', () => {
  assert.equal(readCallQuality({}), null);
  assert.equal(readCallQuality({ mos: null, jitter_ms: 12 }), null);
  assert.equal(readCallQuality({ mos: '' }), null);
});

test('API values are read as numbers', () => {
  assert.deepEqual(
    readQualityFigures({
      mos: '4.13',
      jitter_ms: '310.50',
      packet_loss_pct: 1.67,
      quality_percentage: '83.00',
    }),
    { mos: 4.13, jitterMs: 310.5, packetLossPct: 1.67, qualityPct: 83 },
  );
});

test('loss is preferred as the likely cause of a poor call', () => {
  const quality = readCallQuality({
    mos: 3.1,
    jitter_ms: 25.4,
    packet_loss_pct: 2.95,
    quality_percentage: 60,
  });
  assert.ok(quality);
  assert.equal(quality.band, 'poor');
  assert.match(quality.likelyCause, /Packets went missing/);
});

test('jitter is identified when loss is clean', () => {
  const quality = readCallQuality({ mos: 3.8, jitter_ms: 155.12, packet_loss_pct: 0.3 });
  assert.ok(quality);
  assert.equal(quality.band, 'fair');
  assert.match(quality.likelyCause, /arrived unevenly/);
});
