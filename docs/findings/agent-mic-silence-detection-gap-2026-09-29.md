# Agent microphone silence goes undetected — a real gap, not a bug

**Status: read-only finding. No fix built, none requested.** Investigated
29 Sep 2026 by Section 7 (Cloud PBX/WebRTC), at the orchestrator's request,
after a real incident report: an agent muted their microphone with a
hardware/OS key mid-call, believed they could still be heard, and the caller
heard silence for the rest of the call. Nobody found out until the call was
wasted.

**Read this first if you only read one line:** the platform cannot currently
tell the difference between an agent who stopped talking and an agent whose
microphone stopped working, in either direction — client or switch. This is
absent everywhere it could live, not broken somewhere it exists.

---

## 1. What the client detects today

**Before a call starts: real, working permission checking.**
`src/context/dialpad-context.tsx:1501` (`ensureMandatoryAvPermissions`)
queries `navigator.permissions.query` for microphone/camera and shows a real
popup ("Permissions Blocked" / "Permissions Required") if either is denied.
It even opens a throwaway `getUserMedia()` probe stream to confirm access
works, then immediately stops it (`stopMediaStream(stream)`, line 1553) —
this probe stream is never the call's real audio.

**Once a call is connected: nothing.** The only WebRTC track handling that
survives past connect is `bindPeerConnectionAudio`
(`dialpad-context.tsx:1819-1888`), and it is entirely about the **remote**
party's audio — `peerConnection.getReceivers()`, the `track` event, attaching
the incoming stream to an `<audio>` element for playback. There is no
equivalent code for the **local/outgoing** track anywhere.

Confirmed by absence across the whole `src/` tree, not asserted from one
file: `onmute` → 0 hits, `getSenders` → 0 hits, `getStats` → 0 hits. Nothing
in this codebase has ever read a local track's state, level, or WebRTC
statistics after a call connects.

## 2. What happens when something is detected

Nothing to surface — there is no detector. The one thing that resembles
"mute" is the app's own software mute button
(`muteCall`/`unmuteCall`, `dialpad-context.tsx:2904-2922`) and the underlying
call library's `'muted'`/`'unmuted'` events it echoes back into React state
(`dialpad-context.tsx:2034-2040`). **This is the app finding out about its
own action** — the agent pressed Mute, the app knows it pressed Mute. It has
no bearing on a hardware or OS-level mute, which never touches this code
path at all.

Keep these two apart: "detection exists but isn't surfaced" and "no
detection exists" are different defects with different fixes. This is the
second one.

## 3. The specific case: hardware/OS mute vs. a revoked permission

**These are not the same failure, and only the easier one has any partial
coverage.** A revoked permission can end or invalidate the track — something
a later `getUserMedia()` call could notice, though nothing here checks
*during* an active call, only before one starts. A hardware or OS-level mute
is harder: the browser keeps receiving a live, enabled, permitted track from
the OS — it simply carries silence. The only way to catch that is to measure
actual audio level over time (an `AnalyserNode`/RMS-style check) and notice
it has flatlined while a call is up.

**That capability exists in this codebase — but only in the video-meeting
(Jitsi) system, and it doesn't solve this either:**
- `src/services/jitsi/NoiseSuppressionEffect.ts` uses `getAudioTracks`.
- `src/context/jitsi-context.tsx` uses `track.readyState` (only checked
  during teardown/cleanup, not while a call is live) and a `devicechange`
  listener (line 1846, only fires when the OS device *list* changes — a
  headset unplugged, not a live device gone silent).
- The device-monitoring hook this feeds, `src/components/audio-video-call/hooks/use-call-eligibility.ts`,
  is imported only by messenger and video-call components — confirmed not
  imported by `dialpad-context.tsx` or anything under `src/pages/phone/`.

So even in the one place *anything* like this exists, it (a) doesn't measure
audio level, only device presence, and (b) never reaches the phone dialer
regardless. **Plainly: nothing on this platform, in the phone system or
anywhere adjacent to it, would have caught what happened to that agent.**

**The pre-call permission check is real and should not be mistaken for
coverage of this.** It runs once, before the call starts, and never again.
An agent who passes it cleanly and then mutes at the OS level five minutes
into their shift is invisible from that moment on. Someone reading the
dialer's code quickly, sees real permission-handling, and may reasonably
but wrongly conclude this area is covered — it covers a different moment
in the call's life entirely.

## 4. Server/switch-side independent view

**The underlying capability exists on this switch and is running — it is
simply not pointed at this problem.**

`mod_avmd` (voice-activity/beep detection, most commonly used for
answering-machine detection) is loaded and live on `104.131.68.96`
(confirmed with a control: `show modules` lists it 4 times, a known-loaded
module `mod_callcenter` lists 5 as a positive control, an invented module
name lists 0 — so the check itself is trustworthy). It is wired **exclusively**
to `/etc/freeswitch/scripts/campaign-amd.lua` — detecting whether a
**machine answered the called party's leg** on an outbound predictive-dial
campaign. That is a different leg (the lead's, not the agent's), a different
direction, and a different question ("did a human or a machine pick up?")
from "is the agent who already answered still producing audio?"

No code anywhere applies anything like it to an agent's own leg. A silent
agent leg with RTP still flowing normally would be invisible to the switch,
exactly as it is to the browser.

**This changes the cost of a fix, not the size of the gap.** The gap is real
and total — but the module that would do the audio-level watching already
exists, is already running, and is already proven correct on this exact
switch for a structurally similar problem (silence/voice detection on an
RTP leg). Whoever builds this starts from "point an existing, working tool
at a new leg," not from a green field.

## What this finding is not

- Not a fix, and none was built. Nothing here changes behaviour.
- Not a claim that the mic-mute *button* is broken — it works correctly for
  what it does; it was never meant to catch a hardware mute, and this
  finding is precisely that those are different problems.
- Not a claim about IVR menus, queues, or `fs-configuration-manager` on port
  9012 (Section 6's finding, same host move) — this investigation didn't
  depend on any of those and stands independently of them.

## Trap for whoever re-verifies this

**`fs_cli` is not a bare command on `104.131.68.96` — FreeSWITCH runs inside
a container named `mcm-freeswitch`.** Reach it with
`docker exec mcm-freeswitch fs_cli`, not `fs_cli` directly. Running a raw
FreeSWITCH command on the host itself doesn't error usefully — the first
attempt at this during this same investigation returned nothing and could
easily be misread as a real zero (this cost the orchestrator a near-miss
finding earlier the same day, on an unrelated queue-count check). Always
pair a module/config check like this one with a known-loaded and an
invented-name control, the way `mod_callcenter`/nonsense-name were used
above — the same discipline this whole project already runs on, applied
here.
