# Non-AI propagation consumers

This package closes every currently known propagation gap except AI:

- user profile -> Video;
- company profile -> PBX, Video, Campaigns and Billing;
- a dedicated transactional-outbox dispatcher for `company.profile.updated.v1`.

AI remains intentionally unregistered, so the central dashboard continues to
show it as missing until the final AI phase.

Video updates copied host, internal participant and recording-sharer names in
tenant-scoped MongoDB records. Campaign and Video also keep versioned company
profile projections. PBX and Billing validate the central company owner and
store version receipts because both already read the central SQL owner rather
than maintaining a second editable company record.

Production evidence and rollback details are in `deployment-20260917.md`.
