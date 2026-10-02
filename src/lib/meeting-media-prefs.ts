/*
 * Camera and microphone choices made before joining (the Meetings page popup,
 * carried to the meeting tab by lib/meeting-join-prefs) that the room applies
 * when it creates its tracks. Module state: it only has to live for one tab.
 */
export interface VideoAdjustments {
  /** Brightness/contrast correction from the measured scene brightness. */
  autoLighting: boolean;
  /** Skin smoothing ("Touch up my appearance"). */
  touchUp: boolean;
  /** Extra lift for dark rooms. */
  lowLight: boolean;
  /** Appearance strength: 0 off, 1 low, 2 medium, 3 high. */
  appearance: 0 | 1 | 2 | 3;
  /** Manual sliders, -50..50 (smoothness 0..100). */
  smoothness: number;
  brightness: number;
  contrast: number;
  saturation: number;
  sharpness: number;
  warmth: number;
  exposure: number;
}

export const DEFAULT_ADJUSTMENTS: VideoAdjustments = {
  autoLighting: true,
  touchUp: false,
  lowLight: false,
  appearance: 0,
  smoothness: 0,
  brightness: 0,
  contrast: 0,
  saturation: 0,
  sharpness: 0,
  warmth: 0,
  exposure: 0,
};

export interface MeetingMediaPrefs {
  noiseSuppression: boolean;
  /** Show your own video mirrored (self-view only; others always see it unmirrored). */
  mirror: boolean;
  /** 720p camera; off = 360p for weak connections. */
  hd: boolean;
  adjustments: VideoAdjustments;
}

/* Baseline for anyone who did not come through the popup (invite links,
   guests): no picture processing, so their camera is sent untouched. The
   popup starts from DEFAULT_ADJUSTMENTS (auto lighting on, as the prototype)
   and hands its choices over. */
export const mediaPrefs: MeetingMediaPrefs = {
  noiseSuppression: true,
  mirror: true,
  hd: true,
  adjustments: { ...DEFAULT_ADJUSTMENTS, autoLighting: false },
};

/** True when any adjustment would change the picture. */
export const adjustmentsActive = (a: VideoAdjustments = mediaPrefs.adjustments) =>
  a.autoLighting ||
  a.touchUp ||
  a.lowLight ||
  a.appearance > 0 ||
  a.smoothness > 0 ||
  [a.brightness, a.contrast, a.saturation, a.sharpness, a.warmth, a.exposure].some((v) => v !== 0);

export const cameraHeight = () => (mediaPrefs.hd ? 720 : 360);
