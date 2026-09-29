# Park customer-leg correction (2026-09-24)

## Change card

- **What:** Park the remote customer channel, parse occupied valet slots with UUID attributes, and suppress duplicate Park requests for 15 seconds.
- **Where:** `esl-manager` `CallController.ts` on the switch service.
- **Customer effect:** Park retains the caller in the tenant lot; a later `*71`–`*79` pickup retrieves that caller instead of creating a stray added call or disconnecting them.
- **Risk:** Medium. The patch changes which bridged UUID receives `valet_park`; it refuses to park when the remote channel cannot be resolved.
- **Rollback:** Reverse `esl-manager.patch`, rebuild, and restart `esl-manager` in a zero-call window.
- **Release:** Source and tests first. Production rebuild/restart requires the owner approval gate.

## Evidence

The 2026-09-24 switch trace showed one `park-call` request for SIP Call-ID `7uc86cd7qu0gao13qvnk`. The service executed `valet_park` on UUID `0bba3d82-c523-478c-91ea-34dbd568b259`, the browser/agent channel. The external customer channel then hung up, while `*71` arrived as a new outbound call. The occupied-slot parser also expected `<extension>71</extension>`, while FreeSWITCH emits `<extension uuid="…">71</extension>`.
