/*
 * Choices made on the pre-join screen that the Jitsi join does not carry
 * itself. `joinMeetHandler` always joins with the microphone live, so a
 * "mic off" choice is applied by the room once the local audio track exists.
 * Module state on purpose: it only has to survive the pre-join -> room
 * handover inside one page.
 */
export const joinPrefs = {
  micOff: false,
};
