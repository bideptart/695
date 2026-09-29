const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const source = readFileSync(join(__dirname, '../src/context/dialpad-context.tsx'), 'utf8');

const section = (start, end) => {
  const startIndex = source.indexOf(start);
  assert.notEqual(startIndex, -1, `missing ${start}`);
  const endIndex = source.indexOf(end, startIndex + start.length);
  assert.notEqual(endIndex, -1, `missing ${end} after ${start}`);
  return source.slice(startIndex, endIndex);
};

assert.match(
  source,
  /cancelSpeakFirstTransfer:\s*\(\)\s*=>\s*boolean/,
  'the context contract must expose cancellation success',
);
assert.match(
  source,
  /cancelSpeakFirstTransfer:\s*EMPTY_FALSE_FN/,
  'the context default must fail closed',
);
assert.match(
  source,
  /recordingStatusError\?: string \| null/,
  'recording status must distinguish unknown or unavailable from confirmed Off',
);
assert.match(
  section('<DialpadContext.Provider', '</DialpadContext.Provider>'),
  /\bcancelSpeakFirstTransfer\b/,
  'the provider must publish cancellation',
);

const cancelTransfer = section(
  'const cancelSpeakFirstTransfer = useCallback',
  'const toggleSpeakerCall = useCallback',
);
const consultIdLookup = cancelTransfer.indexOf('currentSpeakFirstTransfer.consultSessionId');
const variantFallback = cancelTransfer.indexOf(
  'getDialTargetVariants(currentSpeakFirstTransfer.target)',
);
assert.ok(consultIdLookup >= 0, 'cancellation must consult the linked session id');
assert.ok(
  variantFallback > consultIdLookup,
  'normalized target matching must only be the fallback after the linked consult id',
);
assert.match(cancelTransfer, /consultSession\.terminate\(\)/);
assert.match(cancelTransfer, /terminateResult === false/);
assert.match(cancelTransfer, /mainSession\.unhold\(\)/);
assert.match(cancelTransfer, /unholdResult === false/);
assert.match(cancelTransfer, /speakFirstTransferRef\.current = null/);
assert.match(cancelTransfer, /setActiveSpeakFirstTarget\(null\)/);
assert.match(cancelTransfer, /showCallControlFailure\(failures\[0\]\)/);

const controlSections = [
  ['muteCall', 'unmuteCall', 'session.mute({ audio: true })', 'isMuted: true'],
  ['unmuteCall', 'holdCall', 'session.unmute({ audio: true })', 'isMuted: false'],
  ['holdCall', 'unholdCall', 'session.hold()', 'isOnHold: true'],
  ['unholdCall', 'cancelSpeakFirstTransfer', 'session.unhold()', 'isOnHold: false'],
];

for (const [name, nextName, rawAction, statePatch] of controlSections) {
  const control = section(`const ${name} = useCallback`, `const ${nextName} = useCallback`);
  const rawActionIndex = control.indexOf(rawAction);
  const statePatchIndex = control.indexOf(statePatch);
  assert.ok(rawActionIndex >= 0, `${name} must call the JsSIP action`);
  assert.ok(
    statePatchIndex > rawActionIndex,
    `${name} must patch UI state only after the JsSIP action succeeds synchronously`,
  );
  assert.match(control, /Result === false/, `${name} must reject a false JsSIP result`);
  assert.match(control, /catch \(error: any\)/, `${name} must catch thrown JsSIP failures`);
  assert.match(control, /showCallControlFailure/, `${name} must show failures`);
}

const endCall = section('const endCall = useCallback', 'const muteCall = useCallback');
assert.match(endCall, /terminateResult === false/);
assert.match(endCall, /catch \(error: any\)/);
assert.match(endCall, /finally \{[\s\S]*requestServerHangup\(sessionId, session\)/);

const sendDtmf = section('const sendDtmf = useCallback', '// Ask the switch whether');
assert.match(sendDtmf, /isLiveSessionStatus\(sessionState\.status\)/);
assert.match(sendDtmf, /session\?\.isEstablished\?\.\(\)/);
assert.match(sendDtmf, /sessionState\.hasAnswered/);
assert.match(sendDtmf, /sendResult === false/);
assert.match(sendDtmf, /catch \(error: any\)/);
assert.match(sendDtmf, /showCallControlFailure/);

const serverHangup = section(
  'const requestServerHangup = useCallback',
  'const hangupLiveSessions = useCallback',
);
assert.match(serverHangup, /Authorization: `Bearer \$\{token\}`/);
assert.match(serverHangup, /action: 'hangup'/);
assert.match(serverHangup, /channel_uuids: trustedChannelUuidsFromSession\(session\)/);
assert.match(serverHangup, /keepalive: true/);
assert.match(serverHangup, /result: await response\.json\(\)\.catch/);
assert.match(serverHangup, /!response\.ok \|\| result\?\.success !== true/);
assert.match(
  serverHangup,
  /result\?\.ended === true[\s\S]*patchSession\(sessionId, \{[\s\S]*status: 'ended'/,
  'a switch-confirmed hangup must remove the stale caller from the live UI',
);
assert.match(
  serverHangup,
  /status: 'ended'[\s\S]*eventOriginator: 'local'/,
  'server-confirmed local hangup must carry a terminal origin for wrap-up',
);
assert.match(
  serverHangup,
  /!response\.ok \|\| result\?\.success !== true[\s\S]*serverHangupRequestedRef\.current\.delete\(sipCallId\)/,
  'failed HTTP or API responses must remain retryable',
);
const trustedChannelIds = section(
  'const trustedChannelUuidsFromSession',
  'const normalizeSelfCallTarget',
);
for (const field of ['call_uuid', 'b_leg_uuid', 'leg_uuid']) {
  assert.match(trustedChannelIds, new RegExp(`liveCallData\\?\\.${field}`));
}
assert.match(trustedChannelIds, /STRICT_SWITCH_UUID\.test\(value\)/);
assert.doesNotMatch(trustedChannelIds, /remoteNumber|caller/i, 'hangup fallback must not trust caller supplied identities');

const terminalFailureGuard = section(
  'const shouldRequestServerHangupAfterFailure',
  'const normalizeSelfCallTarget',
);
assert.match(terminalFailureGuard, /sessionState\?\.conferenceData/);
assert.match(terminalFailureGuard, /event\?\.originator === 'local'/);
assert.match(terminalFailureGuard, /normal\(\?:\[\\s_-\]\+call\)\?\[\\s_-\]\+clearing/);
assert.match(terminalFailureGuard, /merge\|transfer\|replaced/);

const unloadCleanup = section(
  'useEffect(() => {\n    if (!hasLiveSession) return;',
  'const clearSpeakFirstTransferBySession',
);
const beforeUnload = unloadCleanup.slice(
  unloadCleanup.indexOf('const handleBeforeUnload'),
  unloadCleanup.indexOf('const handleConfirmedUnload'),
);
assert.doesNotMatch(
  beforeUnload,
  /requestServerHangup|hangupLiveSessions/,
  'a cancellable navigation warning must not end the call',
);
assert.match(beforeUnload, /event\.returnValue = 'There is an ongoing call\.'/);
assert.match(unloadCleanup, /handleConfirmedUnload[\s\S]*hangupLiveSessions\(\)/);
assert.match(unloadCleanup, /addEventListener\('pagehide', handleConfirmedUnload\)/);
assert.match(unloadCleanup, /addEventListener\('unload', handleConfirmedUnload\)/);

const sessionListeners = section(
  'const registerSessionListeners = useCallback',
  'const registerUaListeners = useCallback',
);
const terminalEventSection = (eventName) => {
  const eventStart = sessionListeners.indexOf(`session.on('${eventName}'`);
  assert.ok(eventStart >= 0, `missing ${eventName} listener`);
  const nextEventStart = sessionListeners.indexOf("session.on('", eventStart + 12);
  return sessionListeners.slice(
    eventStart,
    nextEventStart === -1 ? sessionListeners.length : nextEventStart,
  );
};
assert.doesNotMatch(
  terminalEventSection('ended'),
  /requestServerHangup\(sessionId, session\)/,
  'normal ended events, including merge transitions, must not kill surviving switch legs',
);
assert.match(
  terminalEventSection('failed'),
  /shouldRequestServerHangupAfterFailure\(event, sessionState\)[\s\S]*requestServerHangup\(sessionId, session\)/,
  'unexpected failed events must request guarded switch cleanup while the raw session is available',
);

const recordingStatus = section(
  '// Ask the switch whether this live call is recording',
  'const toggleRecordingCall = useCallback',
);
assert.match(recordingStatus, /recordingStatusCheckedRef\.current\.delete\(sessionId\)/);
assert.match(recordingStatus, /RECORDING_STATUS_RETRY_MS/);
assert.match(recordingStatus, /!response\.ok/);
assert.match(recordingStatus, /typeof result\?\.recording !== 'boolean'/);
assert.match(recordingStatus, /recordingStatusError: message/);
assert.match(recordingStatus, /recordingStatusError: null/);

const recordingToggle = section(
  'const toggleRecordingCall = useCallback',
  'useEffect(() => {\n    if (!sipCredentials)',
);
assert.match(recordingToggle, /typeof result\?\.recording === 'boolean'/);
assert.match(recordingToggle, /typeof result\?\.locked === 'boolean'/);
assert.match(
  recordingToggle,
  /isRecording: hasRecordingState \? result\.recording : shouldStartRecording/,
  'a successful toggle must prefer the switch response over the requested state',
);
assert.match(
  recordingToggle,
  /const recordingPatch:[\s\S]*hasRecordingState[\s\S]*hasLockedState[\s\S]*if \(response\.ok && result\?\.success\)[\s\S]*patchSession\(sessionId, recordingPatch\)/,
  'authoritative recording and lock booleans must be applied on success and error responses',
);

console.log('Dialpad control failure and server hangup regression checks passed.');
