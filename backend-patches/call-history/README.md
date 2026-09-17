# Complete call-history backend patch

Canonical frontend source: `/home/ucaas/mycountrymobile-web` on server 215.
Production API runtime: `/var/www/prod/tenant-api` on `104.194.8.181`.

`call-history.patch` is based on the production source as inspected on
2026-09-17. It fixes two verified defects:

1. `phone-call-list` returned a grouped count (13 for the reproduced contact)
   but an empty `call_logs` array. External threads now use the indexed
   `display_caller_number` column directly; local extension threads keep their
   normalized-pair expression.
2. A zero-second inbound CDR is only exposed as `Missed` when its switch status
   is an unanswered/cancelled outcome. Carrier failures such as
   `NUMBER_CHANGED` remain failures and are not blamed on the user.
3. The phone-call response now includes `answer_stamp`, `end_stamp`, and
   `hangup_cause`, so the UI can distinguish an active connection from a
   completed call and show the switch's final termination reason.
4. The response also includes `campaign_type` and `campaign_number_uuid` so
   call outcomes can distinguish manual WebRTC attempts from campaign/dialler
   agent-connect failures.

The frontend separately renders direction and final outcome (`Connected`,
`Completed`, `Busy`, `Cancelled`, `Rejected`, `No answer`, `Failed`,
`Missed inbound`, `Abandoned`)
and formats CDR times in the same company timezone and 24-hour clock as the
global header. `Connected` is reserved for an active call; an answered CDR
that has ended is `Completed` with its termination reason.

Source-aware missed-call rules:

- manual WebRTC outbound stopped by its originator before answer: `Cancelled`;
- manual or campaign outbound that rings until timeout: `No answer`;
- inbound customer call not answered by the user: `Missed inbound`;
- campaign/dialler customer answered but no agent accepted: `Abandoned`.
