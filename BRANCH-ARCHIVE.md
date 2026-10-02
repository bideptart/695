# Branch archive

Recorded 2026-10-02 (UTC). The repository keeps three working branches -
`main`, `develop`, `staging` - and this one backup branch
(`695-server-backend`, which also receives the server's two-hourly source
snapshot). Every other branch that was on GitHub is listed here and was then
deleted from GitHub.

Nothing was lost: each tip below was checked to be fully contained in both
`develop` (`5a0ef6c6d5181305d956236b50255fafe260fb46`) and `staging` (`b65f4389618eadd78b0194e211c50a4c7f11f9bc`) at the moment
it was recorded, so every commit is still in the repository.

To bring a branch back:

    git fetch origin
    git branch <name> <tip>
    git push origin <name>

| Branch | Tip | Last commit (UTC) | In develop | In staging | Last commit message |
|---|---|---|---|---|---|
| `ci/deployment-flow` | `9894840bb689f157d689652b92cecb2eef7d166d` | 2026-10-01 09:13 | yes | yes | Add a branch-based release flow: develop -> staging -> main, with main frozen |
| `codex/recovery-frontend-20260930` | `a293d822398e9588a3df83c07b28a333de54f1a6` | 2026-09-30 15:55 | yes | yes | Preserve 695 frontend recovery state |
| `feat/call-park-board` | `039d205cd4e142f9491a5081ee27c800682364a3` | 2026-10-02 12:55 | yes | yes | Dashboard: a Call Park board of every slot, with tap to retrieve |
| `feat/call-park-enterprise` | `697dd18962e1f81466848fa3dbbb386b84922db9` | 2026-10-02 09:23 | yes | yes | Call Park: ring-back, tenant lock, park records, and a recording that carries on |
| `feat/call-park-page` | `90fafea1ab30e0ff60ae98a61dcf827b13e83040` | 2026-10-02 13:11 | yes | yes | Call Park gets its own page in the Interactions rail |
| `feature/fax-round-2` | `41fa3e7c1a65af50fdd018958320e05f20f7c512` | 2026-10-01 18:20 | yes | yes | Say in the runbook how the first fax line gets its owner columns |
| `feature/fax-server-rules` | `6d533b39c1e57892e66010e422dffe93a8159691` | 2026-10-01 12:51 | yes | yes | Make the fax line the licence: check the assignment, not a role tick-box |
| `feature/fax-ui-and-assignee` | `829ea0ed042a12e52fd44b6cde5eea7dcfe4efce` | 2026-10-01 13:07 | yes | yes | Rewrite the 695 manual test plan for the fax flow as it now stands; run the fax  |
| `feature/import-live-source` | `299b0de38977f0dd8108221ec80ee4ba79ee34b7` | 2026-10-01 09:32 | yes | yes | Make CI and the release script work with the imported build guard |
| `feature/sms-api-fax-module` | `9398f676f151cf9018894bc118aa5aa468cde1fe` | 2026-10-01 11:56 | yes | yes | Add the script that points the SMS service at the local MySQL |
| `feature/sync-mycountrymobile-web-frontend` | `f9c631fe6c36e74a04ea86b5d0bff6016c8558bc` | 2026-10-01 11:32 | yes | yes | Bring the frontend up to mycountrymobile-web main (5a9f0f79) |
| `fix/phone-add-call-and-merge` | `99195a6d0561622fc7fce6fdc0032774e951bf00` | 2026-10-01 13:51 | yes | yes | Fix the phone console's Add call panel, recent names and Merge calls |
| `fix/phone-call-park-panel` | `2e204557e1b75391eef8590fe14b674dd94a3f29` | 2026-10-02 08:00 | yes | yes | Phone console: a Call Park panel with real slots, and a call manager that parks |
| `fix/phone-wrapup-dialpad-gap` | `9e92af74ecf3bf7cf48e9a4cd6a5a6c1a199418b` | 2026-10-01 14:23 | yes | yes | Phone console: no dial pad between a call ending and its wrap-up |
| `fix/phone-wrapup-done-card` | `5df90883158825e5c3180601bd8562525695a201` | 2026-10-01 15:11 | yes | yes | Phone console: a clearer wrap-up complete card |
| `fix/sms-auth-strict-args` | `9559e91d8a6f2d7f2af72e064eb2a2e56b197535` | 2026-10-01 10:33 | yes | yes | Refuse an unknown argument instead of quietly reporting |
| `fix/sms-internal-auth` | `462dc824e86be61d01daff856cc6ae821f78f232` | 2026-10-01 09:13 | yes | yes | Add the patch that stops the SMS service signing people out of the portal |
| `integration/live-source-and-flow` | `1a9e82e7ac9af255cac7fd3f00a9324302885a3e` | 2026-10-01 09:44 | yes | yes | Merge the SMS session patch script |
| `ops/telnyx-fax-connection` | `b53281a252cdfb64b52e5e2583f95b23930fb71c` | 2026-10-01 10:57 | yes | yes | Add the script that stores 695's Telnyx Fax application ID |

From now on a feature branch is deleted from GitHub once it has been merged
into `develop`. A branch that must be kept without being merged is added to
this file (name and tip) before it is deleted.
