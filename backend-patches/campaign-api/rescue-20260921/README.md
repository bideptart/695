# campaign-api — full git bundle, 21 September 2026

`campaign-api-20260921.bundle` is a complete `git bundle --all` of
`215:/home/ucaas/UCAAS/mcm-repos/campaign-api`, taken 21 Sep 2026 08:54 UTC.
**36 refs, every branch, complete history**, verified with `git bundle verify`.

It exists because the service's Bitbucket remote refuses this machine's key,
fifteen branches carry between 4 and 75 commits that reach no remote, and the
working tree held 24 uncommitted files. Those 24 are committed here as
`rescue/campaign-api-worktree-20260921` (`c31a718`) on top of
`feat/outbound-dialer` (`5ac4734`), untouched and unreviewed.

## Restore

```bash
git clone campaign-api-20260921.bundle campaign-api
cd campaign-api && git branch -a
```

## What this is NOT

It is not the source of what is running on 181. The deployed bundle was built
20 Sep from a tree nine days newer than any commit here, and five features run
in production with no source in this bundle at all: `retry_ladder`,
`retry_by_outcome`, `agentOwnedRecords`, `declineDispositions`,
`preview_timeout_action`. Their compiled form was recovered from the deployed
file (development-mode webpack keeps the code, comments included) and is being
ported back to TypeScript on a separate branch.
