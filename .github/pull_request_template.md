## Change Card

> **What:**
> **Why:**
> **Where:** (server, branch, system)
> **Customer effect:**
> **Risk:** low / medium / high
> **Testing:** (how we proved it — name the command and the CONTROL)
> **Saving:** (branch)
> **Release:** saved only / ready to merge / ready to deploy

## Status

- [ ] CLAIMED — the builder says it is done
- [ ] TESTED — automated checks passed
- [ ] CONFIRMED — an **independent** auditor verified it (not the builder)
- [ ] Owner approved for merge

## Evidence

Name what was actually run or read. A description of the fix is not evidence.

- Host every check ran against:
- Command / check:
- **Control** (the check that proves the check works):

## Before ticking CONFIRMED

- [ ] Verified by someone who did **not** write it
- [ ] If it touches a running service: process start time is **newer** than the file mtime
- [ ] If it claims something is absent: the same search found a known control
- [ ] The host is named and is **not** `142.93.121.121` (retired 17 Sep)

## Deployment

- [ ] Not being deployed by this PR, **or** the owner has explicitly approved deployment
- [ ] No other agent is deploying right now
- [ ] Rollback written down and tested
