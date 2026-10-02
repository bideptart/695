import { handleAlert } from '@/lib/utils';
import { mediaUploadUrl, saveMeetingRecordingWebhook } from '@/services/api';
import {
  CLEAR_TIMEOUT,
  SET_TIMEOUT,
  TIMEOUT_TICK,
  timerWorkerScript,
} from '@/services/jitsi/virtual-background/TimerWorker';
import { createElement, useSyncExternalStore } from 'react';

/*
 * Meeting recording made in the host's own browser.
 *
 * The Jitsi deployment has no Jibri, so Jicofo answers every recording request
 * with item-not-found. Instead the host's browser composes the meeting itself:
 * every participant's camera (and a screen share, if any) is drawn onto an
 * offscreen 1280x720 canvas with names and a REC watermark, and the sound is
 * every remote participant's audio mixed with the host's microphone through
 * WebAudio. Nothing is captured from the screen, so there is no share picker
 * and no "sharing this tab" bar. The draw loop is paced by a worker timer so
 * it keeps going while the tab is in the background.
 *
 * When it stops, the file is uploaded to media (type video_recording) and
 * linked to the meeting through the save-recording webhook, which is what the
 * Recordings list reads. If any of that fails the file is handed to the person
 * as a download, so a recording is never silently lost.
 */

export type BrowserRecordingResult = {
  blob: Blob;
  durationSeconds: number;
  mime: string;
};

export type RecordingParticipant = {
  id: string;
  name: string;
  /* Camera stream; drawn only while cameraMuted is false and it has frames. */
  camera?: MediaStream | null;
  cameraMuted?: boolean;
};

export type RecordingSources = {
  meetingName?: string;
  participants: RecordingParticipant[];
  /* Whoever is sharing a screen right now (local or remote). */
  screenShare?: { id: string; name: string; stream: MediaStream } | null;
  /* Remote participants' audio; the local mic comes from getMicTrack. */
  audioStreams: Array<{ id: string; stream: MediaStream }>;
};

export type BrowserRecorderOptions = {
  /* Read every frame, so joins/leaves, track swaps and mutes are followed. */
  getSources: () => RecordingSources;
  /* The current local microphone track (a device switch replaces it). */
  getMicTrack?: () => MediaStreamTrack | null | undefined;
  /* The recorder failed on its own; stop() has already been called. */
  onEnded?: () => void;
};

export const RECORDING_MIME_CANDIDATES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
];

export const RECORDING_WIDTH = 1280;
export const RECORDING_HEIGHT = 720;
const FPS = 25;
const FRAME_MS = Math.round(1000 / FPS);
/* Audio sources are re-checked every this many frames (~0.5 s). */
const AUDIO_SYNC_FRAMES = 12;
const STOP_TIMEOUT_MS = 5000;

export const pickRecordingMime = () => {
  if (typeof MediaRecorder === 'undefined') return '';
  return (
    RECORDING_MIME_CANDIDATES.find((type) => {
      try {
        return MediaRecorder.isTypeSupported(type);
      } catch {
        return false;
      }
    }) || ''
  );
};

export const isBrowserRecordingSupported = () =>
  typeof window !== 'undefined' &&
  typeof document !== 'undefined' &&
  typeof MediaRecorder !== 'undefined' &&
  typeof Worker !== 'undefined' &&
  typeof HTMLCanvasElement !== 'undefined' &&
  typeof HTMLCanvasElement.prototype.captureStream === 'function' &&
  typeof (window.AudioContext || (window as any).webkitAudioContext) !== 'undefined';

const isLive = (track?: MediaStreamTrack | null): track is MediaStreamTrack =>
  Boolean(track && track.readyState === 'live');

const liveVideoTrack = (stream?: MediaStream | null) => {
  const track = stream?.getVideoTracks?.()[0];
  return isLive(track) ? track : null;
};

/* ------------------------------------------------------------------------ */
/* Layout and drawing                                                        */
/* ------------------------------------------------------------------------ */

export type Rect = { x: number; y: number; w: number; h: number };

const PAD = 16;
const GAP = 12;
const STRIP_W = 240;

export const gridShape = (count: number) => {
  if (count <= 1) return { cols: 1, rows: 1 };
  if (count === 2) return { cols: 2, rows: 1 };
  if (count <= 4) return { cols: 2, rows: 2 };
  if (count <= 6) return { cols: 3, rows: 2 };
  if (count <= 9) return { cols: 3, rows: 3 };
  return { cols: 4, rows: Math.ceil(count / 4) };
};

/* Largest 16:9 box inside a cell, centred. */
const fit169 = (cell: Rect): Rect => {
  let w = cell.w;
  let h = (w * 9) / 16;
  if (h > cell.h) {
    h = cell.h;
    w = (h * 16) / 9;
  }
  return { x: cell.x + (cell.w - w) / 2, y: cell.y + (cell.h - h) / 2, w, h };
};

/* An even grid of equal 16:9 tiles, centred as a block; an incomplete last
   row is centred too. */
export const gridLayout = (count: number, area: Rect): Rect[] => {
  if (count <= 0) return [];
  const { cols, rows } = gridShape(count);
  const cell = fit169({
    x: 0,
    y: 0,
    w: (area.w - (cols - 1) * GAP) / cols,
    h: (area.h - (rows - 1) * GAP) / rows,
  });
  const blockW = cols * cell.w + (cols - 1) * GAP;
  const blockH = rows * cell.h + (rows - 1) * GAP;
  const left = area.x + (area.w - blockW) / 2;
  const top = area.y + (area.h - blockH) / 2;
  const rects: Rect[] = [];
  for (let i = 0; i < count; i += 1) {
    const row = Math.floor(i / cols);
    const inRow = row === rows - 1 ? count - row * cols : cols;
    const rowOffset = ((cols - inRow) * (cell.w + GAP)) / 2;
    rects.push({
      x: left + rowOffset + (i % cols) * (cell.w + GAP),
      y: top + row * (cell.h + GAP),
      w: cell.w,
      h: cell.h,
    });
  }
  return rects;
};

/* Screen share on the left, a strip of camera tiles on the right. */
export const shareLayout = (count: number) => {
  const stage: Rect = {
    x: PAD,
    y: PAD,
    w: RECORDING_WIDTH - PAD * 2 - GAP - STRIP_W,
    h: RECORDING_HEIGHT - PAD * 2,
  };
  const tileH = (STRIP_W * 9) / 16;
  const fits = Math.max(1, Math.floor((stage.h + GAP) / (tileH + GAP)));
  const shown = Math.min(count, fits);
  const total = shown * tileH + (shown - 1) * GAP;
  const top = PAD + Math.max(0, (stage.h - total) / 2);
  const tiles: Rect[] = [];
  for (let i = 0; i < shown; i += 1) {
    tiles.push({ x: stage.x + stage.w + GAP, y: top + i * (tileH + GAP), w: STRIP_W, h: tileH });
  }
  return { stage, tiles, fits };
};

const roundRect = (ctx: CanvasRenderingContext2D, r: Rect, radius: number) => {
  const rad = Math.min(radius, r.w / 2, r.h / 2);
  ctx.beginPath();
  ctx.moveTo(r.x + rad, r.y);
  ctx.arcTo(r.x + r.w, r.y, r.x + r.w, r.y + r.h, rad);
  ctx.arcTo(r.x + r.w, r.y + r.h, r.x, r.y + r.h, rad);
  ctx.arcTo(r.x, r.y + r.h, r.x, r.y, rad);
  ctx.arcTo(r.x, r.y, r.x + r.w, r.y, rad);
  ctx.closePath();
};

const hueOf = (text: string) => {
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) hash = (hash * 31 + text.charCodeAt(i)) | 0;
  return Math.abs(hash) % 360;
};

const initialsOf = (name: string) => {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return '?';
  const first = parts[0][0] || '';
  const last = parts.length > 1 ? parts[parts.length - 1][0] || '' : '';
  return (first + last).toUpperCase();
};

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';

const fitText = (ctx: CanvasRenderingContext2D, text: string, maxW: number) => {
  if (ctx.measureText(text).width <= maxW) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxW) out = out.slice(0, -1);
  return `${out}…`;
};

const formatElapsed = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${pad(m)}:${pad(s % 60)}`;
};

const hasFrame = (video?: HTMLVideoElement | null): video is HTMLVideoElement =>
  Boolean(video && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0);

/* Draws `video` into `r`: cover crops to fill, contain letterboxes. */
const drawVideo = (
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  r: Rect,
  mode: 'cover' | 'contain',
) => {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const scale = mode === 'cover' ? Math.max(r.w / vw, r.h / vh) : Math.min(r.w / vw, r.h / vh);
  const dw = vw * scale;
  const dh = vh * scale;
  if (mode === 'cover') {
    const sw = r.w / scale;
    const sh = r.h / scale;
    ctx.drawImage(video, (vw - sw) / 2, (vh - sh) / 2, sw, sh, r.x, r.y, r.w, r.h);
  } else {
    ctx.drawImage(video, r.x + (r.w - dw) / 2, r.y + (r.h - dh) / 2, dw, dh);
  }
};

const drawLabel = (ctx: CanvasRenderingContext2D, r: Rect, text: string, small: boolean) => {
  const size = small ? 12 : r.h < 200 ? 14 : 16;
  ctx.font = `600 ${size}px ${FONT}`;
  const padX = small ? 6 : 8;
  const label = fitText(ctx, text, r.w - 16 - padX * 2);
  const w = ctx.measureText(label).width + padX * 2;
  const h = size + (small ? 8 : 10);
  const box = { x: r.x + 8, y: r.y + r.h - h - 8, w, h };
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  roundRect(ctx, box, h / 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(label, box.x + padX, box.y + h / 2 + 1);
};

const drawAvatar = (ctx: CanvasRenderingContext2D, r: Rect, name: string) => {
  const radius = Math.max(14, Math.min(r.w, r.h) * 0.2);
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2 - (r.h > 120 ? 8 : 0);
  ctx.fillStyle = `hsl(${hueOf(name)}, 45%, 42%)`;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = `600 ${Math.round(radius * 0.8)}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(initialsOf(name), cx, cy + 1);
};

/* ------------------------------------------------------------------------ */
/* Recorder                                                                  */
/* ------------------------------------------------------------------------ */

export class BrowserMeetingRecorder {
  private options: BrowserRecorderOptions;
  private ctx: CanvasRenderingContext2D | null = null;
  private canvasStream: MediaStream | null = null;
  private canvasTrack: (MediaStreamTrack & { requestFrame?: () => void }) | null = null;
  private videos = new Map<string, HTMLVideoElement>();
  private worker: Worker | null = null;
  private frame = 0;
  private audioContext: AudioContext | null = null;
  private destination: MediaStreamAudioDestinationNode | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private micTrackId = '';
  private remoteSources = new Map<string, MediaStreamAudioSourceNode>();
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private mime = '';
  private startedAt = 0;
  private stoppedAt = 0;
  private stopPromise: Promise<BrowserRecordingResult> | null = null;

  constructor(options: BrowserRecorderOptions) {
    this.options = options;
  }

  get isRecording() {
    return Boolean(this.recorder) && !this.stopPromise;
  }

  get elapsedSeconds() {
    if (!this.startedAt) return 0;
    return Math.max(0, ((this.stoppedAt || performance.now()) - this.startedAt) / 1000);
  }

  async start() {
    if (this.recorder) throw new Error('Recording is already running');
    if (!isBrowserRecordingSupported()) {
      throw new Error(
        'This browser cannot record meetings. Please update it or use another browser.',
      );
    }

    try {
      const canvas = document.createElement('canvas');
      canvas.width = RECORDING_WIDTH;
      canvas.height = RECORDING_HEIGHT;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('the browser could not create a drawing surface');
      this.ctx = ctx;
      this.startedAt = performance.now();
      this.draw();

      /* captureStream(0) + requestFrame() after each draw gives exactly one
         frame per tick; browsers without requestFrame capture at FPS. */
      let stream = canvas.captureStream(0);
      let track = stream.getVideoTracks()[0] as any;
      if (!track || typeof track.requestFrame !== 'function') {
        stream.getTracks().forEach((t) => t.stop());
        stream = canvas.captureStream(FPS);
        track = stream.getVideoTracks()[0];
      }
      if (!track) throw new Error('the browser could not record the meeting picture');
      this.canvasStream = stream;
      this.canvasTrack = track;
      this.canvasTrack?.requestFrame?.();

      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      this.audioContext = new AudioCtx();
      try {
        await this.audioContext.resume();
      } catch {
        // A context that cannot resume yet still records once it does.
      }
      this.destination = this.audioContext.createMediaStreamDestination();
      this.syncAudio();

      const mixedAudio = this.destination.stream.getAudioTracks()[0];
      const recordStream = new MediaStream([track, ...(mixedAudio ? [mixedAudio] : [])]);

      this.mime = pickRecordingMime();
      this.chunks = [];
      this.recorder = new MediaRecorder(recordStream, {
        ...(this.mime ? { mimeType: this.mime } : {}),
        // 1.2 Mbps is plenty for 720p meeting video and halves the upload
        // (about 9 MB a minute), so a recording is saved before people leave.
        videoBitsPerSecond: 1_200_000,
        audioBitsPerSecond: 128_000,
      });
      this.mime = this.recorder.mimeType || this.mime || 'video/webm';
      this.recorder.ondataavailable = (event) => {
        if (event.data && event.data.size) this.chunks.push(event.data);
      };
      this.recorder.onerror = (event: any) => {
        console.error('Browser recording failed', event?.error || event);
        void this.stop().finally(() => this.options.onEnded?.());
      };

      /* A worker timer is not throttled in background tabs, unlike
         setInterval/requestAnimationFrame on the page. */
      this.worker = new Worker(timerWorkerScript, { name: 'Meeting recording timer' });
      this.worker.onmessage = (event: MessageEvent) => {
        if (event.data?.id !== TIMEOUT_TICK || !this.worker) return;
        this.tick();
        this.worker?.postMessage({ id: SET_TIMEOUT, timeMs: FRAME_MS });
      };

      this.recorder.start(1000);
      this.startedAt = performance.now();
      this.worker.postMessage({ id: SET_TIMEOUT, timeMs: FRAME_MS });
    } catch (err) {
      this.teardown();
      throw err;
    }
  }

  /* Stops once; every later call receives the same result. */
  stop(): Promise<BrowserRecordingResult> {
    if (this.stopPromise) return this.stopPromise;
    const recorder = this.recorder;
    this.stopPromise = new Promise<BrowserRecordingResult>((resolve) => {
      let done = false;
      const finish = async () => {
        if (done) return;
        done = true;
        if (!this.stoppedAt) this.stoppedAt = performance.now();
        const durationMs = Math.max(0, this.stoppedAt - this.startedAt);
        const mime = this.mime || 'video/webm';
        this.teardown();
        let blob = new Blob(this.chunks, { type: mime });
        this.chunks = [];
        try {
          blob = await fixWebmDuration(blob, durationMs);
        } catch (err) {
          console.warn('Could not write the recording duration', err);
        }
        resolve({ blob, durationSeconds: Math.round(durationMs / 1000), mime });
      };

      this.stoppedAt = performance.now();
      if (!recorder || recorder.state === 'inactive') {
        void finish();
        return;
      }
      recorder.addEventListener('stop', () => void finish(), { once: true });
      window.setTimeout(() => void finish(), STOP_TIMEOUT_MS);
      try {
        recorder.stop();
      } catch {
        void finish();
      }
    });
    return this.stopPromise;
  }

  private tick() {
    this.frame += 1;
    try {
      this.draw();
      this.canvasTrack?.requestFrame?.();
    } catch (err) {
      if (this.frame % (FPS * 10) === 1) console.warn('Recording frame failed', err);
    }
    if (this.frame % AUDIO_SYNC_FRAMES === 0) this.syncAudio();
  }

  private readSources(): RecordingSources {
    try {
      return this.options.getSources() || { participants: [], audioStreams: [] };
    } catch {
      return { participants: [], audioStreams: [] };
    }
  }

  /* One hidden <video> per live video track, created and dropped as tracks
     come and go. */
  private videoFor(stream?: MediaStream | null): HTMLVideoElement | null {
    const track = liveVideoTrack(stream);
    if (!track) return null;
    let video = this.videos.get(track.id);
    if (!video) {
      video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.autoplay = true;
      video.srcObject = new MediaStream([track]);
      void video.play().catch(() => undefined);
      this.videos.set(track.id, video);
    }
    return video;
  }

  private releaseVideos(keep: Set<string>) {
    this.videos.forEach((video, id) => {
      if (keep.has(id)) return;
      video.pause();
      video.srcObject = null;
      this.videos.delete(id);
    });
  }

  private draw() {
    const ctx = this.ctx;
    if (!ctx) return;
    const sources = this.readSources();
    const participants = sources.participants || [];
    const used = new Set<string>();
    const videoOf = (stream?: MediaStream | null) => {
      const video = this.videoFor(stream);
      const id = liveVideoTrack(stream)?.id;
      if (id) used.add(id);
      return video;
    };

    ctx.fillStyle = '#0f1115';
    ctx.fillRect(0, 0, RECORDING_WIDTH, RECORDING_HEIGHT);

    const drawTile = (p: RecordingParticipant, r: Rect, small: boolean) => {
      ctx.save();
      roundRect(ctx, r, small ? 8 : 12);
      ctx.clip();
      ctx.fillStyle = '#1f232b';
      ctx.fillRect(r.x, r.y, r.w, r.h);
      const video = p.cameraMuted ? null : videoOf(p.camera);
      if (hasFrame(video)) drawVideo(ctx, video, r, 'cover');
      else drawAvatar(ctx, r, p.name);
      ctx.restore();
      drawLabel(ctx, r, p.name, small);
    };

    const share = sources.screenShare;
    const shareVideo = share ? videoOf(share.stream) : null;
    if (share && shareVideo) {
      const { stage, tiles, fits } = shareLayout(participants.length);
      ctx.save();
      roundRect(ctx, stage, 12);
      ctx.clip();
      ctx.fillStyle = '#000000';
      ctx.fillRect(stage.x, stage.y, stage.w, stage.h);
      if (hasFrame(shareVideo)) drawVideo(ctx, shareVideo, stage, 'contain');
      ctx.restore();
      drawLabel(ctx, stage, `${share.name} is presenting`, false);
      const overflow = participants.length > fits;
      tiles.forEach((r, i) => {
        if (overflow && i === tiles.length - 1) {
          this.drawMore(ctx, r, participants.length - i, true);
        } else if (participants[i]) {
          drawTile(participants[i], r, true);
        }
      });
    } else {
      const MAX = 16;
      const shown = participants.length > MAX ? MAX : participants.length;
      const rects = gridLayout(shown, {
        x: PAD,
        y: PAD,
        w: RECORDING_WIDTH - PAD * 2,
        h: RECORDING_HEIGHT - PAD * 2,
      });
      rects.forEach((r, i) => {
        if (participants.length > MAX && i === MAX - 1) {
          this.drawMore(ctx, r, participants.length - i, r.h < 200);
        } else {
          drawTile(participants[i], r, r.h < 200);
        }
      });
    }

    this.drawWatermark(ctx, sources.meetingName || '');
    this.releaseVideos(used);
  }

  private drawMore(ctx: CanvasRenderingContext2D, r: Rect, count: number, small: boolean) {
    ctx.save();
    roundRect(ctx, r, small ? 8 : 12);
    ctx.fillStyle = '#2a2f3a';
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = `600 ${small ? 18 : 24}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`+${count} more`, r.x + r.w / 2, r.y + r.h / 2);
    ctx.restore();
  }

  private drawWatermark(ctx: CanvasRenderingContext2D, meetingName: string) {
    ctx.save();
    ctx.font = `600 14px ${FONT}`;
    const title = fitText(ctx, meetingName, 360);
    const text = `REC  ${title ? `${title}  ·  ` : ''}${formatElapsed(this.elapsedSeconds)}`;
    const w = ctx.measureText(text).width + 40;
    const box = { x: RECORDING_WIDTH - PAD - 8 - w, y: PAD + 8, w, h: 28 };
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    roundRect(ctx, box, 14);
    ctx.fill();
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(box.x + 16, box.y + 14, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, box.x + 28, box.y + 15);
    ctx.restore();
  }

  private syncAudio() {
    this.syncMic();
    this.syncRemoteAudio();
  }

  private syncMic() {
    const ctx = this.audioContext;
    const dest = this.destination;
    if (!ctx || !dest) return;
    let track: MediaStreamTrack | null | undefined = null;
    try {
      track = this.options.getMicTrack?.();
    } catch {
      track = null;
    }
    const nextId = isLive(track) ? track.id : '';
    if (nextId === this.micTrackId) return;
    try {
      this.micSource?.disconnect();
    } catch {
      // Already disconnected.
    }
    this.micSource = null;
    this.micTrackId = nextId;
    if (!isLive(track)) return;
    try {
      /* A muted Jitsi mic is a disabled track, which WebAudio reads as
         silence, so mute needs no extra handling. */
      this.micSource = ctx.createMediaStreamSource(new MediaStream([track]));
      this.micSource.connect(dest);
    } catch (err) {
      console.warn('Could not add the microphone to the recording', err);
      this.micTrackId = '';
    }
  }

  private syncRemoteAudio() {
    const ctx = this.audioContext;
    const dest = this.destination;
    if (!ctx || !dest) return;
    const live = new Map<string, MediaStream>();
    (this.readSources().audioStreams || []).forEach(({ stream }) => {
      const track = stream?.getAudioTracks?.()[0];
      if (stream && isLive(track)) live.set(track.id, stream);
    });
    this.remoteSources.forEach((node, id) => {
      if (live.has(id)) return;
      try {
        node.disconnect();
      } catch {
        // Already disconnected.
      }
      this.remoteSources.delete(id);
    });
    live.forEach((stream, id) => {
      if (this.remoteSources.has(id)) return;
      try {
        const node = ctx.createMediaStreamSource(stream);
        node.connect(dest);
        this.remoteSources.set(id, node);
      } catch (err) {
        console.warn('Could not add a remote voice to the recording', err);
      }
    });
  }

  private teardown() {
    if (this.worker) {
      try {
        this.worker.postMessage({ id: CLEAR_TIMEOUT });
        this.worker.terminate();
      } catch {
        // ignore
      }
      this.worker = null;
    }
    this.releaseVideos(new Set());
    try {
      this.micSource?.disconnect();
    } catch {
      // ignore
    }
    this.micSource = null;
    this.remoteSources.forEach((node) => {
      try {
        node.disconnect();
      } catch {
        // ignore
      }
    });
    this.remoteSources.clear();
    this.canvasStream?.getTracks().forEach((track) => track.stop());
    this.canvasStream = null;
    this.canvasTrack = null;
    this.ctx = null;
    this.destination?.stream.getTracks().forEach((track) => track.stop());
    this.destination = null;
    const ctx = this.audioContext;
    this.audioContext = null;
    if (ctx && ctx.state !== 'closed') void ctx.close().catch(() => undefined);
  }
}

/* ------------------------------------------------------------------------ */
/* WebM duration                                                             */
/* ------------------------------------------------------------------------ */

/*
 * MediaRecorder writes a live WebM: the Segment has an unknown size and the
 * Info element has no Duration, so players show no length and cannot seek
 * until they have read the whole file. This writes the Duration into the
 * header (the same fix fix-webm-duration applies). Only the first bytes of
 * the file are touched; on anything unexpected the original blob is kept.
 */
const ID_SEGMENT = 0x18538067;
const ID_INFO = 0x1549a966;
const ID_SEEKHEAD = 0x114d9b74;
const ID_TIMECODE_SCALE = 0x2ad7b1;
const ID_DURATION = 0x4489;
const ID_CLUSTER = 0x1f43b675;
const ID_TRACKS = 0x1654ae6b;

type Vint = { value: number; length: number; unknown: boolean };

const readId = (bytes: Uint8Array, pos: number): Vint | null => {
  const first = bytes[pos];
  if (first === undefined || first === 0) return null;
  let length = 1;
  while (length <= 4 && !(first & (0x80 >> (length - 1)))) length += 1;
  if (length > 4 || pos + length > bytes.length) return null;
  let value = 0;
  for (let i = 0; i < length; i += 1) value = value * 256 + bytes[pos + i];
  return { value, length, unknown: false };
};

const readSize = (bytes: Uint8Array, pos: number): Vint | null => {
  const first = bytes[pos];
  if (first === undefined || first === 0) return null;
  let length = 1;
  while (length <= 8 && !(first & (0x80 >> (length - 1)))) length += 1;
  if (length > 8 || pos + length > bytes.length) return null;
  let value = first & (0xff >> length);
  let allOnes = value === 0xff >> length;
  for (let i = 1; i < length; i += 1) {
    value = value * 256 + bytes[pos + i];
    if (bytes[pos + i] !== 0xff) allOnes = false;
  }
  return { value, length, unknown: allOnes };
};

const encodeSize8 = (value: number) => {
  const out = new Uint8Array(8);
  out[0] = 0x01;
  let rest = value;
  for (let i = 7; i >= 1; i -= 1) {
    out[i] = rest % 256;
    rest = Math.floor(rest / 256);
  }
  return out;
};

export const patchWebmDuration = (head: Uint8Array, durationMs: number): Uint8Array | null => {
  if (!(durationMs > 0)) return null;
  // EBML header, then the Segment.
  const ebml = readId(head, 0);
  if (!ebml || ebml.value !== 0x1a45dfa3) return null;
  const ebmlSize = readSize(head, ebml.length);
  if (!ebmlSize || ebmlSize.unknown) return null;
  let pos = ebml.length + ebmlSize.length + ebmlSize.value;
  const segment = readId(head, pos);
  if (!segment || segment.value !== ID_SEGMENT) return null;
  const segmentSize = readSize(head, pos + segment.length);
  if (!segmentSize) return null;
  pos += segment.length + segmentSize.length;

  let sawSeekHead = false;
  while (pos < head.length) {
    const id = readId(head, pos);
    if (!id) return null;
    const size = readSize(head, pos + id.length);
    if (!size || size.unknown) return null;
    const dataStart = pos + id.length + size.length;
    const dataEnd = dataStart + size.value;
    if (id.value === ID_CLUSTER || id.value === ID_TRACKS) return null; // no Info before media
    if (id.value === ID_SEEKHEAD) sawSeekHead = true;
    if (id.value !== ID_INFO) {
      pos = dataEnd;
      continue;
    }
    if (dataEnd > head.length) return null;

    let timecodeScale = 1_000_000;
    let durationAt = -1;
    let durationLength = 0;
    let child = dataStart;
    while (child < dataEnd) {
      const cid = readId(head, child);
      if (!cid) return null;
      const csize = readSize(head, child + cid.length);
      if (!csize || csize.unknown) return null;
      const cdata = child + cid.length + csize.length;
      if (cid.value === ID_TIMECODE_SCALE) {
        let scale = 0;
        for (let i = 0; i < csize.value; i += 1) scale = scale * 256 + head[cdata + i];
        if (scale > 0) timecodeScale = scale;
      } else if (cid.value === ID_DURATION) {
        durationAt = cdata;
        durationLength = csize.value;
      }
      child = cdata + csize.value;
    }

    const duration = (durationMs * 1_000_000) / timecodeScale;
    if (durationAt >= 0) {
      const out = head.slice();
      const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
      if (durationLength === 8) view.setFloat64(durationAt, duration);
      else if (durationLength === 4) view.setFloat32(durationAt, duration);
      else return null;
      return out;
    }
    // Adding bytes would move everything a SeekHead points at.
    if (sawSeekHead) return null;

    const durationElement = new Uint8Array(11);
    durationElement[0] = 0x44;
    durationElement[1] = 0x89;
    durationElement[2] = 0x88; // size 8
    new DataView(durationElement.buffer).setFloat64(3, duration);

    const infoBody = head.slice(dataStart, dataEnd);
    const newSize = encodeSize8(infoBody.length + durationElement.length);
    const before = head.slice(0, pos + id.length);
    const after = head.slice(dataEnd);
    const out = new Uint8Array(
      before.length + newSize.length + infoBody.length + durationElement.length + after.length,
    );
    let at = 0;
    for (const part of [before, newSize, infoBody, durationElement, after]) {
      out.set(part, at);
      at += part.length;
    }
    return out;
  }
  return null;
};

const readBlobBytes = async (blob: Blob): Promise<Uint8Array> => {
  if (typeof blob.arrayBuffer === 'function') return new Uint8Array(await blob.arrayBuffer());
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
};

export const fixWebmDuration = async (blob: Blob, durationMs: number): Promise<Blob> => {
  if (!blob.size || !/webm/i.test(blob.type || 'video/webm')) return blob;
  const headLength = Math.min(blob.size, 64 * 1024);
  const head = await readBlobBytes(blob.slice(0, headLength));
  const patched = patchWebmDuration(head, durationMs);
  if (!patched) return blob;
  return new Blob([patched as BlobPart, blob.slice(headLength)], { type: blob.type });
};

/* ------------------------------------------------------------------------ */
/* Upload                                                                    */
/* ------------------------------------------------------------------------ */

const pad2 = (n: number) => String(n).padStart(2, '0');

/* Safari's MediaRecorder only writes MP4; every other browser here writes WebM. */
export const recordingExtension = (mime = '') => (/mp4/i.test(mime) ? 'mp4' : 'webm');

export const recordingFileName = (meetCode: string, at: Date = new Date(), extension = 'webm') => {
  const code = String(meetCode || 'meeting').replace(/[^A-Za-z0-9_-]+/g, '-') || 'meeting';
  const stamp =
    `${at.getFullYear()}${pad2(at.getMonth() + 1)}${pad2(at.getDate())}-` +
    `${pad2(at.getHours())}${pad2(at.getMinutes())}${pad2(at.getSeconds())}`;
  return `${code}_${stamp}.${extension}`;
};

/* Saves the file on the person's computer through an object URL. */
export const downloadRecordingLocally = (blob: Blob, fileName: string) => {
  const url = URL.createObjectURL(blob);
  const save = () => {
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
  };
  try {
    save();
  } catch (err) {
    console.warn('Automatic download was blocked', err);
  }
  // Kept for a while so the toast's link still works.
  window.setTimeout(() => URL.revokeObjectURL(url), 30 * 60 * 1000);
  return { url, save };
};

/* While a recording is running or uploading, closing the tab would lose it. */
let pendingWork = 0;
const onBeforeUnload = (event: BeforeUnloadEvent) => {
  event.preventDefault();
  event.returnValue = 'A meeting recording is still being saved.';
  return event.returnValue;
};
export const holdPageOpen = () => {
  pendingWork += 1;
  if (pendingWork === 1) window.addEventListener('beforeunload', onBeforeUnload);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    pendingWork = Math.max(0, pendingWork - 1);
    if (pendingWork === 0) window.removeEventListener('beforeunload', onBeforeUnload);
  };
};

/* Where the last recording upload stands, for the room and the post-meeting
   screen: they show progress and keep the page open until it is saved. */
export type RecordingUploadState = {
  state: 'idle' | 'uploading' | 'saved' | 'failed';
  progress: number;
  fileName: string;
};
let uploadState: RecordingUploadState = { state: 'idle', progress: 0, fileName: '' };
const uploadListeners = new Set<() => void>();
const setUploadState = (next: Partial<RecordingUploadState>) => {
  uploadState = { ...uploadState, ...next };
  uploadListeners.forEach((fn) => fn());
};
export const recordingUploadStore = {
  get: () => uploadState,
  subscribe: (fn: () => void) => {
    uploadListeners.add(fn);
    return () => uploadListeners.delete(fn);
  },
};
export const useRecordingUpload = () =>
  useSyncExternalStore(
    recordingUploadStore.subscribe,
    recordingUploadStore.get,
    recordingUploadStore.get,
  );

/* PUT with upload progress (fetch has none). Resolves like fetch: { ok, status }. */
const putWithProgress = (url: string, blob: Blob, onProgress: (fraction: number) => void) =>
  new Promise<{ ok: boolean; status: number }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.setRequestHeader('Content-Type', blob.type || 'video/webm');
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => resolve({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status });
    xhr.onerror = () => reject(new Error('the network connection failed during upload'));
    xhr.onabort = () => reject(new Error('the upload was interrupted'));
    xhr.send(blob);
  });

export type UploadDeps = {
  getUploadUrl: (data: { uuid: string; type: string; file_name: string }) => Promise<any>;
  saveWebhook: (data: {
    meetingId: string;
    fileName: string;
    duration: number;
    fileSize: number;
  }) => Promise<any>;
  fetchImpl: typeof fetch;
  notify: (text: any, type: 'info' | 'success' | 'error' | 'warning') => void;
  download: (blob: Blob, fileName: string) => { save: () => void } | void;
};

const defaultDeps = (): UploadDeps => ({
  getUploadUrl: (data) => mediaUploadUrl(data),
  saveWebhook: (data) => saveMeetingRecordingWebhook(data),
  fetchImpl: (...args) => fetch(...args),
  notify: (text, type) => handleAlert({ text, type }),
  download: downloadRecordingLocally,
});

export type UploadOutcome =
  { status: 'saved'; fileName: string } | { status: 'failed'; fileName: string; message: string };

/*
 * mediaUploadUrl → PUT the file → save-recording webhook. Never throws: a
 * failure ends in a local download of the file and an error toast.
 */
export const uploadMeetingRecording = async (
  {
    blob,
    meetCode,
    companyUuid,
    durationSeconds,
    startedAt = new Date(),
  }: {
    blob: Blob;
    meetCode: string;
    companyUuid?: string | null;
    durationSeconds: number;
    startedAt?: Date;
  },
  overrides: Partial<UploadDeps> = {},
): Promise<UploadOutcome> => {
  const deps = { ...defaultDeps(), ...overrides };
  const wantedName = recordingFileName(meetCode, startedAt, recordingExtension(blob?.type));
  const release = holdPageOpen();
  try {
    if (!blob?.size) {
      deps.notify('The recording was empty, so there was nothing to save.', 'error');
      return { status: 'failed', fileName: wantedName, message: 'empty recording' };
    }
    deps.notify('Saving recording…', 'info');
    setUploadState({ state: 'uploading', progress: 0, fileName: wantedName });
    try {
      if (!companyUuid) throw new Error('your company account could not be identified');
      if (!meetCode) throw new Error('the meeting code is missing');

      const ask = await deps.getUploadUrl({
        uuid: companyUuid,
        type: 'video_recording',
        file_name: wantedName,
      });
      const result = ask?.data?.data?.result;
      if (!result?.url || !result?.file_name) throw new Error('no upload address was returned');

      const put = overrides.fetchImpl
        ? await deps.fetchImpl(result.url, {
            method: 'PUT',
            headers: { 'Content-Type': blob.type || 'video/webm' },
            body: blob,
          })
        : await putWithProgress(result.url, blob, (fraction) =>
            setUploadState({ progress: Math.min(0.99, fraction) }),
          );
      if (!put.ok) throw new Error(`storage refused the file (${put.status})`);

      const saved = await deps.saveWebhook({
        meetingId: meetCode,
        fileName: result.file_name,
        duration: Math.max(0, Math.round(durationSeconds || 0)),
        fileSize: blob.size,
      });
      /* video-api answers result:true, or no result when it cannot find the
         meeting by its code (then no row exists). */
      const body = saved?.data;
      const linked = body?.data?.result;
      if (body?.success === false || linked == null || linked === false) {
        throw new Error('the file was uploaded but could not be linked to this meeting');
      }

      setUploadState({ state: 'saved', progress: 1 });
      deps.notify('Recording saved to Recordings', 'success');
      return { status: 'saved', fileName: result.file_name };
    } catch (err: any) {
      const reason =
        err?.response?.data?.error?.message || err?.message || 'an unexpected error occurred';
      console.error('Saving the meeting recording failed', err);
      setUploadState({ state: 'failed' });
      let saveAgain: (() => void) | undefined;
      try {
        const handle = deps.download(blob, wantedName);
        saveAgain = handle ? handle.save : undefined;
      } catch (downloadErr) {
        console.error('Local download of the recording failed', downloadErr);
      }
      deps.notify(
        createElement(
          'span',
          null,
          `Could not save the recording to Recordings (${reason}). A copy was downloaded to your computer as ${wantedName}.`,
          saveAgain
            ? createElement(
                'button',
                {
                  type: 'button',
                  onClick: saveAgain,
                  style: { marginLeft: 6, textDecoration: 'underline', fontWeight: 600 },
                },
                'Download again',
              )
            : null,
        ),
        'error',
      );
      return { status: 'failed', fileName: wantedName, message: reason };
    }
  } finally {
    release();
  }
};
