# Phone window and queue presence release test

**Scope:** The new calling window owns the browser SIP session while the main Unified page may reload. Run this against the deployed services on server 181 and the new frontend on server 215. Use only an owner-approved disposable account and call destination for tests that place a call. Do not alter an existing live call.

## Why this check is required

The deployed `socket-presence-api` tracks several Socket.IO IDs for one user. Its disconnect path recalculates `webOnline` from the remaining browser sessions. The deployed `campaign-api` has a queue duty plan that preserves the agent's chosen duty on a web reconnect and delays sign-out after the last web socket disappears. The TypeScript checkout at `/home/ucaas/UCAAS/mcm-repos/campaign-api` does **not** contain that deployed duty plan; deploying a build of that checkout would replace working behavior. The calling window must establish and keep its own Socket.IO connection, not only its SIP connection.

## Record before each test

- The test user's UUID, company/domain, extension, queue, chosen duty, and both browser Socket.IO IDs; omit access tokens and personal data from the report.
- The queue agent row's `status`, `state`, and `disconnected_at`, plus the user session's socket IDs and `webOnline` value.
- For call cases, the switch's verified live-call snapshot or channel IDs, the remote leg status, and whether the calling window has two-way audio.

## Required cases

| Case | Action | Expected result |
| --- | --- | --- |
| Idle, two windows | Open the phone window, then reload the main `/phone` page. | The phone window keeps its Socket.IO and SIP registration. Presence still contains its socket ID. The chosen queue duty is unchanged; no temporary `Logged Out` or forced `Available`. |
| Connected call | While a test call is connected, reload the main page. | The popup keeps two-way audio and the call controls work. The remote leg stays connected. The agent cannot receive another queue call. The main page reattaches to the existing call state without creating a second SIP owner. |
| Held call | Hold the test call, then reload the main page. | Hold persists; neither leg is unexpectedly dropped or unheld. The agent remains ineligible for another queue call. Resume and hang up from the popup. |
| Consult and conference | With two test legs, reload the main page before merge, then again after merge. | Both participants and their separate/merged states are accurate. Controls still target the correct leg. Queue eligibility does not become `Waiting` while a leg is active. |
| Main page closes | Close only the main page during a test call; reopen it. | The popup and remote call continue. The new main page joins the existing popup's call state and does not steal SIP ownership. |
| Popup closes or crashes | Close the popup during a test call, then inspect the switch and queue duty. | Call teardown is confirmed by the switch, or the UI clearly reports recovery/cleanup. No stranded remote leg. The remaining main-page socket does not falsely imply that audio is still connected. |
| Last socket drops | With no call, close all browser windows, wait past the configured disconnect grace, then reopen. | During grace, duty is preserved but unavailable. After grace, the agent is signed out once; reopening does not silently choose `Available`. |
| Reconnect race | Reload the main page repeatedly while the popup stays open; reverse the order in which old and new sockets disconnect/connect. | The popup socket remains in the user session and queue duty does not oscillate. No duplicate registration or duplicate call. |

## Release gate

The independent reviewer records the actual before/after values for each case. A frontend-only static review does not prove the call survives refresh. Do not deploy the stale campaign-api TypeScript source as part of this release. Any failure that makes an agent available during a live call, strands a remote leg, or loses popup audio blocks release until fixed and retested. Distinguish source commit, frontend deployment, API runtime state, and authenticated live call result in the handover.
