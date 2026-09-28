# Provenance — where every file in the first commit came from

The first commit of this repository is a **byte-identical copy of the metering
and rating system that is running in production**. Nothing was reformatted,
renamed, re-indented or "tidied". Every later commit is a separate change on top,
so `git diff <first-commit> HEAD` is always an exact statement of how far this
repository has moved away from the running system.

## The host

| | |
|---|---|
| Host | `104.194.8.181` — hostname `reliablesite`, ssh alias `mcm-api-new` |
| Read on | 21 September 2026 |
| Read by | PA-4 build lane, over ssh, **read-only** (`cat`, `stat`, `sha256sum`, `systemctl list-timers`) |
| Written to | **Nothing.** No file on 181 was created, modified, moved or deleted, and no timer or unit was touched |

181 is the only machine these scripts run on. They are not a git checkout there,
they have no history there, and before this repository existed they had no backup
other than the machine's own disk. That is the whole reason this repository
exists (pack item W1.2).

## The files, as read on 181

| Repo path | Path on 181 | Bytes | mtime (UTC) | sha256 |
|---|---|---|---|---|
| `cdr-ingest.py` | `/opt/cdr-ingest.py` | 83799 | 2026-09-19 14:59:32 | `7c45a7a56158f69841c54e8afd5d164b0ffd28eddf168a4df013afa14021a7a2` |
| `usage-meter.py` | `/opt/usage-meter.py` | 18408 | 2026-09-18 10:36:03 | `bd151f57979a145199e2d21ad416e6ba62c8883bfb7a97d0d073712387b28d26` |
| `usage_rating_evidence.py` | `/opt/usage_rating_evidence.py` | 4158 | 2026-09-18 10:36:03 | `c5628181a2d5b0cc64ad0d65748ccfa882857c2b7d658ce6420bf4b2480dbfc6` |
| `legacy/cdr-ingest-v2.py` | `/opt/cdr-ingest-v2.py` | 15303 | 2026-09-01 13:23:54 | `8f98dc700c09425f63589dc196d794050e8f768c87a62c8454a0b281899d90dd` |
| `legacy/cdr-ingest-v3.py` | `/opt/cdr-ingest-v3.py` | 16523 | 2026-09-02 12:54:25 | `de1a2493ef609a8b9b42bd6e67098c4c2697409b9e54f9ee509a379296f7e19b` |
| `legacy/cdr-ingest-v4.py` | `/opt/cdr-ingest-v4.py` | 18972 | 2026-09-02 13:34:02 | `5bc9e3a80c69b927ecaa8867ed5eead2f5981a1848ee0d63ed45dbca0dd83d67` |
| `systemd/cdr-ingest.service` | `/etc/systemd/system/cdr-ingest.service` | 258 | 2026-09-10 13:07:56 | `798833403150319a103f5c1dcdaee0c95ae35d43124a8231c13def65b39627b0` |
| `systemd/cdr-ingest.timer` | `/etc/systemd/system/cdr-ingest.timer` | 170 | 2026-09-10 13:07:58 | `eae4caf9f5ea13d60206d2412768d52e8f1651b64f4491d5acf7187a40cf2650` |
| `systemd/usage-meter.service` | `/etc/systemd/system/usage-meter.service` | 324 | 2026-09-15 16:56:23 | `0fd547f8d0b557ed88ddc9674c614fe7f4a0d2a067f1e4016755769709386f3d` |
| `systemd/usage-meter.timer` | `/etc/systemd/system/usage-meter.timer` | 170 | 2026-09-15 16:56:23 | `18057bf45224cebb4ea842bcc538edd082c15399827b0f69d121a057b2924642` |

### One file the brief did not name

`usage_rating_evidence.py` is **not optional**. `usage-meter.py` line 40 imports
`SNAPSHOT_DDL`, `snapshot_for` and `write_report_rows` from it, so a copy of
`usage-meter.py` without it does not start. It is included in the first commit
for that reason, on the same read-only terms as everything else.

### Two files deliberately not taken

- `/etc/systemd/system/cdr-ingest.path.bak-2026-09-19` — a disabled backup of a
  `.path` unit, not an active unit. Recorded here, not copied.
- The tenant and main database contents. This repository contains **DDL only**,
  never customer data.

## The timers, as running on 181 on 21 September 2026

```
usage-meter.timer  -> usage-meter.service   every 60s (OnUnitActiveSec=60, AccuracySec=5)
cdr-ingest.timer   -> cdr-ingest.service    every 10s (OnUnitActiveSec=10, AccuracySec=2)
```

Both units are `Type=oneshot` and both invoke their script with `--apply`.

## Proving this repository has not drifted from the host

```
make verify-live
```

That target re-reads each file from 181 over ssh, compares sha256 against the
copy committed here, and prints one line per file saying `same` or `DIFFERENT`.
It writes nothing on either machine. Run it before trusting any statement in
this repository about what production does.

If it reports `DIFFERENT`, somebody has hand-edited a script on 181 since
21 September 2026 — which is exactly the failure mode this repository exists to
make visible. Do not "fix" it by copying this repository over the host. Read the
difference first.
