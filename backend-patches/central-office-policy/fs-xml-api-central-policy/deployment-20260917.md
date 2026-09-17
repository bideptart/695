# Deployment record — central office policy in fs-xml-api

Date: 17 Sep 2026  
Live host: `104.194.8.181`  
Live service: `fs-xml-api.service`  
Live source: `/opt/fs-xml-api-1.2.5/dialplan_service.py`

## Scope delivered

The live call dialplan now reads the central hierarchy for recording, operating hours and outbound
display number. Resolution is company → office → user with company and office locks. The office
lookup is tenant-safe and legacy fallback is preserved when no central office row exists.

The deployed file also preserves the Captain AI SIP code that was already present on the live
switch but absent from the older canonical mirror.

## Verification observed

- Focused regression tests: 7 passed.
- Candidate Python compilation and import: passed under the production Python 3.12 runtime.
- Existing channel-limit and consent-notice helper checks: passed before deployment.
- Backup created:
  `/opt/fs-xml-api-1.2.5/dialplan_service.py.bak-central-office-policy-20260917-114439`.
- Service restarted at 11:44:39 UTC and reported `active`.
- MySQL connectivity and the worker listener on `127.0.0.1:9000` initialized successfully.
- Safe dialplan POST returned HTTP 200 and the expected `NOT_FOUND` XML for a fake destination.
- Live source SHA-256:
  `73aca71c10463d4e26dccb83f1c7ef78aa39a461e7f3725a7404142c3c1a0c26`.
- Final observation after restart: 0 error-level service log entries and 2 dialplan lookups.

## Activation state

At verification time the database contained no central office-policy rows. Existing customers
therefore continued through the legacy fallback. The new path is deployed and will apply when an
office policy is configured.

## Remaining central integrations

- transcription policy → transcription/recording pipeline;
- AI call-monitoring policy → AI monitoring service;
- voicemail PIN policy → voicemail access path.

These should use the same explicit central resolver contract rather than duplicating precedence in
each service.
