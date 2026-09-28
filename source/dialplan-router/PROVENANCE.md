# Where this came from

This repository exists because the program that routes every call on this
platform was on exactly one disk, in one directory, with no history.

## The file

| | |
|---|---|
| Host | **181** — `104.194.8.181`, hostname `reliablesite`, ssh alias `mcm-api-new` |
| Path | `/opt/fs-xml-api-1.2.5/dialplan_service.py` |
| Size | 310,231 bytes |
| SHA-256 | `b3ecd55ffacfed8aaf330c192ff3526235983ceda82f36727c219e32022a9f76` |
| mtime | `2026-09-21 14:02:59.939202521 +0000` |
| Read on | 22 September 2026, read-only, over `scp` |
| Process | pid 1974744, `/usr/bin/python3 /opt/fs-xml-api-1.2.5/dialplan_service.py` |

### This file moves. Plan for it.

The independent audit of 22 September found the first commit already stale: a
hand-patch landed on 181 at **21 Sep 14:02:59**, eight hours after this
repository was created, and the patcher's `build_user_dialplan` anchor stopped
matching. It failed closed and would not have corrupted anything, but it could
not be applied either.

Known versions, newest first:

| SHA-256 | Size | On the host at | Kept here as |
|---|---|---|---|
| `b3ecd55f…` | 310,231 | 2026-09-21 14:02:59 | `running/dialplan_service.py` |
| `8e58449a…` | 301,621 | 2026-09-20 06:08:29 | `running/versions/dialplan_service.20260920-060829.8e58449a.py` |

`patch_admission.py` now holds both hashes in `PROVEN_SHA256` and **refuses**
any version that is not one of them. Not skips, not warns — refuses, with the
four steps to re-prove a new one printed on the spot. The anchor was also moved
off the full signature and onto `def build_user_dialplan(params, user, domain`,
because arguments get added to that function and its name does not move.
| Unit | `/etc/systemd/system/fs-xml-api.service` (copied here unchanged) |

The process start time is later than the file mtime, so what is running **is**
this file. That check is in `verify-live`, because a patch on disk is not a
patch in a running process.

## What it is

FreeSWITCH's `mod_xml_curl` asks this program for the dialplan on every call:

```
/etc/freeswitch/autoload_configs/xml_curl.conf.xml
  <param name="gateway-url" value="http://localhost:9000/v1/dialplan" bindings="dialplan"/>
```

and `localhost:9000` is this Python program. There are only four static
dialplan files on the switch (`att_xfer.xml`, `conference.xml`, `public.xml`,
`xfer.xml`); `public.xml` is the "we could not route this" fallback. Everything
else about how a call is routed is decided here.

It has no repository, no tags and no build. It has 163 functions in 6,755
lines, and beside it sit 28 dated `.bak-*` copies of itself.

## The copies on 215, and why none of them is this file

215 holds **597** files named `dialplan_service.py`. Nine distinct versions.
Compared by SHA-256 on 21 September 2026:

| Copy | Size | Matches live? |
|---|---|---|
| `backend-patches/fs-xml-api/running/dialplan_service.py` (94 worktrees, incl. `wt-sell`, `wt-platform-account`, `wt-addonid`) | 264,934 | **No** — 36,687 bytes behind |
| `UCAAS/.sync-stage-181/router/dialplan_service.py` | 284,184 | **No** |
| `UCAAS/patches/ph-work/live/dialplan_service.py` | — | **No** |
| `.claude/worktrees/agent-*/backend-patches/default-api/rescued-dist-only-source/fs-xml-api/dialplan_service.py` (4 copies) | 301,621 | **Yes** |

**The directory the patch convention points at — `backend-patches/fs-xml-api/running/`
— is stale in every worktree it appears in.** The only copies that match what
is running are four identical files inside transient agent worktrees under
`.claude/worktrees/`, which nothing is supposed to depend on.

Anyone who writes an anchored patch against `running/` is writing it against a
file that has not been live for some time. The anchored patchers refuse when an
anchor is not found exactly once, so this shows up as a refusal rather than a
corrupted router — but it wastes the attempt, and it is why this repository
takes its first commit from the host and not from any copy on 215.

## What is in the snapshot commits

Nothing of ours. `running/dialplan_service.py`, `running/versions/*` and
`running/fs-xml-api.service` are byte-identical to the host. Every change this lane makes is a separate
commit on top, so `git diff <first commit>..HEAD` is exactly the change and
nothing else.

## How to check the live file has not drifted

```
./verify-live mcm-api-new
```

It only reads. It compares the host's SHA-256 against the first commit, and
compares the process start time against the file mtime.
