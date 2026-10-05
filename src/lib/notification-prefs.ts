/* Pop-ups and sounds, per browser (My Account › Notifications, round 2, 5 Oct 2026).
 *
 * These choices belong to the browser they were made in, not to the account:
 * a desk PC that should ring loudly and a laptop on a train that should not are
 * the same person. So they live in localStorage, and nothing here is sent to
 * the server.
 *
 * DEFAULTS ARE TODAY'S BEHAVIOUR. Before this page existed, the app showed a
 * browser pop-up for an incoming call and for a text that arrived while the tab
 * was in the background, and played its sounds at fixed levels. So:
 *
 *   - pop-ups are allowed, and the two kinds that already fired (calls, texts)
 *     are on. The two kinds this round adds - missed calls and voicemail, and
 *     audio device changes - start OFF, because they never fired before and a
 *     default that adds pop-ups nobody asked for is not "today's behaviour";
 *   - every volume is 100, and 100 means "the level that sound already played
 *     at". It is a multiplier on the existing level, never an absolute one, so
 *     nothing gets louder or quieter until somebody moves a slider.
 *
 * Pop-up kinds this file does not know about (team chat, meetings, lobby
 * requests) are not governed by it at all and keep firing exactly as before.
 *
 * Every read and write of storage is wrapped: a private window, blocked site
 * data or a full quota must leave the app behaving as it did, never throw into
 * a call path. No React, no I/O beyond the storage handed in. See
 * tests/notification-prefs-test.cjs.
 */

export const NOTIFICATION_PREFS_STORAGE_KEY = 'mcm_notification_prefs_v1';

/** Fired on `window` after a write, so open screens and emitters re-read. */
export const NOTIFICATION_PREFS_EVENT = 'mcm-notification-prefs-changed';

export type PopupType = 'calls' | 'missed' | 'texts' | 'device';

/** What a pop-up is about. Only the four `PopupType`s are governed here. */
export type PopupCategory = PopupType | 'chat' | 'meetings';

export type SoundType = 'ringer' | 'onCall' | 'message' | 'missed';

export const POPUP_TYPES: readonly PopupType[] = ['calls', 'missed', 'texts', 'device'];
export const SOUND_TYPES: readonly SoundType[] = ['ringer', 'onCall', 'message', 'missed'];

export interface NotificationPrefs {
  popups: {
    /** The page's "Allow pop-up notifications" switch. */
    enabled: boolean;
    types: Record<PopupType, boolean>;
  };
  sounds: {
    muted: boolean;
    /** 0-100, where 100 is the level the sound already played at. */
    volume: Record<SoundType, number>;
  };
}

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = Object.freeze({
  popups: Object.freeze({
    enabled: true,
    types: Object.freeze({ calls: true, missed: false, texts: true, device: false }),
  }),
  sounds: Object.freeze({
    muted: false,
    volume: Object.freeze({ ringer: 100, onCall: 100, message: 100, missed: 100 }),
  }),
}) as NotificationPrefs;

/** A fresh, mutable copy of the defaults. */
export const defaultNotificationPrefs = (): NotificationPrefs => ({
  popups: {
    enabled: DEFAULT_NOTIFICATION_PREFS.popups.enabled,
    types: { ...DEFAULT_NOTIFICATION_PREFS.popups.types },
  },
  sounds: {
    muted: DEFAULT_NOTIFICATION_PREFS.sounds.muted,
    volume: { ...DEFAULT_NOTIFICATION_PREFS.sounds.volume },
  },
});

/** A whole percentage in 0-100; anything unreadable is the default, 100. */
export const clampPercent = (value: unknown): number => {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n)) return 100;
  return Math.min(100, Math.max(0, Math.round(n)));
};

const isRecord = (value: unknown): value is Record<string, any> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/**
 * Whatever was stored, as a complete and valid set of choices.
 *
 * Only a real boolean overrides a default switch, so a half-written or
 * hand-edited value can never turn something off by accident.
 */
export const normaliseNotificationPrefs = (raw: unknown): NotificationPrefs => {
  const out = defaultNotificationPrefs();
  if (!isRecord(raw)) return out;

  const popups = isRecord(raw.popups) ? raw.popups : {};
  if (typeof popups.enabled === 'boolean') out.popups.enabled = popups.enabled;
  const types = isRecord(popups.types) ? popups.types : {};
  for (const type of POPUP_TYPES) {
    if (typeof types[type] === 'boolean') out.popups.types[type] = types[type];
  }

  const sounds = isRecord(raw.sounds) ? raw.sounds : {};
  if (typeof sounds.muted === 'boolean') out.sounds.muted = sounds.muted;
  const volume = isRecord(sounds.volume) ? sounds.volume : {};
  for (const type of SOUND_TYPES) {
    if (type in volume) out.sounds.volume[type] = clampPercent(volume[type]);
  }
  return out;
};

/** The minimal storage this file needs; `window.localStorage` in the app. */
export interface PrefsStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

const browserStorage = (): PrefsStorage | null => {
  try {
    if (typeof window === 'undefined') return null;
    return window.localStorage ?? null;
  } catch {
    return null;
  }
};

/** This browser's choices, or the defaults when there are none or none can be read. */
export const readNotificationPrefs = (
  storage: PrefsStorage | null = browserStorage(),
): NotificationPrefs => {
  if (!storage) return defaultNotificationPrefs();
  try {
    const text = storage.getItem(NOTIFICATION_PREFS_STORAGE_KEY);
    if (!text) return defaultNotificationPrefs();
    return normaliseNotificationPrefs(JSON.parse(text));
  } catch {
    return defaultNotificationPrefs();
  }
};

/** Store the choices. Returns false when the browser would not keep them. */
export const writeNotificationPrefs = (
  prefs: NotificationPrefs,
  storage: PrefsStorage | null = browserStorage(),
): boolean => {
  const clean = normaliseNotificationPrefs(prefs);
  let stored = false;
  if (storage) {
    try {
      storage.setItem(NOTIFICATION_PREFS_STORAGE_KEY, JSON.stringify(clean));
      stored = true;
    } catch {
      stored = false;
    }
  }
  try {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent(NOTIFICATION_PREFS_EVENT, { detail: clean }));
    }
  } catch {
    /* An event that cannot be sent leaves other screens to re-read on their own. */
  }
  return stored;
};

/** Read, change, write. Returns the choices as they now stand. */
export const updateNotificationPrefs = (
  change: (current: NotificationPrefs) => NotificationPrefs,
  storage: PrefsStorage | null = browserStorage(),
): NotificationPrefs => {
  const next = normaliseNotificationPrefs(change(readNotificationPrefs(storage)));
  writeNotificationPrefs(next, storage);
  return next;
};

/**
 * May a pop-up of this kind be shown?
 *
 * A kind this file does not govern - or no kind at all - answers true, which
 * is what every pop-up did before this page existed. A governed kind needs
 * both the page's main switch and its own.
 */
export const isPopupAllowed = (
  category: string | null | undefined,
  prefs: NotificationPrefs = readNotificationPrefs(),
): boolean => {
  if (!category || !(POPUP_TYPES as readonly string[]).includes(category)) return true;
  return prefs.popups.enabled && prefs.popups.types[category as PopupType] === true;
};

/** `base` scaled by a 0-100 level, kept inside what an audio element accepts. */
export const scaleVolume = (base: number, percent: number): number => {
  const b = Number.isFinite(base) ? Math.min(1, Math.max(0, base)) : 1;
  const v = b * (clampPercent(percent) / 100);
  return Math.min(1, Math.max(0, Math.round(v * 1000) / 1000));
};

/**
 * The volume a sound should play at, given the level it played at before.
 *
 * Muted is 0 for every notification sound. With the defaults this returns
 * `base` unchanged - the whole promise of this file.
 */
export const notificationSoundVolume = (
  type: SoundType,
  base = 1,
  prefs: NotificationPrefs = readNotificationPrefs(),
): number => {
  if (prefs.sounds.muted) return 0;
  return scaleVolume(base, prefs.sounds.volume[type]);
};

/* ---- Missed calls and voicemail, from the bell ---------------------------- */

/* The browser is never told on its own that a voicemail or a missed call
   arrived; the only sign is the in-app notification list (the bell), which the
   server fills when the Web Alert channel is on. These are its types. */
export const MISSED_VOICEMAIL_NOTICE_TYPES = ['voicemail', 'voicemailgroup', 'missedcall'] as const;

export interface MissedVoicemailNotice {
  id: string;
  type: (typeof MISSED_VOICEMAIL_NOTICE_TYPES)[number];
  title: string;
  body: string;
}

const noticeId = (n: any): string => String(n?._id ?? n?.id ?? n?.uuid ?? '').trim();

/** Every unread missed-call or voicemail notice in a bell list, oldest wording kept. */
export const missedVoicemailNoticesIn = (list: unknown): MissedVoicemailNotice[] => {
  if (!Array.isArray(list)) return [];
  const out: MissedVoicemailNotice[] = [];
  for (const n of list) {
    const type = String(n?.type ?? '');
    if (!(MISSED_VOICEMAIL_NOTICE_TYPES as readonly string[]).includes(type)) continue;
    const id = noticeId(n);
    if (!id || n?.unread === false) continue;
    const senderRaw = String(n?.name || n?.value || '').trim();
    const sender = senderRaw && senderRaw.toUpperCase() !== 'INTERNAL' ? senderRaw : '';
    const title =
      type === 'missedcall'
        ? 'Missed call'
        : type === 'voicemailgroup'
          ? 'New group voicemail'
          : 'New voicemail';
    const description = String(n?.description || '').trim();
    const body = [sender ? `From ${sender}` : '', description].filter(Boolean).join(' · ') || title;
    out.push({ id, type: type as MissedVoicemailNotice['type'], title, body });
  }
  return out;
};

/**
 * The notices in `list` that were not there before.
 *
 * `known` null means the list has not been seen yet: the first sight only
 * records what is waiting, so opening the app does not replay a day's alerts.
 */
export const newMissedVoicemailNotices = (
  list: unknown,
  known: ReadonlySet<string> | null,
): MissedVoicemailNotice[] => {
  if (!known) return [];
  return missedVoicemailNoticesIn(list).filter((n) => !known.has(n.id));
};

/* ---- Audio device changes ------------------------------------------------- */

export interface AudioDeviceLite {
  kind: string;
  deviceId: string;
  label?: string;
}

const audioKinds = new Set(['audioinput', 'audiooutput']);
/* The browser's aliases for "whatever the system default is" name no device. */
const aliasIds = new Set(['', 'default', 'communications']);

const realAudioDevices = (list: readonly AudioDeviceLite[]): AudioDeviceLite[] =>
  list.filter((d) => audioKinds.has(d?.kind) && !aliasIds.has(String(d?.deviceId ?? '')));

const deviceName = (d: AudioDeviceLite): string =>
  String(d.label || '').trim() || (d.kind === 'audioinput' ? 'a microphone' : 'a speaker');

/**
 * One sentence for an "Audio device changed" pop-up, or null when nothing a
 * person would notice changed (the browser fires `devicechange` in bursts, and
 * for things like a label appearing once permission is granted).
 *
 * `before` null means no earlier list was taken - the switch was only just
 * turned on - so the change is reported without names.
 */
export const describeAudioDeviceChange = (
  before: readonly AudioDeviceLite[] | null,
  after: readonly AudioDeviceLite[] | null,
): string | null => {
  if (!after) return null;
  if (!before) return 'Your microphones or speakers changed.';
  const key = (d: AudioDeviceLite) => `${d.kind}:${d.deviceId}`;
  const was = realAudioDevices(before);
  const now = realAudioDevices(after);
  const wasKeys = new Set(was.map(key));
  const nowKeys = new Set(now.map(key));
  /* A headset is one microphone and one speaker with the same name; say it once. */
  const names = (list: AudioDeviceLite[]) => Array.from(new Set(list.map(deviceName)));
  const added = names(now.filter((d) => !wasKeys.has(key(d))));
  const removed = names(was.filter((d) => !nowKeys.has(key(d))));
  const parts: string[] = [];
  if (added.length) parts.push(`Connected: ${added.join(', ')}.`);
  if (removed.length) parts.push(`Disconnected: ${removed.join(', ')}.`);
  return parts.length ? parts.join(' ') : null;
};
