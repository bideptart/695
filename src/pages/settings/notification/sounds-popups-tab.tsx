import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Headphones, MessageSquare, PhoneIncoming, Play, Square, Voicemail } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { handleAlert } from '@/lib/utils';
import { useNotificationPrefs } from '@/hooks/use-notification-prefs';
import {
  scaleVolume,
  type NotificationPrefs,
  type PopupType,
  type SoundType,
} from '@/lib/notification-prefs';
import { readWebRtcAudioDevicePreferences, setAudioOutputDevice } from '@/lib/webrtc-audio-devices';
import notificationChime from '@/assets/audio/new-notification.mp3';

/* My Account › Notifications › Sounds and pop-ups (round 2, 5 Oct 2026).
 *
 * Per BROWSER, kept in localStorage (lib/notification-prefs.ts), and they work:
 * every switch and slider here is read by the code that shows the pop-up or
 * plays the sound. Each saves as it is changed - the page's Save button is for
 * the account settings on the Delivery tab. Defaults are what the app did
 * before this tab existed.
 */

type Permission = NotificationPermission | 'unsupported';

const readPermission = (): Permission => {
  try {
    return typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported';
  } catch {
    return 'unsupported';
  }
};

/* The browser's permission, kept current: it can change in the site settings
   while this page is open. */
const useNotificationPermission = () => {
  const [permission, setPermission] = useState<Permission>(readPermission);
  useEffect(() => {
    const reread = () => setPermission(readPermission());
    window.addEventListener('focus', reread);
    document.addEventListener('visibilitychange', reread);
    let status: PermissionStatus | null = null;
    try {
      void navigator.permissions
        ?.query({ name: 'notifications' as PermissionName })
        .then((s) => {
          status = s;
          s.onchange = reread;
        })
        .catch(() => undefined);
    } catch {
      /* Not every browser can be asked; focus and visibility still re-read. */
    }
    return () => {
      window.removeEventListener('focus', reread);
      document.removeEventListener('visibilitychange', reread);
      if (status) status.onchange = null;
    };
  }, []);
  return [permission, setPermission] as const;
};

const POPUP_ROWS: {
  type: PopupType;
  title: string;
  text: string;
  icon: ReactNode;
  tone: string;
  test: string;
}[] = [
  {
    type: 'calls',
    title: 'Incoming calls',
    text: 'A pop-up when a call rings while this tab is in the background.',
    icon: <PhoneIncoming />,
    tone: 'blue',
    test: 'Incoming call · this is how a ringing call is shown.',
  },
  {
    type: 'missed',
    title: 'Missed calls and voicemail',
    text: 'A pop-up and a chime when a missed call or a voicemail reaches your notifications. It needs Web Alert on for those events on the Delivery tab.',
    icon: <Voicemail />,
    tone: 'red',
    test: 'New voicemail · this is how a missed call or voicemail is shown.',
  },
  {
    type: 'texts',
    title: 'Text messages',
    text: 'A pop-up when a text arrives while this tab is in the background.',
    icon: <MessageSquare />,
    tone: 'teal',
    test: 'New text message · this is how a text is shown.',
  },
  {
    type: 'device',
    title: 'Audio device changes',
    text: 'A pop-up when a headset, microphone or speaker is connected or disconnected.',
    icon: <Headphones />,
    tone: 'purple',
    test: 'Audio device changed · this is how a headset change is shown.',
  },
];

const RING = '/tones/incoming-call.ogg';
const SOUND_ROWS: {
  type: SoundType;
  title: string;
  text: string;
  src: string;
  base: number;
  ringer: boolean;
}[] = [
  {
    type: 'ringer',
    title: 'Phone ringer',
    text: 'Rings for incoming calls, including calls from team chat.',
    src: RING,
    base: 1,
    ringer: true,
  },
  {
    type: 'onCall',
    title: 'Alert while on a call',
    text: 'The ring for a second call that arrives while you are already on one.',
    src: RING,
    base: 1,
    ringer: true,
  },
  {
    type: 'message',
    title: 'Message notification',
    text: 'The chime for callback reminders and raised hands in meetings. New texts and chat messages make no sound today.',
    src: notificationChime,
    base: 0.8,
    ringer: false,
  },
  {
    type: 'missed',
    title: 'Voicemail and missed calls',
    text: 'The chime that comes with the missed call and voicemail pop-up, when that pop-up is on.',
    src: notificationChime,
    base: 0.8,
    ringer: false,
  },
];

const PREVIEW_MS = 2500;

const permissionLine = (
  permission: Permission,
  enabled: boolean,
): { text: string; warn: boolean } => {
  if (permission === 'unsupported')
    return { text: 'This browser does not support pop-up notifications.', warn: true };
  if (permission === 'denied') {
    return {
      text: 'Your browser is blocking pop-ups from this site. To allow them, open the site settings (the icon to the left of the address), set Notifications to Allow, then reload this page.',
      warn: true,
    };
  }
  if (!enabled) return { text: 'Pop-ups are off in this browser.', warn: false };
  if (permission === 'default') {
    return {
      text: 'Your browser has not been asked yet. Turn this on and choose Allow when it asks.',
      warn: true,
    };
  }
  return { text: 'Pop-ups are on in this browser.', warn: false };
};

export const SoundsPopupsTab = () => {
  const { prefs, update } = useNotificationPrefs();
  const [permission, setPermission] = useNotificationPermission();
  const [playing, setPlaying] = useState<SoundType | null>(null);
  const previewRef = useRef<{ audio: HTMLAudioElement; timer: number } | null>(null);

  const popupsOn = prefs.popups.enabled && permission === 'granted';
  const line = permissionLine(permission, prefs.popups.enabled);

  const setPrefs = (change: (p: NotificationPrefs) => NotificationPrefs) => update(change);

  const toggleMaster = async (checked: boolean) => {
    if (!checked) {
      setPrefs((p) => ({ ...p, popups: { ...p.popups, enabled: false } }));
      return;
    }
    let next = readPermission();
    if (next === 'default') {
      try {
        next = await Notification.requestPermission();
      } catch {
        next = readPermission();
      }
      setPermission(next);
    }
    if (next === 'granted') {
      setPrefs((p) => ({ ...p, popups: { ...p.popups, enabled: true } }));
    } else if (next === 'denied') {
      handleAlert({
        type: 'error',
        text: 'Your browser is blocking pop-ups from this site. Allow Notifications in the site settings, then try again.',
      });
    }
  };

  const sendTest = (row: (typeof POPUP_ROWS)[number]) => {
    const [title, body] = row.test.split(' · ');
    if (readPermission() === 'granted') {
      try {
        const icon =
          document.querySelector<HTMLLinkElement>('link[rel="icon"]')?.href || '/fav.ico';
        const n = new Notification(title, { body, icon, tag: `mcm-test-${row.type}` });
        n.onclick = () => {
          window.focus();
          n.close();
        };
        return;
      } catch {
        /* Falls through to the in-app message. */
      }
    }
    handleAlert({
      type: 'info',
      text: `Your browser is not showing pop-ups for this site, so the test appears here instead: ${title}.`,
    });
  };

  const stopPreview = useCallback(() => {
    const current = previewRef.current;
    if (!current) return;
    window.clearTimeout(current.timer);
    try {
      current.audio.pause();
    } catch {
      /* already stopped */
    }
    previewRef.current = null;
    setPlaying(null);
  }, []);

  useEffect(() => stopPreview, [stopPreview]);

  const preview = async (row: (typeof SOUND_ROWS)[number]) => {
    const wasPlaying = playing === row.type;
    stopPreview();
    if (wasPlaying) return;
    try {
      const audio = new Audio(row.src);
      audio.volume = scaleVolume(row.base, prefs.sounds.volume[row.type]);
      if (row.ringer) {
        /* Played where the real ring plays; the choice itself is untouched. */
        await setAudioOutputDevice(audio, readWebRtcAudioDevicePreferences().ringerId).catch(
          () => false,
        );
      }
      const timer = window.setTimeout(stopPreview, PREVIEW_MS);
      previewRef.current = { audio, timer };
      audio.onended = stopPreview;
      setPlaying(row.type);
      await audio.play();
    } catch {
      stopPreview();
      handleAlert({ type: 'error', text: 'The sound could not be played in this browser.' });
    }
  };

  return (
    <div className="acct-nt-browser">
      <div className="acct-note soft">
        <p>
          These apply to this browser only, and save as you change them. A different computer or
          browser keeps its own.
        </p>
      </div>

      <div className="acct-card">
        <h3 className="acct-card-title">Pop-up notifications</h3>
        <p className="acct-card-sub">
          Browser pop-ups that reach you when this tab is not in front.
        </p>

        <div className="acct-nt-master">
          <div className="acct-nt-master-text">
            <label htmlFor="acct-nt-popups" className="acct-nt-label">
              Allow pop-up notifications
            </label>
            <p className={`acct-nt-status${line.warn ? ' warn' : ''}`} role="status">
              {line.text}
            </p>
          </div>
          <Switch
            id="acct-nt-popups"
            checked={popupsOn}
            disabled={permission === 'unsupported'}
            onCheckedChange={(checked) => void toggleMaster(checked)}
          />
        </div>

        <ul className={`acct-nt-types${popupsOn ? '' : ' is-off'}`}>
          {POPUP_ROWS.map((row) => {
            const id = `acct-nt-popup-${row.type}`;
            return (
              <li key={row.type} className="acct-nt-type">
                <span className={`acct-slot-i ${row.tone}`} aria-hidden="true">
                  {row.icon}
                </span>
                <div className="acct-nt-type-text">
                  <label htmlFor={id} className="acct-nt-label">
                    {row.title}
                  </label>
                  <p>{row.text}</p>
                </div>
                <div className="acct-nt-type-ctl">
                  <button
                    type="button"
                    className="acct-nt-test"
                    disabled={!popupsOn}
                    onClick={() => sendTest(row)}
                    aria-label={`Send a test ${row.title.toLowerCase()} pop-up`}
                  >
                    Send test
                  </button>
                  <Switch
                    id={id}
                    checked={prefs.popups.types[row.type]}
                    disabled={!popupsOn}
                    onCheckedChange={(checked) =>
                      setPrefs((p) => ({
                        ...p,
                        popups: { ...p.popups, types: { ...p.popups.types, [row.type]: checked } },
                      }))
                    }
                  />
                </div>
              </li>
            );
          })}
        </ul>
        <p className="acct-card-sub acct-nt-gap">
          Team chat, meeting reminder and lobby pop-ups are not affected by these switches.
        </p>
      </div>

      <div className="acct-card">
        <h3 className="acct-card-title">Sounds</h3>
        <p className="acct-card-sub">100% is the level each sound plays at today.</p>

        <div className="acct-nt-master">
          <div className="acct-nt-master-text">
            <label htmlFor="acct-nt-mute" className="acct-nt-label">
              Mute all notification sounds
            </label>
            <p className="acct-nt-status">
              Rings and chimes are silent in this browser while this is on. The audio of a call
              itself is not affected.
            </p>
          </div>
          <Switch
            id="acct-nt-mute"
            checked={prefs.sounds.muted}
            onCheckedChange={(checked) => {
              if (checked) stopPreview();
              setPrefs((p) => ({ ...p, sounds: { ...p.sounds, muted: checked } }));
            }}
          />
        </div>

        <ul className={`acct-nt-sounds${prefs.sounds.muted ? ' is-off' : ''}`}>
          {SOUND_ROWS.map((row) => {
            const id = `acct-nt-vol-${row.type}`;
            const value = prefs.sounds.volume[row.type];
            const isPlaying = playing === row.type;
            return (
              <li key={row.type} className="acct-nt-sound">
                <div className="acct-nt-sound-text">
                  <label htmlFor={id} className="acct-nt-label">
                    {row.title}
                  </label>
                  <p>{row.text}</p>
                </div>
                <div className="acct-nt-sound-ctl">
                  <input
                    id={id}
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={value}
                    disabled={prefs.sounds.muted}
                    aria-valuetext={`${value}%`}
                    className="acct-nt-range"
                    onChange={(event) => {
                      const next = Number(event.target.value);
                      setPrefs((p) => ({
                        ...p,
                        sounds: { ...p.sounds, volume: { ...p.sounds.volume, [row.type]: next } },
                      }));
                    }}
                  />
                  <span className="acct-nt-pct" aria-hidden="true">
                    {value}%
                  </span>
                  <button
                    type="button"
                    className="acct-nt-play"
                    disabled={prefs.sounds.muted}
                    onClick={() => void preview(row)}
                    aria-label={isPlaying ? `Stop ${row.title}` : `Play ${row.title} at ${value}%`}
                    aria-pressed={isPlaying}
                  >
                    {isPlaying ? <Square aria-hidden="true" /> : <Play aria-hidden="true" />}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
};

export default SoundsPopupsTab;
