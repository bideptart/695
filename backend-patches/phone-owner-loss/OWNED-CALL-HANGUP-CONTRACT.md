# Browser owner loss: restricted call termination contract

**State:** source-only safety helper. No route, timer, or frontend caller is wired. The helper defaults to disabled. Do not deploy it as a call fix until a disposable-call proof has passed.

## Why this boundary is narrow

A page refresh currently calls JsSIP `session.terminate()` during unload. The request can be lost while the switch and carrier legs remain. A Socket.IO disconnect is **not** proof that a call owner vanished: a second tab can remain open, the socket can reconnect, and consultation, hold, transfer, and conference have different leg ownership. The observed 22 September example had a WebRTC leg in recording-announcement playback and a related conference transfer. It would be refused by this helper.

## Future endpoint

`POST /api/phone/session/end-on-owner-loss` on the authenticated default API.

- Use the existing bearer-token authentication middleware. Reject guest/AI tokens.
- Body: `{ "sip_call_id": "<current JsSIP session Call-ID>" }` only. Never accept domain, extension, switch UUID, `enabled`, or FreeSWITCH host from the browser.
- Read domain and extension from `req.auth` after session/device validity checks.
- The **media-owning window only** calls this endpoint on its `pagehide`, after a best-effort SIP terminate, with `fetch(..., { keepalive: true, credentials: 'omit', headers: { Authorization: 'Bearer ...' } })`. Main application tabs must not send this request after the detached phone window owns media.
- Route asks esl-manager for a request/reply on a dedicated subject. It must not publish the existing unrestricted `call-hangup` event, and it must not return success before switch validation.
- Keep `PHONE_OWNER_UNLOAD_FALLBACK_ENABLED=false` until the test gate below passes. The server, not the request body, controls this flag.

The helper in this directory is the switch-side decision contract. It validates exact tenant domain, extension, SIP Call-ID, Unified browser contact, a two-channel active bridge, and matching `bridge_uuid`. It rechecks before requesting `uuid_kill` of **only the matched browser agent leg**. Unknown, held, conference, transfer, announcement playback, duplicated or changing topologies fail closed. Repeat requests after the call ends do nothing. It does not promise that the carrier leg will end; that must be verified on the switch after the agent leg ends.

## Verification before enabling

1. Independently audit the new HTTP route and NATS handler for tenant and per-call ownership, token revocation, input size, rate limiting, and switch response handling.
2. On an owner-approved disposable account and disposable number, place one real two-party call. Verify switch `sip_call_id`, `sip_contact_uri`, channel name, `call_uuid`, `bridge_uuid`, and that `application=bridge` in the stable connected state. Test a hard refresh of the **media owner**, not a non-owning main tab. Observe both leg UUIDs end and one wrap-up record.
3. Repeat for normal hangup, incoming call, a second tab, transient Socket.IO and SIP WSS loss, hold, consultation, conference, transfer, blocked popup, phone-window close, and API/ESL unavailable. Any ambiguous topology must produce refusal and no switch command.
4. Exercise rollback by turning the server feature flag off. The client must still use JsSIP termination and a clear call-loss warning. No switch configuration change is required for rollback.

The current helper is deliberately not connected to production. Deploying frontend recent numbers or a separate calling window must not be reported as solving orphaned switch legs until the above proof is complete.
