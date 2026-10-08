import { CLEAR_TIMEOUT, SET_TIMEOUT, TIMEOUT_TICK, timerWorkerScript } from './virtual-background/TimerWorker';
import type { VideoAdjustments } from '@/lib/meeting-media-prefs';

/*
 * Picture adjustments for the outgoing camera ("Video Enhancements" in the
 * join popup): auto lighting, low-light lift, touch-up smoothing and the
 * manual sliders. Draws each frame through a canvas filter; frames are paced
 * by a worker timer so they keep coming while the tab is in the background
 * (rAF stops there). Follows the effect contract JitsiLocalTrack.setEffect
 * expects: startEffect(stream) -> stream, stopEffect(), isEnabled(track).
 */

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export class VideoAdjustEffect {
  private getAdjustments: () => VideoAdjustments;
  private video: HTMLVideoElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private probe: CanvasRenderingContext2D | null = null;
  private worker: Worker | null = null;
  private frameMs = 33;
  private frame = 0;
  /** Smoothed gain from the measured scene brightness (auto lighting). */
  private gain = 1;
  private sceneLuma = 128;

  constructor(getAdjustments: () => VideoAdjustments) {
    this.getAdjustments = getAdjustments;
  }

  isEnabled(track: any) {
    return Boolean(track?.isVideoTrack?.() ?? track?.getType?.() === 'video');
  }

  startEffect(stream: MediaStream) {
    const settings = stream.getVideoTracks()[0]?.getSettings?.() || {};
    const width = Number(settings.width) || 1280;
    const height = Number(settings.height) || 720;
    const fps = clamp(Number(settings.frameRate) || 30, 10, 30);
    this.frameMs = Math.round(1000 / fps);

    this.video = document.createElement('video');
    this.video.muted = true;
    this.video.playsInline = true;
    this.video.autoplay = true;
    this.video.srcObject = stream;
    void this.video.play().catch(() => null);

    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;
    this.ctx = this.canvas.getContext('2d');

    const probeCanvas = document.createElement('canvas');
    probeCanvas.width = 32;
    probeCanvas.height = 18;
    this.probe = probeCanvas.getContext('2d', { willReadFrequently: true });

    this.worker = new Worker(timerWorkerScript, { name: 'Video adjust worker' });
    this.worker.onmessage = (event) => {
      if (event.data.id !== TIMEOUT_TICK) return;
      this.draw();
      this.worker?.postMessage({ id: SET_TIMEOUT, timeMs: this.frameMs });
    };
    this.worker.postMessage({ id: SET_TIMEOUT, timeMs: this.frameMs });

    return this.canvas.captureStream(fps);
  }

  stopEffect() {
    try {
      this.worker?.postMessage({ id: CLEAR_TIMEOUT });
      this.worker?.terminate();
    } catch {
      // already gone
    }
    this.worker = null;
    if (this.video) this.video.srcObject = null;
    this.video = null;
    this.canvas = null;
    this.ctx = null;
    this.probe = null;
  }

  /** Average brightness (0-255) of a tiny copy of the frame, every ~half second. */
  private measure() {
    if (!this.probe || !this.video) return;
    try {
      this.probe.drawImage(this.video, 0, 0, 32, 18);
      const { data } = this.probe.getImageData(0, 0, 32, 18);
      let sum = 0;
      for (let i = 0; i < data.length; i += 4) sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      this.sceneLuma = sum / (data.length / 4);
    } catch {
      // frame not ready yet
    }
  }

  private draw() {
    const { ctx, canvas, video } = this;
    if (!ctx || !canvas || !video || video.readyState < 2) return;
    const a = this.getAdjustments();

    if (this.frame++ % 15 === 0 && (a.autoLighting || a.lowLight)) this.measure();
    // Ease towards a mid-grey scene, gently, so the picture never pumps.
    const target = a.autoLighting ? clamp(118 / Math.max(this.sceneLuma, 1), 0.85, 1.6) : 1;
    this.gain += (target - this.gain) * 0.08;
    const lowLift = a.lowLight && this.sceneLuma < 95 ? 1.18 : 1;

    const brightness = this.gain * lowLift * (1 + a.brightness / 100 + a.exposure / 125);
    const contrast = 1 + a.contrast / 100 + (a.autoLighting ? 0.04 : 0) + Math.max(0, a.sharpness) / 400;
    const saturation = 1 + a.saturation / 100;
    const warmth = a.warmth > 0 ? ` sepia(${(a.warmth / 250).toFixed(3)})` : '';
    const cool = a.warmth < 0 ? ` hue-rotate(${(a.warmth * 0.25).toFixed(1)}deg)` : '';
    const base = `brightness(${brightness.toFixed(3)}) contrast(${contrast.toFixed(3)}) saturate(${saturation.toFixed(3)})${warmth}${cool}`;

    ctx.globalAlpha = 1;
    ctx.filter = base;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    // Touch-up: blend a softened copy over the frame.
    const smooth = Math.max(a.touchUp ? 0.3 : 0, a.appearance * 0.12, (a.smoothness / 100) * 0.55);
    if (smooth > 0.01) {
      ctx.globalAlpha = smooth;
      ctx.filter = `${base} blur(${(1.5 + smooth * 2).toFixed(2)}px)`;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      ctx.globalAlpha = 1;
    }
    ctx.filter = 'none';
  }
}

/** Runs several camera effects in a row (e.g. background, then adjustments). */
export class CompositeVideoEffect {
  private effects: any[];
  private started: any[] = [];

  constructor(effects: any[]) {
    this.effects = effects.filter(Boolean);
  }

  isEnabled(track: any) {
    return this.effects.every((e) => (typeof e.isEnabled === 'function' ? e.isEnabled(track) : true));
  }

  startEffect(stream: MediaStream) {
    let current = stream;
    this.started = [];
    for (const effect of this.effects) {
      current = effect.startEffect(current);
      this.started.push(effect);
    }
    return current;
  }

  stopEffect() {
    for (const effect of [...this.started].reverse()) {
      try {
        effect.stopEffect();
      } catch {
        // keep stopping the rest
      }
    }
    this.started = [];
  }
}
