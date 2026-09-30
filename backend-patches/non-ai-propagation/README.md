# Non-AI propagation consumers

This package supplies the non-AI propagation consumers:

- user profile -> Video;
- company profile -> PBX, Video, Campaigns and Billing;
- a dedicated transactional-outbox dispatcher for `company.profile.updated.v1`.

AI is now active through the separate `backend-patches/ai-central-consumer/`
package. The central dashboard has no deferred systems and requires AI for user
profile, company profile, transcription, and AI-monitoring coverage.

Video updates copied host, internal participant and recording-sharer names in
tenant-scoped MongoDB records. Campaign and Video also keep versioned company
profile projections. PBX and Billing validate the central company owner and
store version receipts because both already read the central SQL owner rather
than maintaining a second editable company record.

Production evidence and rollback details are in `deployment-20260917.md`.
