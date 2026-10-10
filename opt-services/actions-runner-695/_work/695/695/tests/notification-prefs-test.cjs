/* My Account › Notifications, round 2 (5 Oct 2026).
 *
 * 1. The per-browser pop-up and sound choices (src/lib/notification-prefs.ts):
 *    the defaults ARE today's behaviour, storage that fails never throws, a
 *    pop-up kind the page does not govern keeps firing, and volume 100 is the
 *    level a sound already played at.
 * 2. The "Email me my voicemails" value (src/lib/personal-voicemail-notify.ts):
 *    the shape of `settings.voicemail_notify`, which follows the company card.
 *
 * Built by scripts/test-core-regressions.mjs into notification-prefs.build.cjs
 * and personal-voicemail-notify.build.cjs beside this file.
 */

const prefsLib = require('./notification-prefs.build.cjs');
const vmLib = require('./personal-voicemail-notify.build.cjs');

const {
  NOTIFICATION_PREFS_STORAGE_KEY,
  DEFAULT_NOTIFICATION_PREFS,
  defaultNotificationPrefs,
  normaliseNotificationPrefs,
  readNotificationPrefs,
  writeNotificationPrefs,
  updateNotificationPrefs,
  isPopupAllowed,
  scaleVolume,
  notificationSoundVolume,
  clampPercent,
  missedVoicemailNoticesIn,
  newMissedVoicemailNotices,
  describeAudioDeviceChange,
} = prefsLib;

const {
  readVoicemailEmailForm,
  voicemailEmailProblem,
  buildPersonalVoicemailNotify,
} = vmLib;

let passed = 0;
let failed = 0;
const is = (name, actual, expected) => {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a === b) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}\n  expected ${b}\n  actual   ${a}`);
  }
};
const ok = (name, condition) => is(name, !!condition, true);

const memoryStorage = (initial = {}) => {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => (key in data ? data[key] : null),
    setItem: (key, value) => {
      data[key] = String(value);
    },
  };
};
const throwingStorage = {
  getItem: () => {
    throw new Error('SecurityError');
  },
  setItem: () => {
    throw new Error('QuotaExceededError');
  },
};

/* ---- 1. Defaults are today's behaviour ---------------------------------- */
{
  const d = defaultNotificationPrefs();
  is('1.1 pop-ups are allowed by default', d.popups.enabled, true);
  is('1.2 incoming-call and text pop-ups (which fire today) are on',
    [d.popups.types.calls, d.popups.types.texts], [true, true]);
  is('1.3 the two new kinds start off', [d.popups.types.missed, d.popups.types.device], [false, false]);
  is('1.4 sounds are not muted', d.sounds.muted, false);
  is('1.5 every volume is 100', Object.values(d.sounds.volume), [100, 100, 100, 100]);
  ok('1.6 the frozen defaults and the fresh copy agree', JSON.stringify(d) === JSON.stringify(DEFAULT_NOTIFICATION_PREFS));
  d.popups.types.calls = false;
  is('1.7 a fresh copy is not the shared default', DEFAULT_NOTIFICATION_PREFS.popups.types.calls, true);
}

/* ---- 2. With the defaults, every sound plays exactly as loud as before --- */
{
  const d = defaultNotificationPrefs();
  is('2.1 ringer base 1 stays 1', notificationSoundVolume('ringer', 1, d), 1);
  is('2.2 callback chime base 0.8 stays 0.8', notificationSoundVolume('message', 0.8, d), 0.8);
  is('2.3 audio test base 0.65 stays 0.65', scaleVolume(0.65, d.sounds.volume.ringer), 0.65);
  is('2.4 on-call alert base 1 stays 1', notificationSoundVolume('onCall', 1, d), 1);
}

/* ---- 3. Levels and mute -------------------------------------------------- */
{
  const p = defaultNotificationPrefs();
  p.sounds.volume.ringer = 50;
  is('3.1 50% of 1 is 0.5', notificationSoundVolume('ringer', 1, p), 0.5);
  is('3.2 50% of 0.8 is 0.4', scaleVolume(0.8, 50), 0.4);
  p.sounds.volume.message = 0;
  is('3.3 0% is silent', notificationSoundVolume('message', 0.8, p), 0);
  p.sounds.muted = true;
  is('3.4 muted silences every sound', ['ringer', 'onCall', 'message', 'missed'].map((t) => notificationSoundVolume(t, 1, p)), [0, 0, 0, 0]);
  is('3.5 a volume never exceeds 1', scaleVolume(5, 100), 1);
  is('3.6 a junk base reads as 1', scaleVolume(NaN, 100), 1);
  is('3.7 clampPercent keeps 0-100', [clampPercent(-4), clampPercent(140), clampPercent('37'), clampPercent('x')], [0, 100, 37, 100]);
}

/* ---- 4. Which pop-ups the page governs ---------------------------------- */
{
  const d = defaultNotificationPrefs();
  is('4.1 calls allowed by default', isPopupAllowed('calls', d), true);
  is('4.2 texts allowed by default', isPopupAllowed('texts', d), true);
  is('4.3 missed/voicemail off by default', isPopupAllowed('missed', d), false);
  is('4.4 device changes off by default', isPopupAllowed('device', d), false);
  is('4.5 team chat is not governed', isPopupAllowed('chat', d), true);
  is('4.6 meetings are not governed', isPopupAllowed('meetings', d), true);
  is('4.7 no category at all keeps today\'s behaviour', isPopupAllowed(undefined, d), true);
  const off = defaultNotificationPrefs();
  off.popups.enabled = false;
  is('4.8 the main switch off stops a governed kind', isPopupAllowed('calls', off), false);
  is('4.9 but not an ungoverned one', isPopupAllowed('chat', off), true);
  const callsOff = defaultNotificationPrefs();
  callsOff.popups.types.calls = false;
  is('4.10 a kind switched off alone is stopped', isPopupAllowed('calls', callsOff), false);
  is('4.11 and its neighbour is not', isPopupAllowed('texts', callsOff), true);
}

/* ---- 5. Storage ---------------------------------------------------------- */
{
  is('5.1 no storage reads as the defaults', readNotificationPrefs(null), defaultNotificationPrefs());
  is('5.2 a throwing storage reads as the defaults', readNotificationPrefs(throwingStorage), defaultNotificationPrefs());
  is('5.3 a throwing storage write reports false, never throws', writeNotificationPrefs(defaultNotificationPrefs(), throwingStorage), false);
  const bad = memoryStorage({ [NOTIFICATION_PREFS_STORAGE_KEY]: '{not json' });
  is('5.4 unreadable JSON reads as the defaults', readNotificationPrefs(bad), defaultNotificationPrefs());

  const s = memoryStorage();
  const next = defaultNotificationPrefs();
  next.popups.types.device = true;
  next.sounds.volume.onCall = 30;
  is('5.5 a write to working storage reports true', writeNotificationPrefs(next, s), true);
  is('5.6 and reads back the same', readNotificationPrefs(s), next);
  const after = updateNotificationPrefs((p) => ({ ...p, sounds: { ...p.sounds, muted: true } }), s);
  is('5.7 update changes one thing', [after.sounds.muted, after.sounds.volume.onCall, after.popups.types.device], [true, 30, true]);
  is('5.8 and stores it', readNotificationPrefs(s).sounds.muted, true);
}

/* ---- 6. Normalising what was stored ------------------------------------- */
{
  is('6.1 null is the defaults', normaliseNotificationPrefs(null), defaultNotificationPrefs());
  is('6.2 an array is the defaults', normaliseNotificationPrefs([1, 2]), defaultNotificationPrefs());
  const partial = normaliseNotificationPrefs({ popups: { types: { calls: 'no' } }, sounds: { volume: { ringer: '40' } } });
  is('6.3 only a real boolean turns a switch off', partial.popups.types.calls, true);
  is('6.4 a numeric string volume is read', partial.sounds.volume.ringer, 40);
  is('6.5 the rest keep their defaults', [partial.sounds.volume.message, partial.popups.enabled], [100, true]);
  const extra = normaliseNotificationPrefs({ popups: { enabled: false, types: { fax: true } } });
  ok('6.6 unknown kinds are dropped', !('fax' in extra.popups.types));
  is('6.7 a stored false is kept', extra.popups.enabled, false);
}

/* ---- 7. Missed calls and voicemail, read off the bell -------------------- */
{
  const list = [
    { _id: 'a', type: 'voicemail', unread: true, name: '+15551234567', description: 'Voicemail, 0:24' },
    { _id: 'b', type: 'missedcall', unread: true, value: 'INTERNAL' },
    { _id: 'c', type: 'sms', unread: true },
    { _id: 'd', type: 'voicemailgroup', unread: false },
    { type: 'missedcall', unread: true },
  ];
  const notices = missedVoicemailNoticesIn(list);
  is('7.1 only unread voicemail and missed-call notices with an id', notices.map((n) => n.id), ['a', 'b']);
  is('7.2 a voicemail names its sender', notices[0].body, 'From +15551234567 · Voicemail, 0:24');
  is('7.3 "INTERNAL" is not a sender', notices[1].body, 'Missed call');
  is('7.4 titles', notices.map((n) => n.title), ['New voicemail', 'Missed call']);
  is('7.5 the first sight of the list announces nothing', newMissedVoicemailNotices(list, null), []);
  is('7.6 later, only what is new', newMissedVoicemailNotices(list, new Set(['a'])).map((n) => n.id), ['b']);
  is('7.7 a list that is not a list is empty', missedVoicemailNoticesIn({}), []);
}

/* ---- 8. settings.voicemail_notify ---------------------------------------- */
{
  const account = 'sam@example.com';
  const blank = readVoicemailEmailForm(undefined, account, true);
  is('8.1 nothing stored: the switch follows the live voicemail email', blank.enabled, true);
  is('8.2 nothing stored: the address is the account email', blank.address, account);
  is('8.3 nothing stored: audio and transcript', blank.content, 'both');
  is('8.4 nothing stored and the live email off: off', readVoicemailEmailForm(null, account, false).enabled, false);

  const stored = { enabled: false, send_to: 'address', address: 'desk@example.com', content: 'text', attach_audio: false };
  const read = readVoicemailEmailForm(stored, account, true);
  is('8.5 a stored choice wins over the live switch', read.enabled, false);
  is('8.6 a stored address is shown', read.address, 'desk@example.com');
  is('8.7 a stored content is shown', read.content, 'text');
  is('8.8 the older shape: attach_audio false reads as transcript only',
    readVoicemailEmailForm({ enabled: true, attach_audio: false }, account, false).content, 'text');
  is('8.9 send_to person shows the account email',
    readVoicemailEmailForm({ enabled: true, send_to: 'person', address: 'old@example.com' }, account, false).address, account);

  is('8.10 own address', buildPersonalVoicemailNotify({ enabled: true, address: ' desk@example.com ', content: 'audio' }, account),
    { enabled: true, send_to: 'address', address: 'desk@example.com', content: 'audio', attach_audio: true });
  is('8.11 the account email is stored as person, with no address',
    buildPersonalVoicemailNotify({ enabled: true, address: 'SAM@example.com', content: 'both' }, account),
    { enabled: true, send_to: 'person', address: '', content: 'both', attach_audio: true });
  is('8.12 transcript only does not attach the audio',
    buildPersonalVoicemailNotify({ enabled: true, address: account, content: 'text' }, account).attach_audio, false);
  is('8.13 an unknown content is audio and transcript',
    buildPersonalVoicemailNotify({ enabled: true, address: account, content: 'video' }, account).content, 'both');
  is('8.14 a key already stored beside it is kept',
    buildPersonalVoicemailNotify({ enabled: false, address: account, content: 'both' }, account, { override: true }).override, true);

  is('8.15 off: no address problem', voicemailEmailProblem({ enabled: false, address: '', content: 'both' }), null);
  ok('8.16 on and empty: a problem', voicemailEmailProblem({ enabled: true, address: ' ', content: 'both' }));
  ok('8.17 on and malformed: a problem', voicemailEmailProblem({ enabled: true, address: 'sam at example', content: 'both' }));
  is('8.18 on and well formed: none', voicemailEmailProblem({ enabled: true, address: 'a@b.co', content: 'both' }), null);
}

/* ---- 9. Audio device changes --------------------------------------------- */
{
  const base = [
    { kind: 'audioinput', deviceId: 'default', label: 'Default - Built-in' },
    { kind: 'audioinput', deviceId: 'mic1', label: 'Built-in microphone' },
    { kind: 'audiooutput', deviceId: 'spk1', label: 'Built-in speakers' },
    { kind: 'videoinput', deviceId: 'cam1', label: 'Camera' },
  ];
  const headset = [
    ...base,
    { kind: 'audioinput', deviceId: 'hs-in', label: 'Jabra Evolve 65' },
    { kind: 'audiooutput', deviceId: 'hs-out', label: 'Jabra Evolve 65' },
  ];
  is('9.1 a headset is named once', describeAudioDeviceChange(base, headset), 'Connected: Jabra Evolve 65.');
  is('9.2 and its removal', describeAudioDeviceChange(headset, base), 'Disconnected: Jabra Evolve 65.');
  is('9.3 nothing changed: no pop-up', describeAudioDeviceChange(base, base.slice()), null);
  is('9.4 a camera alone is not an audio change',
    describeAudioDeviceChange(base, [...base, { kind: 'videoinput', deviceId: 'cam2', label: 'USB cam' }]), null);
  is('9.5 the default alias is not a device',
    describeAudioDeviceChange(base.slice(1), base), null);
  is('9.6 no earlier list: reported without names', describeAudioDeviceChange(null, base), 'Your microphones or speakers changed.');
  is('9.7 no list now: nothing', describeAudioDeviceChange(base, null), null);
  is('9.8 an unnamed device (no permission yet) gets a plain name',
    describeAudioDeviceChange(base, [...base, { kind: 'audiooutput', deviceId: 'x', label: '' }]), 'Connected: a speaker.');
}

console.log(`notification-prefs: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
