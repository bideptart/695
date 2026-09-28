# Stuck channel evidence, 23 September 2026

Captured from 181 (reliablesite) at 08:59 UTC, while the FreeSWITCH event socket
was still answering. By 11:14 UTC the socket had stopped listening, so no further
per-channel dump could be taken. This file is therefore the last good record.

## Measured, with controls

| | |
|---|---|
| Rows in `show channels` | 46 |
| REAL sessions (`uuid_exists` true) | 17 |
| ORPHAN rows (session already gone) | 29 |
| Of the real: in `playback` / EARLY | 14 |
| Oldest REAL session | 19 September |

Control: an invented uuid returns false, so `uuid_exists` discriminates.

**`show channels` lists orphan rows.** Counting it raw overstates live load by
about 2.7x. Anything sizing capacity, billing, or showing "lines in use" from a
raw channel count is reading high. This was found by the Section 8 session, which
corrected its own earlier figure of 28; the orchestrator had repeated the same
error and confirmed the correction independently.
