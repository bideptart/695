/*
 * Hand-off from the Meetings page's join popup to the meeting tab it opens.
 *
 * The popup (pages/video-meetings/hub/meeting-lobby.tsx) is where devices,
 * mic/camera and background are chosen; the meeting then opens in a new tab
 * that should go straight in with those choices instead of asking again.
 * localStorage carries them across tabs (same origin); they are tied to one
 * meeting code, read once and dropped, and ignored when stale.
 */

import type { MeetingMediaPrefs } from './meeting-media-prefs';

const KEY = 'mcm-video-join-prefs';
const MAX_AGE_MS = 5 * 60 * 1000;

export interface MeetingJoinPrefs {
  meetCode: string;
  micOn: boolean;
  camOn: boolean;
  micId?: string;
  camId?: string;
  speakerId?: string;
  /** Same shape as the room's virtualBackgroundOptions; omitted = none. */
  background?: Record<string, unknown> | null;
  /** Video Enhancements (lib/meeting-media-prefs); omitted = defaults. */
  media?: Partial<MeetingMediaPrefs>;
  savedAt: number;
}

export const AUTOJOIN_PARAM = 'autojoin';

export const saveJoinPrefs = (prefs: Omit<MeetingJoinPrefs, 'savedAt'>) => {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...prefs, savedAt: Date.now() }));
  } catch {
    // Storage blocked: the meeting tab falls back to its own pre-join screen.
  }
};

/** The saved choices for this meeting, removed as they are read. */
export const takeJoinPrefs = (meetCode: string): MeetingJoinPrefs | null => {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const prefs = JSON.parse(raw) as MeetingJoinPrefs;
    if (prefs?.meetCode !== meetCode) return null;
    localStorage.removeItem(KEY);
    if (!prefs.savedAt || Date.now() - prefs.savedAt > MAX_AGE_MS) return null;
    return prefs;
  } catch {
    return null;
  }
};

export const meetingTabUrl = (meetCode: string, autojoin = false) =>
  `/video-meet?meetCode=${encodeURIComponent(meetCode)}${autojoin ? `&${AUTOJOIN_PARAM}=1` : ''}`;
