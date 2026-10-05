import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { showPushNotification } from '@/lib/utils';
import {
  describeAudioDeviceChange,
  isPopupAllowed,
  missedVoicemailNoticesIn,
  newMissedVoicemailNotices,
  notificationSoundVolume,
  type AudioDeviceLite,
} from '@/lib/notification-prefs';
import notificationChime from '@/assets/audio/new-notification.mp3';

/* Two per-browser alerts from My Account › Notifications › Sounds and pop-ups
 * (round 2, 5 Oct 2026). Both are OFF until the person turns them on, because
 * neither existed before and the page's defaults are today's behaviour. Mounted
 * once, in the signed-in layout. With the switches off they do nothing at all:
 * no pop-up, no sound, no device enumeration. */

/* At most this many pop-ups for one refresh of the bell, so a backlog that
   arrives at once is not a stack of notifications. */
const MAX_POPUPS_PER_REFRESH = 3;

/**
 * "Missed calls and voicemail": a pop-up (when the tab is in the background)
 * and the chime, for each new missed call or voicemail that reaches the bell.
 *
 * The browser is never told directly about either; the bell list - filled by
 * the server when the Web Alert channel is on for the event - is the only sign.
 * So this follows the bell: it needs Web Alert on for the event to fire.
 */
export const useMissedVoicemailPush = () => {
  const { notificationArr } = useSocketEvents();
  const navigate = useNavigate();
  const knownRef = useRef<Set<string> | null>(null);

  useEffect(() => {
    /* An empty list is also what the page holds before the bell has been read
       at all, so it is not taken as "there are none". */
    if (!Array.isArray(notificationArr) || notificationArr.length === 0) return;

    const fresh = newMissedVoicemailNotices(notificationArr, knownRef.current);
    const seen = knownRef.current ?? new Set<string>();
    missedVoicemailNoticesIn(notificationArr).forEach((n) => seen.add(n.id));
    knownRef.current = seen;

    if (!fresh.length || !isPopupAllowed('missed')) return;

    const volume = notificationSoundVolume('missed', 0.8);
    if (volume > 0) {
      try {
        const audio = new Audio(notificationChime);
        audio.volume = volume;
        void audio.play().catch(() => undefined);
      } catch {
        /* A chime is a nicety. */
      }
    }

    if (typeof document !== 'undefined' && !document.hidden) return;
    fresh.slice(0, MAX_POPUPS_PER_REFRESH).forEach((notice) => {
      void showPushNotification({
        category: 'missed',
        title: notice.title,
        body: notice.body,
        onClick: () => navigate('/phone'),
      });
    });
  }, [notificationArr, navigate]);
};

/**
 * "Audio device changes": a pop-up when a microphone, headset or speaker is
 * connected or disconnected. Shown only when the browser already allows
 * pop-ups for the site - it never asks for permission itself.
 */
export const useAudioDeviceChangeAlert = () => {
  useEffect(() => {
    const media = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    if (
      !media ||
      typeof media.addEventListener !== 'function' ||
      typeof media.enumerateDevices !== 'function'
    ) {
      return;
    }

    let snapshot: AudioDeviceLite[] | null = null;
    let timer: number | undefined;
    let disposed = false;

    const read = async (): Promise<AudioDeviceLite[] | null> => {
      try {
        const list = await media.enumerateDevices();
        return list.map((d) => ({ kind: d.kind, deviceId: d.deviceId, label: d.label }));
      } catch {
        return null;
      }
    };

    if (isPopupAllowed('device')) {
      void read().then((list) => {
        if (!disposed) snapshot = list;
      });
    }

    const onChange = () => {
      if (!isPopupAllowed('device')) {
        snapshot = null;
        return;
      }
      /* The browser fires this in bursts (input and output of one headset). */
      window.clearTimeout(timer);
      timer = window.setTimeout(async () => {
        const next = await read();
        if (disposed) return;
        const body = describeAudioDeviceChange(snapshot, next);
        snapshot = next;
        if (!body || !isPopupAllowed('device')) return;
        if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
        void showPushNotification({ category: 'device', title: 'Audio device changed', body });
      }, 700);
    };

    media.addEventListener('devicechange', onChange);
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      media.removeEventListener('devicechange', onChange);
    };
  }, []);
};
